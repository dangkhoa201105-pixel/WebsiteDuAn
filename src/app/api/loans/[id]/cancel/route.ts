import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { internalApiError } from "@/lib/http";
import { promoteNextReservation } from "@/lib/library";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const staff = session.role === "ADMIN" || session.role === "LIBRARIAN";
	const { id } = await context.params;
	try {
		const result = await prisma.$transaction(async (tx) => {
			const rental = await tx.rental.findUnique({ where: { id } });
			if (!rental) throw new Error("LOAN_NOT_FOUND");
			if (!staff && rental.userId !== session.userId) throw new Error("FORBIDDEN");
			if (
				rental.rentalMode !== "OFFLINE" ||
				rental.status !== "PENDING" ||
				rental.amountPaid !== 0 ||
				rental.paidAt !== null ||
				!rental.copyId
			) {
				throw new Error("LOAN_CANNOT_CANCEL");
			}
			const copy = await tx.bookCopy.findUnique({ where: { id: rental.copyId } });
			if (!copy || copy.status !== "RESERVED") throw new Error("BOOK_STOCK_INCONSISTENT");
			const changed = await tx.rental.updateMany({
				where: { id, status: "PENDING", amountPaid: 0, paidAt: null },
				data: { status: "CANCELLED" },
			});
			if (changed.count !== 1) throw new Error("LOAN_CANNOT_CANCEL");
			await promoteNextReservation(tx, rental.bookId, copy.id, session.userId);
			await writeAuditLog(tx, {
				actorId: session.userId,
				action: "loan.cancelled_before_handover",
				entity: "rental",
				entityId: rental.id,
			});
			return { rentalId: rental.id, status: "CANCELLED" };
		});
		return NextResponse.json(result);
	} catch (error) {
		if (error instanceof Error && error.message === "LOAN_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy phiếu thuê" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "FORBIDDEN") {
			return NextResponse.json({ message: "Bạn không có quyền hủy phiếu thuê này" }, { status: 403 });
		}
		if (error instanceof Error && error.message === "LOAN_CANNOT_CANCEL") {
			return NextResponse.json({ message: "Chỉ hủy được phiếu thuê bản in đang chờ bàn giao; phiếu đã bắt đầu không thể hủy" }, { status: 409 });
		}
		if (error instanceof Error && error.message === "BOOK_STOCK_INCONSISTENT") {
			return NextResponse.json({ message: "Bản sách không còn ở trạng thái giữ chỗ; hãy liên hệ nhân viên" }, { status: 409 });
		}
		return internalApiError(request, error, "Không thể hủy phiếu thuê lúc này");
	}
}
