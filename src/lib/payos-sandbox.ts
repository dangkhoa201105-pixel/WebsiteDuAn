import { randomInt } from "node:crypto";
import { writeAuditLog } from "@/lib/audit";
import { recordInventoryMovement } from "@/lib/library";
import { recordOrderStatusHistory } from "@/lib/order-history";
import { prisma } from "@/lib/prisma";
import { releaseVoucherRedemption } from "@/lib/vouchers";
import { refundOrderCoins } from "@/lib/coin-ledger";

const paymentWindowMs = 30 * 60 * 1000;

export class PayosSandboxDisabledError extends Error {}

export function isPayosSandboxEnabled() {
	return process.env.NODE_ENV !== "production" && process.env.PAYOS_SANDBOX_ENABLED === "true";
}

export function assertPayosSandboxEnabled() {
	if (!isPayosSandboxEnabled()) throw new PayosSandboxDisabledError("PayOS sandbox is disabled");
}

export function createPayosSandboxOrderCode() {
	return -randomInt(1, 2_147_483_647);
}

export function createPayosSandboxQr(input: {
	type: "order" | "rental";
	orderCode: number;
	amount: number;
	expiresAt: Date;
}) {
	const payload = new URLSearchParams({
		type: input.type,
		code: String(input.orderCode),
		amount: String(input.amount),
		currency: "VND",
		expires: String(Math.floor(input.expiresAt.getTime() / 1000)),
	});
	return `booknest-sandbox://payment?${payload.toString()}`;
}

export async function createPayosSandboxOrderCheckout(orderId: string) {
	assertPayosSandboxEnabled();
	let order = await prisma.order.findUnique({ where: { id: orderId } });
	if (!order || order.paymentMethod !== "PAYOS_SANDBOX") throw new Error("PAYOS_SANDBOX_ORDER_NOT_FOUND");
	if (
		order.status !== "CONFIRMED" ||
		order.paymentStatus !== "PENDING" ||
		order.deliveryStatus !== "AWAITING_PAYMENT" ||
		order.shippingFee === null
	) throw new Error("PAYOS_SANDBOX_ORDER_NOT_PAYABLE");

	if (!order.paymentExpiresAt) {
		const expiresAt = new Date(Date.now() + paymentWindowMs);
		const claimed = await prisma.order.updateMany({
			where: {
				id: order.id,
				paymentMethod: "PAYOS_SANDBOX",
				paymentStatus: "PENDING",
				deliveryStatus: "AWAITING_PAYMENT",
				paymentOrderCode: null,
			},
			data: { paymentOrderCode: createPayosSandboxOrderCode(), paymentExpiresAt: expiresAt },
		});
		if (claimed.count !== 1) {
			order = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
		} else {
			order = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
		}
	}
	if (!order.paymentOrderCode || !order.paymentExpiresAt || order.paymentExpiresAt <= new Date()) {
		throw new Error("PAYOS_SANDBOX_CHECKOUT_EXPIRED");
	}
	const qrCode = order.paymentQrCode ?? createPayosSandboxQr({
		type: "order",
		orderCode: order.paymentOrderCode,
		amount: order.total,
		expiresAt: order.paymentExpiresAt,
	});
	if (!order.paymentQrCode) {
		await prisma.order.updateMany({
			where: { id: order.id, paymentMethod: "PAYOS_SANDBOX", paymentStatus: "PENDING", paymentQrCode: null },
			data: { paymentQrCode: qrCode },
		});
	}
	return {
		orderId: order.id,
		qrCode,
		amount: order.total,
		expiresAt: order.paymentExpiresAt,
		sandbox: true as const,
	};
}

export async function confirmPayosSandboxOrderPayment(input: { orderId: string; userId: string }) {
	assertPayosSandboxEnabled();
	return prisma.$transaction(async (tx) => {
		const order = await tx.order.findUnique({ where: { id: input.orderId } });
		if (!order || order.paymentMethod !== "PAYOS_SANDBOX") throw new Error("PAYOS_SANDBOX_ORDER_NOT_FOUND");
		if (order.userId !== input.userId) throw new Error("PAYOS_SANDBOX_FORBIDDEN");
		if (
			order.status !== "CONFIRMED" ||
			order.paymentStatus !== "PENDING" ||
			order.deliveryStatus !== "AWAITING_PAYMENT" ||
			order.shippingFee === null
		) throw new Error("PAYOS_SANDBOX_ORDER_NOT_PAYABLE");
		if (!order.paymentExpiresAt || order.paymentExpiresAt <= new Date()) {
			throw new Error("PAYOS_SANDBOX_CHECKOUT_EXPIRED");
		}
		const paidAt = new Date();
		const changed = await tx.order.updateMany({
			where: {
				id: order.id,
				userId: input.userId,
				paymentMethod: "PAYOS_SANDBOX",
				status: "CONFIRMED",
				paymentStatus: "PENDING",
				deliveryStatus: "AWAITING_PAYMENT",
				paymentExpiresAt: { gt: paidAt },
			},
			data: {
				paymentStatus: "PAID",
				deliveryStatus: "PREPARING",
				paymentReference: "SANDBOX-SIMULATED",
				paidAt,
			},
		});
		if (changed.count !== 1) throw new Error("PAYOS_SANDBOX_ORDER_NOT_PAYABLE");
		const updated = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
		await recordOrderStatusHistory(tx, updated, { actorId: input.userId, note: "Thanh toán PayOS sandbox đã được mô phỏng; không có giao dịch tiền thật." });
		await writeAuditLog(tx, {
			actorId: input.userId,
			action: "order.payment_payos_sandbox",
			entity: "order",
			entityId: order.id,
			metadata: { amount: order.total, sandbox: true },
		});
		return updated;
	});
}

