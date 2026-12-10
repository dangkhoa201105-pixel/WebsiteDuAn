import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { isValidVietnamesePhone } from "@/lib/address-validation";

type Context = { params: Promise<{ id: string }> };
const patchSchema = z.object({
	label: z.string().trim().min(1).max(40).optional(),
	recipientName: z.string().trim().min(2).max(120).optional(),
	recipientPhone: z.string().trim().min(9).max(20).refine(isValidVietnamesePhone).optional(),
	addressDetail: z.string().trim().min(5).max(300).optional(),
	addressWard: z.string().trim().min(2).max(100).optional(),
	addressDistrict: z.string().trim().max(100).optional().nullable(),
	addressProvince: z.string().trim().min(2).max(100).optional(),
	deliveryNote: z.string().trim().max(500).optional().nullable(),
	isDefault: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, "Cần ít nhất một trường để cập nhật");

export async function PATCH(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Thông tin địa chỉ không hợp lệ" }, { status: 400 });
	}
	const input = patchSchema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Thông tin địa chỉ không hợp lệ" }, { status: 400 });
	const { id } = await context.params;
	try {
		const address = await prisma.$transaction(async (tx) => {
			const current = await tx.userAddress.findFirst({ where: { id, userId: session.userId } });
			if (!current) throw new Error("ADDRESS_NOT_FOUND");
			if (input.data.isDefault) {
				await tx.userAddress.updateMany({ where: { userId: session.userId, isDefault: true, id: { not: id } }, data: { isDefault: false } });
			}
			return tx.userAddress.update({ where: { id }, data: input.data });
		}, { isolationLevel: "Serializable" });
		return NextResponse.json(address);
	} catch (error) {
		if (error instanceof Error && error.message === "ADDRESS_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy địa chỉ" }, { status: 404 });
		}
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
			return NextResponse.json({ message: "Sổ địa chỉ vừa được cập nhật ở thiết bị khác. Hãy thử lại." }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể cập nhật địa chỉ");
	}
}

export async function DELETE(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const { id } = await context.params;
	try {
		await prisma.$transaction(async (tx) => {
			const current = await tx.userAddress.findFirst({ where: { id, userId: session.userId } });
			if (!current) throw new Error("ADDRESS_NOT_FOUND");
			await tx.userAddress.delete({ where: { id } });
			if (current.isDefault) {
				const replacement = await tx.userAddress.findFirst({
					where: { userId: session.userId },
					orderBy: { createdAt: "desc" },
					select: { id: true },
				});
				if (replacement) await tx.userAddress.update({ where: { id: replacement.id }, data: { isDefault: true } });
			}
		}, { isolationLevel: "Serializable" });
		return NextResponse.json({ ok: true });
	} catch (error) {
		if (error instanceof Error && error.message === "ADDRESS_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy địa chỉ" }, { status: 404 });
		}
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
			return NextResponse.json({ message: "Sổ địa chỉ vừa được cập nhật ở thiết bị khác. Hãy thử lại." }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể xóa địa chỉ");
	}
}
