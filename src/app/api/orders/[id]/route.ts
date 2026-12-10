import { NextResponse } from "next/server";
import { getSession, requireStaff } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { recordInventoryMovement } from "@/lib/library";
import { recordOrderStatusHistory } from "@/lib/order-history";
import { prisma } from "@/lib/prisma";
import { releaseVoucherRedemption } from "@/lib/vouchers";
import { refundOrderCoins } from "@/lib/coin-ledger";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(_: Request, context: Context) {
	const session = await getSession();
	if (!session) return NextResponse.json({ message: "Bạn chưa đăng nhập" }, { status: 401 });
	const staff = await requireStaff();
	const { id } = await context.params;

	try {
		await prisma.$transaction(async (tx) => {
			const order = await tx.order.findUnique({ where: { id }, include: { items: true } });
			if (!order) throw new Error("ORDER_NOT_FOUND");
			if (!staff && order.userId !== session.userId) throw new Error("FORBIDDEN");
			if (order.status !== "CONFIRMED" || order.paymentStatus === "PAID") throw new Error("ORDER_CANNOT_CANCEL");
			const legacyCashOrder = order.deliveryStatus === "NOT_TRACKED" && order.paymentMethod === "CASH";
			const newOrderCanCancel = (
				order.deliveryStatus === "AWAITING_QUOTE" ||
				order.deliveryStatus === "AWAITING_PAYMENT"
			) && !order.paymentOrderCode && !order.sepayPaymentCode && !order.paymentQrCode;
			if (!legacyCashOrder && !newOrderCanCancel) throw new Error("ORDER_CANNOT_CANCEL");
			const changed = await tx.order.updateMany({
				where: {
					id,
					status: "CONFIRMED",
					paymentStatus: "PENDING",
					deliveryStatus: order.deliveryStatus,
					paymentOrderCode: null,
					sepayPaymentCode: null,
					paymentQrCode: null,
				},
				data: {
					status: "CANCELLED",
					...(order.deliveryStatus !== "NOT_TRACKED" ? { deliveryStatus: "CANCELLED" as const } : {}),
				},
			});
			if (changed.count !== 1) throw new Error("ORDER_CANNOT_CANCEL");
			await releaseVoucherRedemption(tx, id);
			await refundOrderCoins(tx, id);
			const cancelledOrder = await tx.order.findUnique({ where: { id } });
			if (!cancelledOrder) throw new Error("ORDER_NOT_FOUND");
			await recordOrderStatusHistory(tx, cancelledOrder, { actorId: session.userId, note: "Đơn hàng đã được hủy trước khi thanh toán." });
			for (const item of order.items) {
				await tx.book.update({ where: { id: item.bookId }, data: { saleStock: { increment: item.quantity } } });
				await recordInventoryMovement(tx, {
					bookId: item.bookId,
					actorId: session.userId,
					type: "SALE_RETURN",
					quantity: item.quantity,
					notes: "Hoàn lại tồn kho khi hủy đơn chưa thanh toán",
					metadata: { orderId: id },
				});
			}
			await writeAuditLog(tx, { actorId: session.userId, action: "order.cancelled", entity: "order", entityId: id });
		});
		return NextResponse.json({ ok: true, status: "CANCELLED" });
	} catch (error) {
		if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
			return NextResponse.json({ message: "Không tìm thấy đơn hàng" }, { status: 404 });
		}
		if (error instanceof Error && error.message === "FORBIDDEN") {
			return NextResponse.json({ message: "Bạn không có quyền hủy đơn hàng này" }, { status: 403 });
		}
		if (error instanceof Error && error.message === "ORDER_CANNOT_CANCEL") {
			return NextResponse.json({ message: "Đơn hàng đã thanh toán hoặc không thể hủy" }, { status: 409 });
		}
		throw error;
	}
}