export async function createPayosSandboxRentalCheckout(loanRequestId: string) {
	assertPayosSandboxEnabled();
	let request = await prisma.loanRequest.findUnique({
		where: { id: loanRequestId },
		include: { rentals: true },
	});
	if (!request || request.paymentMethod !== "PAYOS_SANDBOX") throw new Error("PAYOS_SANDBOX_RENTAL_NOT_FOUND");
	if (request.paymentStatus !== "PENDING" || request.rentals.length === 0 ||
		request.rentals.some((rental) => rental.rentalMode !== "ONLINE" || rental.status !== "PENDING")) {
		throw new Error("PAYOS_SANDBOX_RENTAL_NOT_PAYABLE");
	}
	if (!request.paymentExpiresAt) {
		const expiresAt = new Date(Date.now() + paymentWindowMs);
		const claimed = await prisma.loanRequest.updateMany({
			where: {
				id: request.id,
				paymentMethod: "PAYOS_SANDBOX",
				paymentStatus: "PENDING",
				paymentOrderCode: null,
			},
			data: { paymentOrderCode: createPayosSandboxOrderCode(), paymentExpiresAt: expiresAt },
		});
		request = await prisma.loanRequest.findUniqueOrThrow({
			where: { id: request.id },
			include: { rentals: true },
		});
		if (claimed.count !== 1 && !request.paymentOrderCode) throw new Error("PAYOS_SANDBOX_RENTAL_NOT_PAYABLE");
	}
	if (!request.paymentOrderCode || !request.paymentExpiresAt || request.paymentExpiresAt <= new Date()) {
		throw new Error("PAYOS_SANDBOX_CHECKOUT_EXPIRED");
	}
	const amount = request.rentals.reduce((sum, rental) => sum + rental.total, 0);
	const qrCode = request.paymentQrCode ?? createPayosSandboxQr({
		type: "rental",
		orderCode: request.paymentOrderCode,
		amount,
		expiresAt: request.paymentExpiresAt,
	});
	if (!request.paymentQrCode) {
		await prisma.loanRequest.updateMany({
			where: { id: request.id, paymentMethod: "PAYOS_SANDBOX", paymentStatus: "PENDING", paymentQrCode: null },
			data: { paymentQrCode: qrCode },
		});
	}
	return {
		loanRequestId: request.id,
		qrCode,
		amount,
		expiresAt: request.paymentExpiresAt,
		sandbox: true as const,
	};
}

export async function confirmPayosSandboxRentalPayment(input: { loanRequestId: string; userId: string }) {
	assertPayosSandboxEnabled();
	return prisma.$transaction(async (tx) => {
		const request = await tx.loanRequest.findUnique({
			where: { id: input.loanRequestId },
			include: { rentals: true },
		});
		if (!request || request.paymentMethod !== "PAYOS_SANDBOX") throw new Error("PAYOS_SANDBOX_RENTAL_NOT_FOUND");
		if (request.userId !== input.userId) throw new Error("PAYOS_SANDBOX_FORBIDDEN");
		if (request.paymentStatus !== "PENDING" || request.rentals.length === 0 ||
			request.rentals.some((rental) => rental.rentalMode !== "ONLINE" || rental.status !== "PENDING")) {
			throw new Error("PAYOS_SANDBOX_RENTAL_NOT_PAYABLE");
		}
		if (!request.paymentExpiresAt || request.paymentExpiresAt <= new Date()) {
			throw new Error("PAYOS_SANDBOX_CHECKOUT_EXPIRED");
		}
		const paidAt = new Date();
		const changed = await tx.loanRequest.updateMany({
			where: {
				id: request.id,
				userId: input.userId,
				paymentMethod: "PAYOS_SANDBOX",
				paymentStatus: "PENDING",
				paymentExpiresAt: { gt: paidAt },
			},
			data: { paymentStatus: "PAID", paymentReference: "SANDBOX-SIMULATED" },
		});
		if (changed.count !== 1) throw new Error("PAYOS_SANDBOX_RENTAL_NOT_PAYABLE");
		for (const rental of request.rentals) {
			const startDate = paidAt;
			const dueDate = new Date(startDate.getTime() + rental.days * 24 * 60 * 60 * 1000);
			const updated = await tx.rental.updateMany({
				where: {
					id: rental.id,
					status: "PENDING",
					rentalMode: "ONLINE",
					amountPaid: 0,
					paidAt: null,
				},
				data: {
					status: "ACTIVE",
					amountPaid: rental.total,
					paidAt,
					startDate,
					dueDate,
				},
			});
			if (updated.count !== 1) throw new Error("PAYOS_SANDBOX_RENTAL_NOT_PAYABLE");
		}
		await writeAuditLog(tx, {
			actorId: input.userId,
			action: "rental.payment_payos_sandbox",
			entity: "loan_request",
			entityId: request.id,
			metadata: {
				amount: request.rentals.reduce((sum, rental) => sum + rental.total, 0),
				rentalCount: request.rentals.length,
				sandbox: true,
			},
		});
		return { loanRequestId: request.id, paymentStatus: "PAID" as const, sandbox: true as const };
	});
}

