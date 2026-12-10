import { Prisma, type SePayTransactionStatus } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { recordInventoryMovement } from "@/lib/library";
import { recordOrderStatusHistory } from "@/lib/order-history";
import { prisma } from "@/lib/prisma";
import { releaseVoucherRedemption } from "@/lib/vouchers";
import { refundOrderCoins } from "@/lib/coin-ledger";
import { writeAuditLog } from "@/lib/audit";
import {
	buildSePayQrPayload,
	extractSePayPaymentCode,
	getSePayConfiguration,
	normalizeSePayReference,
	sePayModeForPaymentMethod,
	type SePayMode,
	type SePayWebhookData,
} from "@/lib/sepay";

const paymentWindowMs = 30 * 60 * 1000;

function createPaymentCode() {
	return `BN${randomBytes(8).toString("hex").toUpperCase()}`;
}

function assertSePayAmount(amount: number, maxAmount: number) {
	if (!Number.isSafeInteger(amount) || amount <= 0 || amount > maxAmount) {
		throw new Error("SEPAY_AMOUNT_LIMIT_EXCEEDED");
	}
}

async function createCheckoutDetails(input: {
	mode: SePayMode;
	amount: number;
	code: string;
	expiresAt: Date;
}) {
	const configuration = getSePayConfiguration(input.mode);
	assertSePayAmount(input.amount, configuration.maxAmount);
	return {
		qrCode: buildSePayQrPayload({
			bankBin: configuration.bankBin,
			accountNumber: configuration.accountNumber,
			amount: input.amount,
			paymentCode: input.code,
		}),
		paymentCode: input.code,
		amount: input.amount,
		expiresAt: input.expiresAt,
		bankBin: configuration.bankBin,
		bankAccount: configuration.accountNumber,
	};
}

export async function createSePayOrderCheckout(orderId: string) {
	let order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
	if (!order) throw new Error("SEPAY_ORDER_NOT_FOUND");
	const mode = sePayModeForPaymentMethod(order.paymentMethod);
	if (!mode) throw new Error("SEPAY_ORDER_NOT_FOUND");
	if (order.status !== "CONFIRMED" || order.paymentStatus !== "PENDING" ||
		order.deliveryStatus !== "AWAITING_PAYMENT" || order.shippingFee === null) {
		throw new Error("SEPAY_ORDER_NOT_PAYABLE");
	}
	const configuration = getSePayConfiguration(mode);
	assertSePayAmount(order.total, configuration.maxAmount);

	if (order.paymentExpiresAt && order.paymentExpiresAt <= new Date()) {
		throw new Error("SEPAY_CHECKOUT_EXPIRED");
	}
	if (!order.sepayPaymentCode) {
		const paymentExpiresAt = new Date(Date.now() + paymentWindowMs);
		const claimed = await prisma.order.updateMany({
			where: {
				id: order.id,
				paymentMethod: order.paymentMethod,
				paymentStatus: "PENDING",
				deliveryStatus: "AWAITING_PAYMENT",
				sepayPaymentCode: null,
			},
			data: { sepayPaymentCode: createPaymentCode(), paymentExpiresAt },
		});
		if (claimed.count !== 1) {
			order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
			if (!order) throw new Error("SEPAY_ORDER_NOT_FOUND");
		} else {
			order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
		}
	}
	if (!order.sepayPaymentCode || !order.paymentExpiresAt || order.paymentExpiresAt <= new Date()) {
		throw new Error("SEPAY_CHECKOUT_EXPIRED");
	}
	const payment = await createCheckoutDetails({
		mode,
		amount: order.total,
		code: order.sepayPaymentCode,
		expiresAt: order.paymentExpiresAt,
	});
	await prisma.order.updateMany({
		where: {
			id: order.id,
			paymentStatus: "PENDING",
			sepayPaymentCode: order.sepayPaymentCode,
			paymentQrCode: null,
		},
		data: { paymentQrCode: payment.qrCode },
	});
	return payment;
}

