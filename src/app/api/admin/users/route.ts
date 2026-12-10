import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { internalApiError } from "@/lib/http";
import { createSecurityAlert } from "@/lib/security";
import { prisma } from "@/lib/prisma";

const userRoleSchema = z.enum(["USER", "LIBRARIAN", "ADMIN"]);
const userStatusSchema = z.enum(["ACTIVE", "LOCKED"]);
const listQuerySchema = z.object({
	q: z.string().trim().max(120).default(""),
	role: userRoleSchema.optional(),
	status: userStatusSchema.optional(),
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(50).default(10),
	joinedWithin: z.enum(["all", "30", "90", "365"]).default("all"),
});
const createUserSchema = z.object({
	name: z.string().trim().min(2).max(80),
	email: z.string().trim().toLowerCase().email().max(254),
	phone: z.string().trim().min(9).max(20),
	password: z.string().min(8).max(128),
	role: userRoleSchema.default("USER"),
});
const userProfileChangesSchema = z.object({
	name: z.string().trim().min(2).max(80).optional(),
	email: z.string().trim().toLowerCase().email().max(254).optional(),
	phone: z.string().trim().min(9).max(20).optional(),
});

export async function GET(request: Request) {
	const session = await requireAdmin();
	if (!session) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	const url = new URL(request.url);
	const query = listQuerySchema.safeParse({
		q: url.searchParams.get("q") ?? "",
		role: url.searchParams.get("role") || undefined,
		status: url.searchParams.get("status") || undefined,
		page: url.searchParams.get("page") ?? 1,
		limit: url.searchParams.get("limit") ?? 10,
		joinedWithin: url.searchParams.get("joinedWithin") ?? "all",
	});
	if (!query.success) return NextResponse.json({ message: "Bộ lọc hoặc trang danh sách không hợp lệ" }, { status: 400 });
	const { q, role, status, page, limit, joinedWithin } = query.data;
	const joinedAfter = joinedWithin === "all" ? undefined : new Date(Date.now() - Number(joinedWithin) * 24 * 60 * 60 * 1000);
	const where: Prisma.UserWhereInput = {
		...(role ? { role } : {}),
		...(status ? { status } : {}),
		...(joinedAfter ? { createdAt: { gte: joinedAfter } } : {}),
		...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] } : {}),
	};
	const paginationRequested = url.searchParams.has("page") || url.searchParams.has("limit");
	const monthStart = new Date();
	monthStart.setDate(1);
	monthStart.setHours(0, 0, 0, 0);
	try {
		const [users, total, allUsers, activeUsers, lockedUsers, newThisMonth] = await Promise.all([
			prisma.user.findMany({
				where,
				select: {
					id: true,
					name: true,
					email: true,
					phone: true,
					avatarUrl: true,
					role: true,
					status: true,
					createdAt: true,
					_count: { select: { rentals: true, orders: true } },
				},
				orderBy: { createdAt: "desc" },
				...(paginationRequested ? { skip: (page - 1) * limit, take: limit } : {}),
			}),
			prisma.user.count({ where }),
			prisma.user.count(),
			prisma.user.count({ where: { status: "ACTIVE" } }),
			prisma.user.count({ where: { status: "LOCKED" } }),
			prisma.user.count({ where: { createdAt: { gte: monthStart } } }),
		]);
		if (!paginationRequested) return NextResponse.json(users);
		return NextResponse.json({
			data: users,
			meta: { page, limit, total, pageCount: Math.ceil(total / limit) },
			stats: { total: allUsers, active: activeUsers, locked: lockedUsers, newThisMonth },
		});
	} catch (error) {
		return internalApiError(request, error, "Không thể tải danh sách tài khoản");
	}
}