export async function expirePayosSandboxPayments(now = new Date()) {
	if (!isPayosSandboxEnabled()) return { orders: 0, rentals: 0 };
	const orders = await prisma.order.findMany({
		where: {
			status: "CONFIRMED",
			paymentMethod: "PAYOS_SANDBOX",
			paymentStatus: "PENDING",
			paymentExpiresAt: { lte: now },
		},
		select: { id: true },
		orderBy: { paymentExpiresAt: "asc" },
		take: 50,
	});
	let expiredOrders = 0;
	for (const { id } of orders) {
		const expired = await prisma.$transaction(async (tx) => {
			const order = await tx.order.findUnique({ where: { id }, include: { items: true } });
			if (!order || order.status !== "CONFIRMED" || order.paymentMethod !== "PAYOS_SANDBOX" ||
				order.paymentStatus !== "PENDING" || !order.paymentExpiresAt || order.paymentExpiresAt > now) return false;
			const changed = await tx.order.updateMany({
				where: {
					id,
					status: "CONFIRMED",
					paymentMethod: "PAYOS_SANDBOX",
					paymentStatus: "PENDING",
					paymentExpiresAt: { lte: now },
				},
				data: {
					status: "EXPIRED",
					...(order.deliveryStatus === "AWAITING_PAYMENT" ? { deliveryStatus: "EXPIRED" as const } : {}),
				},
			});
			if (changed.count !== 1) return false;
			await releaseVoucherRedemption(tx, order.id);
			await refundOrderCoins(tx, order.id);
			const updated = await tx.order.findUniqueOrThrow({ where: { id } });
			await recordOrderStatusHistory(tx, updated, { note: "PayOS sandbox QR hết hạn; không có giao dịch tiền thật." });
			for (const item of order.items) {
				await tx.book.update({
					where: { id: item.bookId },
					data: { saleStock: { increment: item.quantity } },
				});
				await recordInventoryMovement(tx, {
					bookId: item.bookId,
					type: "SALE_RETURN",
					quantity: item.quantity,
					notes: "Hoàn tồn kho khi QR PayOS sandbox hết hạn",
					metadata: { orderId: order.id, sandbox: true },
				});
			}
			await writeAuditLog(tx, {
				action: "order.payment_sandbox_expired",
				entity: "order",
				entityId: order.id,
				metadata: { paymentMethod: "PAYOS_SANDBOX" },
			});
			return true;
		});
		if (expired) expiredOrders += 1;
	}

	const requests = await prisma.loanRequest.findMany({
		where: {
			paymentMethod: "PAYOS_SANDBOX",
			paymentStatus: "PENDING",
			paymentExpiresAt: { lte: now },
		},
		select: { id: true },
		orderBy: { paymentExpiresAt: "asc" },
		take: 50,
	});
	let expiredRentals = 0;
	for (const { id } of requests) {
		const expired = await prisma.$transaction(async (tx) => {
			const request = await tx.loanRequest.findUnique({ where: { id } });
			if (!request || request.paymentMethod !== "PAYOS_SANDBOX" ||
				request.paymentStatus !== "PENDING" || !request.paymentExpiresAt ||
				request.paymentExpiresAt > now) return false;
			const changed = await tx.loanRequest.updateMany({
				where: {
					id,
					paymentMethod: "PAYOS_SANDBOX",
					paymentStatus: "PENDING",
					paymentExpiresAt: { lte: now },
				},
				data: { paymentStatus: "EXPIRED" },
			});
			if (changed.count !== 1) return false;
			await tx.rental.updateMany({
				where: { loanRequestId: id, rentalMode: "ONLINE", status: "PENDING", amountPaid: 0, paidAt: null },
				data: { status: "EXPIRED" },
			});
			await writeAuditLog(tx, {
				action: "rental.payment_sandbox_expired",
				entity: "loan_request",
				entityId: id,
				metadata: { paymentMethod: "PAYOS_SANDBOX" },
			});
			return true;
		});
		if (expired) expiredRentals += 1;
	}
	return { orders: expiredOrders, rentals: expiredRentals };
}
