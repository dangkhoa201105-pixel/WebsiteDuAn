import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { internalApiError } from "@/lib/http";
import { normalizeVoucherCode } from "@/lib/vouchers";
import { prisma } from "@/lib/prisma";

const createSchema = z.object({
	code: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/),
	description: z.string().trim().max(250).optional().nullable(),
	type: z.enum(["FIXED", "PERCENT"]),
	value: z.coerce.number().int().positive().max(2_000_000_000),
	minSubtotal: z.coerce.number().int().min(0).max(2_000_000_000).default(0),
	maxDiscount: z.coerce.number().int().positive().max(2_000_000_000).optional().nullable(),
	usageLimit: z.coerce.number().int().positive().max(1_000_000).optional().nullable(),
	startsAt: z.coerce.date(),
	expiresAt: z.coerce.date().optional().nullable(),
}).refine((value) => value.type !== "PERCENT" || value.value <= 100, {
	message: "Phần trăm giảm giá tối đa là 100",
	path: ["value"],
}).refine((value) => !value.expiresAt || value.expiresAt > value.startsAt, {
	message: "Thời điểm hết hạn phải sau thời điểm bắt đầu",
	path: ["expiresAt"],
});

export async function GET(request: Request) {
	const staff = await requireStaff();
	if (!staff) return NextResponse.json({ message: "Bạn không có quyền truy cập" }, { status: 403 });
	try {
		const vouchers = await prisma.voucher.findMany({
			orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
			take: 100,
			include: { _count: { select: { redemptions: true } } },
		});
		return NextResponse.json({ data: vouchers });
	} catch (error) {
		return internalApiError(request, error, "Không thể tải danh sách mã giảm giá");
	}
}

export async function POST(request: Request) {
	const staff = await requireStaff();
	if (!staff) return NextResponse.json({ message: "Bạn không có quyền truy cập" }, { status: 403 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Thông tin mã giảm giá không hợp lệ" }, { status: 400 });
	}
	const input = createSchema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: input.error.issues[0]?.message ?? "Thông tin mã giảm giá không hợp lệ" }, { status: 400 });
	try {
		const voucher = await prisma.$transaction(async (tx) => {
			const created = await tx.voucher.create({
				data: { ...input.data, code: normalizeVoucherCode(input.data.code) },
			});
			await writeAuditLog(tx, {
				actorId: staff.userId,
				action: "voucher.created",
				entity: "voucher",
				entityId: created.id,
				metadata: { code: created.code, type: created.type, value: created.value },
			});
			return created;
		});
		return NextResponse.json(voucher, { status: 201 });
	} catch (error) {
		if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
			return NextResponse.json({ message: "Mã giảm giá này đã tồn tại" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể tạo mã giảm giá");
	}
}
