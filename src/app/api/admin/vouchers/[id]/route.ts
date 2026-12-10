import { NextResponse } from "next/server";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { internalApiError } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };
const schema = z.object({ isActive: z.boolean() });

export async function PATCH(request: Request, context: Context) {
	const staff = await requireStaff();
	if (!staff) return NextResponse.json({ message: "Bạn không có quyền truy cập" }, { status: 403 });
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ message: "Trạng thái mã giảm giá không hợp lệ" }, { status: 400 });
	}
	const input = schema.safeParse(body);
	if (!input.success) return NextResponse.json({ message: "Trạng thái mã giảm giá không hợp lệ" }, { status: 400 });
	const { id } = await context.params;
	try {
		const voucher = await prisma.$transaction(async (tx) => {
			const current = await tx.voucher.findUnique({ where: { id } });
			if (!current) throw new Error("VOUCHER_NOT_FOUND");
			const updated = await tx.voucher.update({ where: { id }, data: { isActive: input.data.isActive } });
			await writeAuditLog(tx, {
				actorId: staff.userId,
				action: input.data.isActive ? "voucher.activated" : "voucher.deactivated",
				entity: "voucher",
				entityId: id,
				metadata: { code: current.code },
			});
			return updated;
		});
		return NextResponse.json(voucher);
	} catch (error) {
		if (error instanceof Error && error.message === "VOUCHER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy mã giảm giá" }, { status: 404 });
		}
		return internalApiError(request, error, "Không thể cập nhật mã giảm giá");
	}
}