export async function createSePayRentalCheckout(loanRequestId: string) {
	let request = await prisma.loanRequest.findUnique({
		where: { id: loanRequestId },
		include: { rentals: { include: { book: { select: { title: true } } } } },
	});
	if (!request) throw new Error("SEPAY_RENTAL_NOT_FOUND");
	const mode = sePayModeForPaymentMethod(request.paymentMethod);
	if (!mode) throw new Error("SEPAY_RENTAL_NOT_FOUND");
	if (request.paymentStatus !== "PENDING" || request.rentals.length === 0 ||
		request.rentals.some((rental) => rental.rentalMode !== "ONLINE" || rental.status !== "PENDING")) {
		throw new Error("SEPAY_RENTAL_NOT_PAYABLE");
	}
	const amount = request.rentals.reduce((sum, rental) => sum + rental.total, 0);
	const configuration = getSePayConfiguration(mode);
	assertSePayAmount(amount, configuration.maxAmount);

	if (request.paymentExpiresAt && request.paymentExpiresAt <= new Date()) {
		throw new Error("SEPAY_CHECKOUT_EXPIRED");
	}
	if (!request.sepayPaymentCode) {
		const claimed = await prisma.loanRequest.updateMany({
			where: {
				id: request.id,
				paymentMethod: request.paymentMethod,
				paymentStatus: "PENDING",
				sepayPaymentCode: null,
			},
			data: {
				sepayPaymentCode: createPaymentCode(),
				paymentExpiresAt: new Date(Date.now() + paymentWindowMs),
			},
		});
		if (claimed.count !== 1) {
			request = await prisma.loanRequest.findUnique({
				where: { id: loanRequestId },
				include: { rentals: { include: { book: { select: { title: true } } } } },
			});
			if (!request) throw new Error("SEPAY_RENTAL_NOT_FOUND");
		} else {
			request = await prisma.loanRequest.findUniqueOrThrow({
				where: { id: loanRequestId },
				include: { rentals: { include: { book: { select: { title: true } } } } },
			});
		}
	}
	if (!request.sepayPaymentCode || !request.paymentExpiresAt || request.paymentExpiresAt <= new Date()) {
		throw new Error("SEPAY_CHECKOUT_EXPIRED");
	}
	const payment = await createCheckoutDetails({
		mode,
		amount,
		code: request.sepayPaymentCode,
		expiresAt: request.paymentExpiresAt,
	});
	await prisma.loanRequest.updateMany({
		where: {
			id: request.id,
			paymentStatus: "PENDING",
			sepayPaymentCode: request.sepayPaymentCode,
			paymentQrCode: null,
		},
		data: { paymentQrCode: payment.qrCode },
	});
	return payment;
}

function getTransactionPayload(value: unknown): Prisma.InputJsonValue {
	return value as Prisma.InputJsonValue;
}

async function addSePayAlert(
	tx: Prisma.TransactionClient,
	input: { id: number; mode: SePayMode; type: string; description: string; metadata?: Prisma.InputJsonValue },
) {
	await tx.securityAlert.createMany({
		data: [{
			dedupeKey: `sepay-${input.mode}-${input.type.toLowerCase()}-${input.id}`,
			type: input.type,
			severity: "HIGH",
			description: input.description,
			...(input.metadata ? { metadata: input.metadata } : {}),
		}],
		skipDuplicates: true,
	});
}

