import { PayOS } from "@payos/node";
import { randomInt } from "node:crypto";
import { writeAuditLog } from "@/lib/audit";
import { getPayosConfiguration, isPayosPaymentsEnabled } from "@/lib/payos";
import { prisma } from "@/lib/prisma";

const paymentWindowMs = 30 * 60 * 1000;

export function createPayosRentalOrderCode() {
	return randomInt(100_000_000, 1_000_000_000);
}

export async function createPayosRentalCheckout(loanRequestId: string) {
	let loanRequest = await prisma.loanRequest.findUnique({
		where: { id: loanRequestId },
		include: { rentals: { include: { book: { select: { title: true } } } } },
	});
	if (!loanRequest || loanRequest.paymentMethod !== "PAYOS") throw new Error("PAYOS_RENTAL_NOT_FOUND");
	if (loanRequest.paymentStatus !== "PENDING" || loanRequest.rentals.length === 0 ||
		loanRequest.rentals.some((rental) => rental.rentalMode !== "ONLINE" || rental.status !== "PENDING")) {
		throw new Error("PAYOS_RENTAL_NOT_PAYABLE");
	}
	if (!loanRequest.paymentExpiresAt || loanRequest.paymentExpiresAt <= new Date()) {
		if (loanRequest.paymentOrderCode || loanRequest.checkoutUrl || loanRequest.paymentLinkId) {
			throw new Error("PAYOS_CHECKOUT_EXPIRED");
		}
		const paymentExpiresAt = new Date(Date.now() + paymentWindowMs);
		const claimed = await prisma.loanRequest.updateMany({
			where: {
				id: loanRequest.id,
				paymentMethod: "PAYOS",
				paymentStatus: "PENDING",
				paymentOrderCode: null,
			},
			data: { paymentOrderCode: createPayosRentalOrderCode(), paymentExpiresAt },
		});
		if (claimed.count !== 1) {
			loanRequest = await prisma.loanRequest.findUnique({
				where: { id: loanRequestId },
				include: { rentals: { include: { book: { select: { title: true } } } } },
			});
			if (!loanRequest) throw new Error("PAYOS_RENTAL_NOT_FOUND");
		} else {
			loanRequest = await prisma.loanRequest.findUniqueOrThrow({
				where: { id: loanRequestId },
				include: { rentals: { include: { book: { select: { title: true } } } } },
			});
		}
	}
	if (!loanRequest.paymentOrderCode || !loanRequest.paymentExpiresAt ||
		loanRequest.paymentExpiresAt <= new Date()) {
		throw new Error("PAYOS_CHECKOUT_EXPIRED");
	}
	const amount = loanRequest.rentals.reduce((sum, rental) => sum + rental.total, 0);
	const { client, returnUrl, cancelUrl, maxAmount } = getPayosConfiguration();
	if (!Number.isSafeInteger(amount) || amount <= 0 || amount > maxAmount) {
		throw new Error("PAYOS_AMOUNT_LIMIT_EXCEEDED");
	}
	if (loanRequest.checkoutUrl) {
		return {
			checkoutUrl: loanRequest.checkoutUrl,
			qrCode: loanRequest.paymentQrCode ?? loanRequest.checkoutUrl,
			expiresAt: loanRequest.paymentExpiresAt,
			amount,
		};
	}

	const paymentLink = await client.paymentRequests.create({
		orderCode: loanRequest.paymentOrderCode,
		amount,
		description: `BNR${String(loanRequest.paymentOrderCode).slice(-7)}`,
		items: loanRequest.rentals.map((rental) => ({
			name: `Thuê online: ${rental.book.title}`.slice(0, 100),
			quantity: 1,
			price: rental.total,
		})),
		cancelUrl,
		returnUrl,
		expiredAt: Math.floor(loanRequest.paymentExpiresAt.getTime() / 1000),
	});
	const checkoutUrl = new URL(paymentLink.checkoutUrl);
	if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "pay.payos.vn") {
		throw new Error("PAYOS_CHECKOUT_URL_INVALID");
	}
	const saved = await prisma.loanRequest.updateMany({
		where: {
			id: loanRequest.id,
			paymentMethod: "PAYOS",
			paymentStatus: "PENDING",
			paymentOrderCode: loanRequest.paymentOrderCode,
			checkoutUrl: null,
		},
		data: {
			paymentLinkId: paymentLink.paymentLinkId,
			checkoutUrl: checkoutUrl.href,
			paymentQrCode: paymentLink.qrCode,
		},
	});
	if (saved.count === 0) {
		const current = await prisma.loanRequest.findUnique({
			where: { id: loanRequest.id },
			select: { checkoutUrl: true, paymentQrCode: true, paymentExpiresAt: true },
		});
		if (current?.checkoutUrl) {
			return {
				checkoutUrl: current.checkoutUrl,
				qrCode: current.paymentQrCode ?? current.checkoutUrl,
				expiresAt: current.paymentExpiresAt,
				amount,
			};
		}
		throw new Error("PAYOS_RENTAL_NOT_PAYABLE");
	}
	return {
		checkoutUrl: checkoutUrl.href,
		qrCode: paymentLink.qrCode,
		expiresAt: loanRequest.paymentExpiresAt,
		amount,
	};
}

