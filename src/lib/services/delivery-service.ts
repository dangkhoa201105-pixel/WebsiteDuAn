import { createPayosOrderCode } from "@/lib/payos-orders";
import { writeAuditLog } from "@/lib/audit";
import { recordOrderStatusHistory } from "@/lib/order-history";
import { calculateVoucherDiscount, normalizeVoucherCode } from "@/lib/vouchers";
import { prisma } from "@/lib/prisma";
import { awardDeliveredOrderCoins } from "@/lib/coin-ledger";

export async function quoteOrderShippingFee(input: {
	orderId: string;
	shippingFee: number;
	actorId: string;
}) {
	return prisma.$transaction(async (tx) => {
		const order = await tx.order.findUnique({ where: { id: input.orderId } });
		if (!order) throw new Error("ORDER_NOT_FOUND");
		if (
			order.status !== "CONFIRMED" ||
			order.paymentStatus !== "PENDING" ||
			order.deliveryStatus !== "AWAITING_QUOTE"
		) {
			throw new Error("SHIPPING_QUOTE_NOT_AVAILABLE");
		}
		const total = order.subtotal - order.discountAmount + input.shippingFee;
		if (total < 0) throw new Error("ORDER_TOTAL_INVALID");
		if (!Number.isSafeInteger(total) || total > 2_000_000_000) throw new Error("ORDER_TOTAL_TOO_LARGE");

		const deliveryStatus = order.paymentMethod === "CASH" ? "PREPARING" : "AWAITING_PAYMENT";
		const changed = await tx.order.updateMany({
			where: {
				id: order.id,
				status: "CONFIRMED",
				paymentStatus: "PENDING",
				deliveryStatus: "AWAITING_QUOTE",
			},
			data: {
				shippingFee: input.shippingFee,
				total,
				deliveryStatus,
			},
		});
		if (changed.count !== 1) throw new Error("SHIPPING_QUOTE_NOT_AVAILABLE");
		const updated = await tx.order.findUnique({ where: { id: order.id }, include: { items: true } });
		if (!updated) throw new Error("ORDER_NOT_FOUND");
		await recordOrderStatusHistory(tx, updated, {
			actorId: input.actorId,
			note: `Đã báo phí giao hàng ${input.shippingFee} VND.`,
		});
		await writeAuditLog(tx, {
			actorId: input.actorId,
			action: "order.shipping_quoted",
			entity: "order",
			entityId: order.id,
			metadata: { shippingFee: input.shippingFee, total, paymentMethod: order.paymentMethod },
		});
		return updated;
	});
}

export async function advanceOrderDelivery(input: {
	orderId: string;
	action: "SHIP" | "DELIVER";
	actorId: string;
	shipment?: { carrier?: string; serviceName?: string; trackingNumber?: string; trackingUrl?: string };
}) {
	return prisma.$transaction(async (tx) => {
		const order = await tx.order.findUnique({ where: { id: input.orderId } });
		if (!order) throw new Error("ORDER_NOT_FOUND");
		const expectedStatus = input.action === "SHIP" ? "PREPARING" : "SHIPPED";
		const nextStatus = input.action === "SHIP" ? "SHIPPED" : "DELIVERED";
		const cashOnDelivery = order.paymentMethod === "CASH" && order.paymentStatus === "PENDING";
		if (
			order.status !== "CONFIRMED" ||
			order.deliveryStatus !== expectedStatus ||
			(order.paymentStatus !== "PAID" && !cashOnDelivery)
		) {
			throw new Error("DELIVERY_TRANSITION_NOT_AVAILABLE");
		}
		const changed = await tx.order.updateMany({
			where: {
				id: order.id,
				status: "CONFIRMED",
				deliveryStatus: expectedStatus,
				paymentStatus: order.paymentStatus,
			},
			data: {
				deliveryStatus: nextStatus,
				...(input.action === "DELIVER" && cashOnDelivery
					? { paymentStatus: "PAID" as const, paidAt: new Date() }
					: {}),
			},
		});
		if (changed.count !== 1) throw new Error("DELIVERY_TRANSITION_NOT_AVAILABLE");
		const transitionedAt = new Date();
		if (input.action === "SHIP") {
			await tx.shipment.upsert({
				where: { orderId: order.id },
				create: {
					orderId: order.id,
					carrier: input.shipment?.carrier ?? null,
					serviceName: input.shipment?.serviceName ?? null,
					trackingNumber: input.shipment?.trackingNumber ?? null,
					trackingUrl: input.shipment?.trackingUrl ?? null,
					shippedAt: transitionedAt,
				},
				update: {
					carrier: input.shipment?.carrier ?? null,
					serviceName: input.shipment?.serviceName ?? null,
					trackingNumber: input.shipment?.trackingNumber ?? null,
					trackingUrl: input.shipment?.trackingUrl ?? null,
					shippedAt: transitionedAt,
					deliveredAt: null,
				},
			});
		} else {
			await tx.shipment.update({ where: { orderId: order.id }, data: { deliveredAt: transitionedAt } });
		}
		const updated = await tx.order.findUnique({ where: { id: order.id }, include: { items: true } });
		if (!updated) throw new Error("ORDER_NOT_FOUND");
		const earnedCoins = input.action === "DELIVER"
			? await awardDeliveredOrderCoins(tx, {
				userId: updated.userId,
				orderId: updated.id,
				productSubtotal: updated.subtotal,
				voucherDiscount: updated.discountAmount,
				coinDiscount: updated.coinDiscount,
			})
			: 0;
		await recordOrderStatusHistory(tx, updated, {
			actorId: input.actorId,
			note: input.action === "SHIP"
				? "Đơn hàng đã được bàn giao cho đơn vị vận chuyển."
				: `Đơn hàng đã được giao đến người nhận.${earnedCoins > 0 ? ` Tích ${earnedCoins} xu.` : ""}`,
		});
		await writeAuditLog(tx, {
			actorId: input.actorId,
			action: input.action === "SHIP" ? "order.shipped" : "order.delivered",
			entity: "order",
			entityId: order.id,
			metadata: { paymentMethod: order.paymentMethod, cashCollected: input.action === "DELIVER" && cashOnDelivery, earnedCoins },
		});
		return updated;
	});
}