async function expireOrderInTransaction(tx: Prisma.TransactionClient, orderId: string) {
	const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
	if (!order || order.paymentStatus !== "PENDING" || order.status !== "CONFIRMED" ||
		(order.paymentMethod !== "SEPAY" && order.paymentMethod !== "SEPAY_TEST")) return false;
	const changed = await tx.order.updateMany({
		where: { id: order.id, status: "CONFIRMED", paymentStatus: "PENDING", paymentMethod: order.paymentMethod },
		data: {
			status: "EXPIRED",
			...(order.deliveryStatus === "AWAITING_PAYMENT" ? { deliveryStatus: "EXPIRED" as const } : {}),
		},
	});
	if (changed.count !== 1) return false;
	const expired = await tx.order.findUnique({ where: { id: order.id } });
	if (!expired) throw new Error("SEPAY_ORDER_NOT_FOUND");
	await recordOrderStatusHistory(tx, expired, { note: "Đơn SePay hết hạn; tồn kho bán được hoàn lại." });
	await releaseVoucherRedemption(tx, order.id);
	await refundOrderCoins(tx, order.id);
	for (const item of order.items) {
		await tx.book.update({ where: { id: item.bookId }, data: { saleStock: { increment: item.quantity } } });
		await recordInventoryMovement(tx, {
			bookId: item.bookId,
			type: "SALE_RETURN",
			quantity: item.quantity,
			notes: "Hoàn tồn kho khi mã SePay hết hạn",
			metadata: { orderId: order.id },
		});
	}
	await writeAuditLog(tx, {
		action: "order.payment_expired",
		entity: "order",
		entityId: order.id,
		metadata: { paymentMethod: order.paymentMethod },
	});
	return true;
}

async function recordExpiredRental(tx: Prisma.TransactionClient, loanRequestId: string) {
	await tx.loanRequest.updateMany({
		where: { id: loanRequestId, paymentStatus: "PENDING" },
		data: { paymentStatus: "EXPIRED" },
	});
	await tx.rental.updateMany({
		where: { loanRequestId, rentalMode: "ONLINE", status: "PENDING", amountPaid: 0, paidAt: null },
		data: { status: "EXPIRED" },
	});
}