export async function POST(request: Request) {
	const session = await requireAdmin();
	if (!session) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Dữ liệu tài khoản không hợp lệ" }, { status: 400 });
	}
	const input = createUserSchema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Vui lòng kiểm tra tên, email, số điện thoại và mật khẩu (ít nhất 8 ký tự)" }, { status: 400 });
	try {
		const passwordHash = await bcrypt.hash(input.data.password, 12);
		const user = await prisma.$transaction(async (tx) => {
			const created = await tx.user.create({
				data: {
					name: input.data.name,
					email: input.data.email,
					phone: input.data.phone,
					passwordHash,
					role: input.data.role,
				},
			});
			await writeAuditLog(tx, {
				actorId: session.userId,
				action: "user.created",
				entity: "user",
				entityId: created.id,
				metadata: { role: created.role },
			});
			if (created.role !== "USER") {
				await createSecurityAlert(tx, {
					type: "ROLE_CHANGED",
					severity: "HIGH",
					description: "An administrator account was created with elevated privileges.",
					userId: created.id,
					metadata: { actorId: session.userId, role: created.role },
				});
			}
			return created;
		});
		return NextResponse.json({
			id: user.id,
			name: user.name,
			email: user.email,
			phone: user.phone,
			role: user.role,
			status: user.status,
			createdAt: user.createdAt,
		}, { status: 201 });
	} catch (error) {
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
			return NextResponse.json({ message: "Email đã được sử dụng" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể tạo tài khoản lúc này");
	}
}

const updateSchema = z.object({
	id: z.string().min(1),
	role: userRoleSchema.optional(),
	status: userStatusSchema.optional(),
	...userProfileChangesSchema.shape,
}).refine(({ role, status, name, email, phone }) =>
	role !== undefined || status !== undefined || name !== undefined || email !== undefined || phone !== undefined,
);

export async function PATCH(request: Request) {
	const session = await requireAdmin();
	if (!session) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Dữ liệu không hợp lệ" }, { status: 400 });
	}
	const input = updateSchema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Dữ liệu không hợp lệ" }, { status: 400 });
	const { id, ...changes } = input.data;
	if (id === session.userId && (changes.role !== undefined || changes.status === "LOCKED")) {
		return NextResponse.json({ message: "Không thể đổi quyền hoặc khóa chính tài khoản đang dùng" }, { status: 400 });
	}

	try {
		const user = await prisma.$transaction(async (tx) => {
			const current = await tx.user.findUnique({ where: { id } });
			if (!current) throw new Error("USER_NOT_FOUND");
			const demotingAdmin = current.role === "ADMIN" && changes.role !== undefined && changes.role !== "ADMIN";
			const lockingAdmin = current.role === "ADMIN" && current.status === "ACTIVE" && changes.status === "LOCKED";
			const privilegeChange = changes.role !== undefined || changes.status !== undefined;
			if (demotingAdmin || lockingAdmin) {
				const activeAdmins = await tx.user.count({ where: { role: "ADMIN", status: "ACTIVE" } });
				if (activeAdmins <= 1) throw new Error("LAST_ADMIN");
			}
			const updated = await tx.user.update({
				where: { id },
				data: {
					...changes,
					...(privilegeChange ? { tokenVersion: { increment: 1 } } : {}),
					...(changes.status === "ACTIVE" ? { failedLoginAttempts: 0 } : {}),
				},
			});
			if (privilegeChange) {
				await tx.loginSession.updateMany({
					where: { userId: id, revokedAt: null },
					data: { revokedAt: new Date() },
				});
			}
			await writeAuditLog(tx, {
				actorId: session.userId,
				action: changes.role !== undefined
					? "user.role_changed"
					: changes.status !== undefined
						? `user.status_${changes.status.toLowerCase()}`
						: "user.profile_updated",
				entity: "user",
				entityId: id,
				metadata: changes,
			});
			if (changes.role !== undefined || changes.status === "LOCKED") {
				await createSecurityAlert(tx, {
					type: changes.role !== undefined ? "ROLE_CHANGED" : "ACCOUNT_LOCKED",
					severity: "HIGH",
					description: changes.role !== undefined ? "An account role was changed by an administrator." : "An account was locked by an administrator.",
					userId: id,
					metadata: { actorId: session.userId, ...changes },
				});
			}
			return updated;
		});
		return NextResponse.json({ id: user.id, role: user.role, status: user.status });
	} catch (error) {
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
			return NextResponse.json({ message: "Email đã được sử dụng" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "USER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy tài khoản" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "LAST_ADMIN") {
			return NextResponse.json({ message: "Hệ thống phải duy trì ít nhất một quản trị viên đang hoạt động" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể cập nhật tài khoản lúc này");
	}
}

export async function DELETE(request: Request) {
	const session = await requireAdmin();
	if (!session) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	const id = new URL(request.url).searchParams.get("id");
	if (!id || id === session.userId) return NextResponse.json({ message: "Không thể khóa tài khoản này" }, { status: 400 });
	try {
		const user = await prisma.$transaction(async (tx) => {
			const target = await tx.user.findUnique({ where: { id } });
			if (!target) throw new Error("USER_NOT_FOUND");
			if (target.role === "ADMIN" && target.status === "ACTIVE") {
				const activeAdmins = await tx.user.count({ where: { role: "ADMIN", status: "ACTIVE" } });
				if (activeAdmins <= 1) throw new Error("LAST_ADMIN");
			}
			const locked = await tx.user.update({ where: { id }, data: { status: "LOCKED" } });
			await tx.loginSession.updateMany({
				where: { userId: id, revokedAt: null },
				data: { revokedAt: new Date() },
			});
			await writeAuditLog(tx, { actorId: session.userId, action: "user.status_locked", entity: "user", entityId: id });
			await createSecurityAlert(tx, {
				type: "ACCOUNT_LOCKED",
				severity: "HIGH",
				description: "An account was locked by an administrator.",
				userId: id,
				metadata: { actorId: session.userId },
			});
			return locked;
		});
		return NextResponse.json({ ok: true, id: user.id, status: user.status });
	} catch (error) {
		if (error instanceof Error && error.message === "USER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy tài khoản" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "LAST_ADMIN") {
			return NextResponse.json({ message: "Không thể khóa quản trị viên đang hoạt động cuối cùng" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể khóa tài khoản lúc này");
	}
}