export async function confirmSimulatedOrderPayment(input: { orderId: string; userId: string }) {
	return prisma.$transaction(async (tx) => {
		const order = await tx.order.findUnique({ where: { id: input.orderId } });
		if (!order) throw new Error("ORDER_NOT_FOUND");
		if (order.userId !== input.userId) throw new Error("FORBIDDEN");
		if (
			order.status !== "CONFIRMED" ||
			order.paymentMethod !== "SIMULATED" ||
			order.paymentStatus !== "PENDING" ||
			order.deliveryStatus !== "AWAITING_PAYMENT" ||
			order.shippingFee === null
		) {
			throw new Error("SIMULATED_PAYMENT_NOT_AVAILABLE");
		}
		const paidAt = new Date();
		const changed = await tx.order.updateMany({
			where: {
				id: order.id,
				status: "CONFIRMED",
				paymentMethod: "SIMULATED",
				paymentStatus: "PENDING",
				deliveryStatus: "AWAITING_PAYMENT",
			},
			data: { paymentStatus: "PAID", deliveryStatus: "PREPARING", paidAt },
		});
		if (changed.count !== 1) throw new Error("SIMULATED_PAYMENT_NOT_AVAILABLE");
		const updated = await tx.order.findUnique({ where: { id: order.id }, include: { items: true } });
		if (!updated) throw new Error("ORDER_NOT_FOUND");
		await recordOrderStatusHistory(tx, updated, { actorId: input.userId, note: "Thanh toán mô phỏng đã được xác nhận." });
		await writeAuditLog(tx, {
			actorId: input.userId,
			action: "order.payment_simulated",
			entity: "order",
			entityId: order.id,
			metadata: { amount: order.total },
		});
		return updated;
	});
}

export async function validateVoucherForOrder(input: { userId: string; code: string; subtotal: number }) {
	const code = normalizeVoucherCode(input.code);
	const voucher = await prisma.voucher.findUnique({ where: { code } });
	const now = new Date();
	if (
		!voucher ||
		(voucher.issuedToUserId !== null && voucher.issuedToUserId !== input.userId) ||
		!voucher.isActive ||
		voucher.startsAt > now ||
		(voucher.expiresAt !== null && voucher.expiresAt <= now) ||
		(voucher.usageLimit !== null && voucher.usedCount >= voucher.usageLimit) ||
		input.subtotal < voucher.minSubtotal
	) throw new Error("VOUCHER_UNAVAILABLE");
	if (await prisma.voucherRedemption.findUnique({
		where: { voucherId_userId: { voucherId: voucher.id, userId: input.userId } },
		select: { id: true },
	})) throw new Error("VOUCHER_ALREADY_USED");
	return {
		code: voucher.code,
		discountAmount: calculateVoucherDiscount(input.subtotal, voucher),
		minSubtotal: voucher.minSubtotal,
	};
}

export async function initializePayosOrderPayment(orderId: string) {
	return prisma.$transaction(async (tx) => {
		const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
		if (!order) throw new Error("ORDER_NOT_FOUND");
		if (
			order.status !== "CONFIRMED" ||
			order.paymentMethod !== "PAYOS" ||
			order.paymentStatus !== "PENDING" ||
			order.deliveryStatus !== "AWAITING_PAYMENT" ||
			order.shippingFee === null
		) {
			throw new Error("PAYOS_CHECKOUT_NOT_AVAILABLE");
		}
		if (order.paymentOrderCode && order.paymentExpiresAt && order.paymentExpiresAt > new Date()) return order;
		if (order.paymentOrderCode || order.checkoutUrl || order.paymentLinkId) {
			throw new Error("PAYOS_CHECKOUT_EXPIRED");
		}
		const paymentOrderCode = createPayosOrderCode();
		const paymentExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
		const changed = await tx.order.updateMany({
			where: {
				id: order.id,
				status: "CONFIRMED",
				paymentMethod: "PAYOS",
				paymentStatus: "PENDING",
				deliveryStatus: "AWAITING_PAYMENT",
				paymentOrderCode: order.paymentOrderCode,
			},
			data: {
				paymentOrderCode,
				paymentExpiresAt,
				paymentLinkId: null,
				checkoutUrl: null,
			},
		});
		if (changed.count !== 1) throw new Error("PAYOS_CHECKOUT_NOT_AVAILABLE");
		return { ...order, paymentOrderCode, paymentExpiresAt, paymentLinkId: null, checkoutUrl: null };
	});
}