export async function applySePayTransaction(input: {
	mode: SePayMode;
	data: SePayWebhookData;
	payload: unknown;
}) {
	const configuration = getSePayConfiguration(input.mode);
	return prisma.$transaction(async (tx) => {
		await tx.sePayTransaction.create({
			data: {
				id: BigInt(input.data.id),
				mode: input.mode,
				gateway: input.data.gateway,
				transactionDate: input.data.transactionDate,
				accountNumber: input.data.accountNumber,
				transferType: input.data.transferType.toUpperCase(),
				transferAmount: BigInt(input.data.transferAmount),
				content: input.data.content,
				paymentCode: input.data.code ?? null,
				referenceCode: input.data.referenceCode ?? null,
				status: "OUTGOING",
				payload: getTransactionPayload(input.payload),
			},
		});

		let status: SePayTransactionStatus = "UNMATCHED";
		let orderId: string | null = null;
		let loanRequestId: string | null = null;

		if (input.data.transferType.toUpperCase() !== "IN") {
			status = "OUTGOING";
		} else if (normalizeSePayReference(input.data.accountNumber) !== normalizeSePayReference(configuration.accountNumber)) {
			status = "WRONG_ACCOUNT";
			await addSePayAlert(tx, {
				id: input.data.id,
				mode: input.mode,
				type: "WRONG_ACCOUNT",
				description: "SePay webhook báo giao dịch vào tài khoản nhận tiền không khớp cấu hình.",
				metadata: { gateway: input.data.gateway },
			});
		} else {
			const paymentCode = extractSePayPaymentCode(input.data);
			const [order, request] = paymentCode
				? await Promise.all([
					tx.order.findUnique({ where: { sepayPaymentCode: paymentCode }, include: { items: true } }),
					tx.loanRequest.findUnique({ where: { sepayPaymentCode: paymentCode }, include: { rentals: true } }),
				])
				: [null, null];
			if (order && request) {
				status = "UNMATCHED";
			} else if (order && sePayModeForPaymentMethod(order.paymentMethod) === input.mode) {
				orderId = order.id;
				if (BigInt(order.total) !== BigInt(input.data.transferAmount)) {
					status = "AMOUNT_MISMATCH";
					await addSePayAlert(tx, {
						id: input.data.id,
						mode: input.mode,
						type: "AMOUNT_MISMATCH",
						description: "SePay nhận được số tiền khác chính xác với tổng tiền đơn hàng; không tự xác nhận thanh toán.",
						metadata: { orderId: order.id, expectedAmount: order.total, receivedAmount: input.data.transferAmount },
					});
				} else if (order.paymentStatus !== "PENDING" || order.status !== "CONFIRMED" ||
					order.deliveryStatus !== "AWAITING_PAYMENT" ||
					(order.paymentExpiresAt !== null && order.paymentExpiresAt <= new Date())) {
					status = "LATE_PAYMENT";
					await expireOrderInTransaction(tx, order.id);
					await addSePayAlert(tx, {
						id: input.data.id,
						mode: input.mode,
						type: "LATE_PAYMENT",
						description: "SePay nhận được tiền sau khi đơn đã thanh toán, bị hủy hoặc mã QR hết hạn; cần đối soát thủ công.",
						metadata: { orderId: order.id, amount: input.data.transferAmount },
					});
				} else {
					const changed = await tx.order.updateMany({
						where: {
							id: order.id,
							paymentMethod: order.paymentMethod,
							paymentStatus: "PENDING",
							status: "CONFIRMED",
							deliveryStatus: "AWAITING_PAYMENT",
						},
						data: {
							paymentStatus: "PAID",
							deliveryStatus: "PREPARING",
							paymentReference: input.data.referenceCode ?? null,
							paidAt: new Date(),
						},
					});
					if (changed.count !== 1) throw new Error("SEPAY_ORDER_NOT_PAYABLE");
					const updated = await tx.order.findUnique({ where: { id: order.id } });
					if (!updated) throw new Error("SEPAY_ORDER_NOT_FOUND");
					await recordOrderStatusHistory(tx, updated, { note: "SePay xác nhận đã nhận đủ tiền." });
					await writeAuditLog(tx, {
						action: "order.payment_received",
						entity: "order",
						entityId: order.id,
						metadata: { paymentMethod: order.paymentMethod, amount: input.data.transferAmount },
					});
					status = "APPLIED";
				}
			} else if (request && sePayModeForPaymentMethod(request.paymentMethod) === input.mode) {
				loanRequestId = request.id;
				const amount = request.rentals.reduce((sum, rental) => sum + rental.total, 0);
				if (BigInt(amount) !== BigInt(input.data.transferAmount)) {
					status = "AMOUNT_MISMATCH";
					await addSePayAlert(tx, {
						id: input.data.id,
						mode: input.mode,
						type: "AMOUNT_MISMATCH",
						description: "SePay nhận được số tiền khác chính xác với phí thuê online; không tự kích hoạt quyền đọc.",
						metadata: { loanRequestId: request.id, expectedAmount: amount, receivedAmount: input.data.transferAmount },
					});
				} else if (request.paymentStatus !== "PENDING" ||
					(request.paymentExpiresAt !== null && request.paymentExpiresAt <= new Date()) ||
					request.rentals.some((rental) => rental.rentalMode !== "ONLINE" || rental.status !== "PENDING")) {
					status = "LATE_PAYMENT";
					await recordExpiredRental(tx, request.id);
					await addSePayAlert(tx, {
						id: input.data.id,
						mode: input.mode,
						type: "LATE_PAYMENT",
						description: "SePay nhận được tiền sau khi phiếu thuê đã hết hạn hoặc được xử lý; cần đối soát thủ công.",
						metadata: { loanRequestId: request.id, amount: input.data.transferAmount },
					});
				} else {
					const paidAt = new Date();
					const changed = await tx.loanRequest.updateMany({
						where: { id: request.id, paymentStatus: "PENDING", paymentMethod: request.paymentMethod },
						data: {
							paymentStatus: "PAID",
							paymentReference: input.data.referenceCode ?? null,
						},
					});
					if (changed.count !== 1) throw new Error("SEPAY_RENTAL_NOT_PAYABLE");
					for (const rental of request.rentals) {
						const dueDate = new Date(paidAt.getTime() + rental.days * 24 * 60 * 60 * 1000);
						const updated = await tx.rental.updateMany({
							where: { id: rental.id, status: "PENDING", rentalMode: "ONLINE", amountPaid: 0, paidAt: null },
							data: { status: "ACTIVE", amountPaid: rental.total, paidAt, startDate: paidAt, dueDate },
						});
						if (updated.count !== 1) throw new Error("SEPAY_RENTAL_NOT_PAYABLE");
					}
					await writeAuditLog(tx, {
						action: "rental.payment_received",
						entity: "loan_request",
						entityId: request.id,
						metadata: { paymentMethod: request.paymentMethod, amount, rentalCount: request.rentals.length },
					});
					status = "APPLIED";
				}
			} else {
				status = "UNMATCHED";
				await addSePayAlert(tx, {
					id: input.data.id,
					mode: input.mode,
					type: "UNMATCHED",
					description: "SePay nhận được giao dịch không khớp mã thanh toán đang chờ; cần đối soát thủ công.",
					metadata: { paymentCode, amount: input.data.transferAmount },
				});
			}
		}

		await tx.sePayTransaction.update({
			where: { mode_id: { mode: input.mode, id: BigInt(input.data.id) } },
			data: { status, orderId, loanRequestId },
		});
		return { status, duplicate: false };
	});
}