export async function applyPayosRentalPayment(payment: {
	orderCode: number;
	amount: number;
	paymentLinkId: string;
	reference?: string;
}) {
	return prisma.$transaction(async (tx) => {
		const request = await tx.loanRequest.findUnique({
			where: { paymentOrderCode: payment.orderCode },
			include: { rentals: true },
		});
		if (!request || request.paymentMethod !== "PAYOS") throw new Error("PAYOS_RENTAL_NOT_FOUND");
		const amount = request.rentals.reduce((sum, rental) => sum + rental.total, 0);
		if (amount !== payment.amount) throw new Error("PAYOS_AMOUNT_MISMATCH");
		if (request.paymentLinkId && request.paymentLinkId !== payment.paymentLinkId) {
			throw new Error("PAYOS_LINK_MISMATCH");
		}
		if (request.paymentStatus === "PAID") {
			return {
				duplicate: true,
				expired: request.rentals.some((rental) => rental.status === "EXPIRED"),
			};
		}
		if (request.paymentStatus !== "PENDING" && request.paymentStatus !== "EXPIRED") {
			throw new Error("PAYOS_RENTAL_NOT_PAYABLE");
		}
		if (request.rentals.some((rental) => rental.rentalMode !== "ONLINE")) {
			throw new Error("PAYOS_RENTAL_NOT_PAYABLE");
		}

		const paidAt = new Date();
		const expired = request.paymentStatus === "EXPIRED" ||
			(request.paymentExpiresAt !== null && request.paymentExpiresAt <= paidAt) ||
			request.rentals.some((rental) => rental.status === "EXPIRED");
		const changed = await tx.loanRequest.updateMany({
			where: {
				id: request.id,
				paymentMethod: "PAYOS",
				paymentStatus: request.paymentStatus,
			},
			data: {
				paymentStatus: "PAID",
				paymentLinkId: request.paymentLinkId ?? payment.paymentLinkId,
				paymentReference: payment.reference ?? null,
			},
		});
		if (changed.count !== 1) throw new Error("PAYOS_RENTAL_NOT_PAYABLE");

		for (const rental of request.rentals) {
			const startDate = paidAt;
			const dueDate = new Date(startDate.getTime() + rental.days * 24 * 60 * 60 * 1000);
			const updated = await tx.rental.updateMany({
				where: {
					id: rental.id,
					status: expired ? { in: ["PENDING", "EXPIRED"] } : "PENDING",
					rentalMode: "ONLINE",
					amountPaid: 0,
					paidAt: null,
				},
				data: {
					amountPaid: rental.total,
					paidAt,
					...(expired
						? { status: "EXPIRED" as const }
						: { status: "ACTIVE" as const, startDate, dueDate }),
				},
			});
			if (updated.count !== 1) throw new Error("PAYOS_RENTAL_NOT_PAYABLE");
		}
		if (expired) {
			await tx.securityAlert.createMany({
				data: [{
					dedupeKey: `payos-late-rental-payment-${request.id}`,
					type: "PAYMENT_AFTER_EXPIRY",
					severity: "HIGH",
					description: "PayOS ghi nhận thanh toán thuê online sau khi mã QR hết hạn; cần đối soát và xử lý hoàn tiền thủ công.",
					metadata: { loanRequestId: request.id, orderCode: payment.orderCode },
				}],
				skipDuplicates: true,
			});
		}
		await writeAuditLog(tx, {
			action: expired ? "rental.payment_received_after_expiry" : "rental.payment_received",
			entity: "loan_request",
			entityId: request.id,
			metadata: { paymentMethod: "PAYOS", amount: payment.amount, rentalCount: request.rentals.length },
		});
		return { duplicate: false, expired };
	});
}

