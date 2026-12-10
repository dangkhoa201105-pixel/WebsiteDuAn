import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { internalApiError } from "@/lib/http";
import { recordInventoryMovement } from "@/lib/library";
import { prisma } from "@/lib/prisma";
import { OFFLINE_REFUND_PERCENT } from "@/lib/rental-pricing";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
	const staff = await requireStaff();
	if (!staff) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
	const { id } = await context.params;
	try {
		const rental = await prisma.$transaction(async (tx) => {
			const current = await tx.rental.findUnique({ where: { id }, include: { copy: true } });
			if (!current) throw new Error("LOAN_NOT_FOUND");
			if (current.rentalMode !== "OFFLINE") throw new Error("LOAN_NOT_PHYSICAL");
			if (
				current.status !== "PENDING" ||
				current.amountPaid !== 0 ||
				current.paidAt !== null ||
				!current.copy ||
				current.copy.status !== "RESERVED" ||
				current.refundableDeposit <= 0
			) {
				throw new Error("HANDOVER_NOT_AVAILABLE");
			}

			const startDate = new Date();
			const dueDate = new Date(startDate.getTime() + current.days * 24 * 60 * 60 * 1000);
			const amountDue = current.total + Math.round(current.refundableDeposit * OFFLINE_REFUND_PERCENT / 100);
			const changed = await tx.rental.updateMany({
				where: {
					id,
					status: "PENDING",
					amountPaid: 0,
					paidAt: null,
				},
				data: {
					status: "ACTIVE",
					startDate,
					dueDate,
					amountPaid: amountDue,
					paidAt: startDate,
				},
			});
			if (changed.count !== 1) throw new Error("HANDOVER_NOT_AVAILABLE");
			const handedOver = await tx.bookCopy.updateMany({
				where: { id: current.copy.id, status: "RESERVED" },
				data: { status: "ON_LOAN", condition: "ON_LOAN" },
			});
			if (handedOver.count !== 1) throw new Error("HANDOVER_NOT_AVAILABLE");
			await recordInventoryMovement(tx, {
				bookId: current.bookId,
				copyId: current.copy.id,
				actorId: staff.userId,
				type: "LOAN",
				quantity: 0,
				notes: "Nhân viên xác nhận bàn giao bản sách đang giữ",
				metadata: { rentalId: current.id },
			});
			await writeAuditLog(tx, {
				actorId: staff.userId,
				action: "loan.handed_over",
				entity: "rental",
				entityId: current.id,
				metadata: {
					amountPaid: amountDue,
					rentalFee: current.total,
					refundableDeposit: current.refundableDeposit,
				},
			});
			return tx.rental.findUnique({
				where: { id },
				include: { book: { select: { id: true, title: true, author: true, coverUrl: true } } },
			});
		});
		if (!rental) throw new Error("LOAN_NOT_FOUND");
		return NextResponse.json(rental);
	} catch (error) {
		if (error instanceof Error && error.message === "LOAN_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy phiếu thuê" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "LOAN_NOT_PHYSICAL") {
			return NextResponse.json({ message: "Chỉ phiếu thuê bản in cần xác nhận bàn giao tại quầy" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "HANDOVER_NOT_AVAILABLE") {
			return NextResponse.json({ message: "Phiếu thuê không còn chờ bàn giao hoặc bản sách không còn được giữ" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể xác nhận bàn giao sách lúc này");
	}
}
