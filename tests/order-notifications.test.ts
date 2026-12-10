import assert from "node:assert/strict";
import test from "node:test";
import { buildOrderStatusNotification } from "../src/lib/order-history";

const order = {
	id: "order-123",
	userId: "user-123",
	status: "CONFIRMED" as const,
	deliveryStatus: "AWAITING_PAYMENT" as const,
	paymentStatus: "PENDING" as const,
};

test("shipping quote notifications point the customer to order history", () => {
	const notification = buildOrderStatusNotification(order);

	assert.equal(notification.type, "ORDER_STATUS");
	assert.equal(notification.title, "Đơn mua đã có phí giao hàng");
	assert.match(notification.message, /order-123/);
	assert.equal(notification.referenceId, "order:order-123:CONFIRMED:AWAITING_PAYMENT:PENDING");
});

test("order status notification identity changes with the tracked status", () => {
	const notification = buildOrderStatusNotification({
		...order,
		deliveryStatus: "SHIPPED",
		paymentStatus: "PAID",
	});

	assert.equal(notification.title, "Đơn mua đang được vận chuyển");
	assert.equal(notification.referenceId, "order:order-123:CONFIRMED:SHIPPED:PAID");
});