async function expirePayosRentalRequest(id: string) {
	return prisma.$transaction(async (tx) => {
		const request = await tx.loanRequest.findUnique({ where: { id }, include: { rentals: true } });
		if (!request || request.paymentMethod !== "PAYOS" || request.paymentStatus !== "PENDING") return false;
		const changed = await tx.loanRequest.updateMany({
			where: { id, paymentMethod: "PAYOS", paymentStatus: "PENDING" },
			data: { paymentStatus: "EXPIRED" },
		});
		if (changed.count !== 1) return false;
		await tx.rental.updateMany({
			where: { loanRequestId: id, rentalMode: "ONLINE", status: "PENDING", amountPaid: 0, paidAt: null },
			data: { status: "EXPIRED" },
		});
		await writeAuditLog(tx, {
			action: "rental.payment_expired",
			entity: "loan_request",
			entityId: id,
			metadata: { paymentMethod: "PAYOS" },
		});
		return true;
	});
}

async function recordPayosPartialRentalPayment(id: string, amountPaid: number) {
	await prisma.securityAlert.createMany({
		data: [{
			dedupeKey: `payos-partial-rental-payment-${id}`,
			type: "PAYOS_PARTIAL_PAYMENT",
			severity: "HIGH",
			description: "PayOS ghi nhận khoản thanh toán thuê online chưa đủ; cần đối soát trước khi kích hoạt quyền đọc.",
			metadata: { loanRequestId: id, amountPaid },
		}],
		skipDuplicates: true,
	});
}

export async function reconcileExpiredPayosRentals(now = new Date()) {
	if (!isPayosPaymentsEnabled()) return 0;
	const { client } = getPayosConfiguration();
	const requests = await prisma.loanRequest.findMany({
		where: {
			paymentMethod: "PAYOS",
			paymentStatus: "PENDING",
			paymentExpiresAt: { lte: now },
			paymentOrderCode: { not: null },
		},
		select: {
			id: true,
			paymentOrderCode: true,
			paymentLinkId: true,
			rentals: { select: { total: true } },
		},
		orderBy: { paymentExpiresAt: "asc" },
		take: 50,
	});
	let expiredCount = 0;
	for (const request of requests) {
		if (!request.paymentOrderCode) continue;
		const amount = request.rentals.reduce((sum, rental) => sum + rental.total, 0);
		try {
			const paymentLink = request.paymentLinkId
				? await client.paymentRequests.get(request.paymentLinkId)
				: await client.paymentRequests.get(request.paymentOrderCode);
			if (paymentLink.status === "PAID") {
				if (paymentLink.amountPaid === amount) {
					await applyPayosRentalPayment({
						orderCode: request.paymentOrderCode,
						amount: paymentLink.amountPaid,
						paymentLinkId: paymentLink.id,
						...(paymentLink.transactions[0]?.reference ? { reference: paymentLink.transactions[0].reference } : {}),
					});
				} else {
					await recordPayosPartialRentalPayment(request.id, paymentLink.amountPaid);
				}
				continue;
			}
			if (paymentLink.amountPaid > 0) {
				await recordPayosPartialRentalPayment(request.id, paymentLink.amountPaid);
				continue;
			}
			let settled = paymentLink;
			if (paymentLink.status === "PENDING") {
				settled = request.paymentLinkId
					? await client.paymentRequests.cancel(request.paymentLinkId, "Rental payment expired")
					: await client.paymentRequests.cancel(request.paymentOrderCode, "Rental payment expired");
			}
			if (settled.amountPaid > 0) {
				if (settled.status === "PAID" && settled.amountPaid === amount) {
					await applyPayosRentalPayment({
						orderCode: request.paymentOrderCode,
						amount: settled.amountPaid,
						paymentLinkId: settled.id,
						...(settled.transactions[0]?.reference ? { reference: settled.transactions[0].reference } : {}),
					});
				} else {
					await recordPayosPartialRentalPayment(request.id, settled.amountPaid);
				}
				continue;
			}
			if (["CANCELLED", "EXPIRED", "FAILED"].includes(settled.status)) {
				if (await expirePayosRentalRequest(request.id)) expiredCount += 1;
			}
		} catch (error) {
			if (!(error instanceof PayOS.NotFoundError)) {
				console.error(JSON.stringify({
					event: "payos_rental_expiration_reconciliation_failed",
					loanRequestId: request.id,
					errorName: error instanceof Error ? error.name : "UnknownError",
					timestamp: new Date().toISOString(),
				}));
				continue;
			}
			if (await expirePayosRentalRequest(request.id)) expiredCount += 1;
		}
	}
	return expiredCount;
}

export function isKnownPayosRentalError(error: unknown) {
	return error instanceof Error && [
		"PAYOS_RENTAL_NOT_FOUND",
		"PAYOS_RENTAL_NOT_PAYABLE",
		"PAYOS_CHECKOUT_EXPIRED",
		"PAYOS_AMOUNT_LIMIT_EXCEEDED",
	].includes(error.message);
}
