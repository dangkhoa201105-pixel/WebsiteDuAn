import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { getSession } from "@/lib/auth";
import { internalApiError } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { isValidVietnamesePhone } from "@/lib/address-validation";

const addressSchema = z.object({
	label: z.string().trim().min(1).max(40),
	recipientName: z.string().trim().min(2).max(120),
	recipientPhone: z.string().trim().min(9).max(20).refine(isValidVietnamesePhone),
	addressDetail: z.string().trim().min(5).max(300),
	addressWard: z.string().trim().min(2).max(100),
	addressDistrict: z.string().trim().max(100).optional().nullable(),
	addressProvince: z.string().trim().min(2).max(100),
	deliveryNote: z.string().trim().max(500).optional().nullable(),
	isDefault: z.boolean().optional(),
});

export async function GET(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	try {
		const addresses = await prisma.userAddress.findMany({
			where: { userId: session.userId },
			orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
		});
		return NextResponse.json({ data: addresses });
	} catch (error) {
		return internalApiError(request, error, "Không thể tải sổ địa chỉ");
	}
}

export async function POST(request: Request) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Thông tin địa chỉ không hợp lệ" }, { status: 400 });
	}
	const input = addressSchema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Vui lòng kiểm tra lại thông tin địa chỉ" }, { status: 400 });
	try {
		const address = await prisma.$transaction(async (tx) => {
			const count = await tx.userAddress.count({ where: { userId: session.userId } });
			const isDefault = input.data.isDefault ?? count === 0;
			if (isDefault) {
				await tx.userAddress.updateMany({ where: { userId: session.userId, isDefault: true }, data: { isDefault: false } });
			}
			return tx.userAddress.create({
				data: { ...input.data, isDefault, userId: session.userId },
			});
		}, { isolationLevel: "Serializable" });
		return NextResponse.json(address, { status: 201 });
	} catch (error) {
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
			return NextResponse.json({ message: "Sổ địa chỉ vừa được cập nhật ở thiết bị khác. Hãy thử lại." }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể lưu địa chỉ");
	}
}