export async function expireSePayPayments(now = new Date()) {
	const expiredOrders = await prisma.order.findMany({
		where: {
			status: "CONFIRMED",
			paymentStatus: "PENDING",
			paymentMethod: { in: ["SEPAY", "SEPAY_TEST"] },
			deliveryStatus: "AWAITING_PAYMENT",
			paymentExpiresAt: { lte: now },
		},
		select: { id: true },
		orderBy: { paymentExpiresAt: "asc" },
		take: 50,
	});
	const expiredRequests = await prisma.loanRequest.findMany({
		where: {
			paymentStatus: "PENDING",
			paymentMethod: { in: ["SEPAY", "SEPAY_TEST"] },
			paymentExpiresAt: { lte: now },
		},
		select: { id: true },
		orderBy: { paymentExpiresAt: "asc" },
		take: 50,
	});
	let count = 0;
	for (const order of expiredOrders) {
		if (await prisma.$transaction((tx) => expireOrderInTransaction(tx, order.id))) count += 1;
	}
	for (const request of expiredRequests) {
		const expired = await prisma.$transaction(async (tx) => {
			const changed = await tx.loanRequest.updateMany({
				where: { id: request.id, paymentStatus: "PENDING", paymentMethod: { in: ["SEPAY", "SEPAY_TEST"] } },
				data: { paymentStatus: "EXPIRED" },
			});
			if (changed.count !== 1) return false;
			await tx.rental.updateMany({
				where: { loanRequestId: request.id, rentalMode: "ONLINE", status: "PENDING", amountPaid: 0, paidAt: null },
				data: { status: "EXPIRED" },
			});
			await writeAuditLog(tx, {
				action: "rental.payment_expired",
				entity: "loan_request",
				entityId: request.id,
				metadata: { paymentMethod: "SEPAY" },
			});
			return true;
		});
		if (expired) count += 1;
	}
	return count;
}

export function isKnownSePayPaymentError(error: unknown) {
	return error instanceof Error && [
		"SEPAY_ORDER_NOT_FOUND",
		"SEPAY_ORDER_NOT_PAYABLE",
		"SEPAY_RENTAL_NOT_FOUND",
		"SEPAY_RENTAL_NOT_PAYABLE",
		"SEPAY_CHECKOUT_EXPIRED",
		"SEPAY_AMOUNT_LIMIT_EXCEEDED",
	].includes(error.message);
}

export function isSePayUniqueTransactionError(error: unknown) {
	return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
