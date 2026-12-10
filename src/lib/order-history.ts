import type { DeliveryStatus, NotificationType, OrderStatus, PaymentStatus, Prisma } from "@prisma/client";

type OrderSnapshot = {
	id: string;
	userId: string;
	status: OrderStatus;
	deliveryStatus: DeliveryStatus;
	paymentStatus: PaymentStatus;
};

export function buildOrderStatusNotification(order: OrderSnapshot) {
	const title = order.deliveryStatus === "DELIVERED"
		? "Đơn mua đã được giao"
		: order.deliveryStatus === "SHIPPED"
			? "Đơn mua đang được vận chuyển"
			: order.deliveryStatus === "PREPARING"
				? "Đơn mua đang được chuẩn bị"
				: order.deliveryStatus === "AWAITING_PAYMENT"
					? "Đơn mua đã có phí giao hàng"
					: order.deliveryStatus === "AWAITING_QUOTE"
						? "Đơn mua đang chờ báo phí giao hàng"
						: order.deliveryStatus === "CANCELLED" || order.status === "CANCELLED"
							? "Đơn mua đã được hủy"
							: order.deliveryStatus === "EXPIRED" || order.status === "EXPIRED"
								? "Đơn mua đã hết hạn"
								: order.paymentStatus === "PAID" ? "Thanh toán đơn mua thành công" : "Đơn mua đã được tiếp nhận";
	const message = order.deliveryStatus === "AWAITING_PAYMENT"
		? `Đơn hàng ${order.id} đã có phí giao hàng. Vui lòng xem lịch sử giao dịch để tiếp tục.`
		: `Đơn hàng ${order.id} đã cập nhật trạng thái. Xem lịch sử giao dịch để biết chi tiết.`;
	return {
		userId: order.userId,
		type: "ORDER_STATUS" as NotificationType,
		title,
		message,
		referenceId: `order:${order.id}:${order.status}:${order.deliveryStatus}:${order.paymentStatus}`,
	};
}

export async function recordOrderStatusHistory(
	tx: Prisma.TransactionClient,
	order: OrderSnapshot,
	input: { actorId?: string | null; note?: string | null } = {},
) {
	await tx.orderStatusHistory.create({
		data: {
			orderId: order.id,
			actorId: input.actorId ?? null,
			orderStatus: order.status,
			deliveryStatus: order.deliveryStatus,
			paymentStatus: order.paymentStatus,
			note: input.note ?? null,
		},
	});
	await tx.notification.createMany({
		data: [buildOrderStatusNotification(order)],
		skipDuplicates: true,
	});
}
