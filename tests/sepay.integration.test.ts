import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { test } from "node:test";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("SePay requires an exact transfer and applies purchase and rental payments once", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const previousEnvironment = {
		nodeEnv: process.env.NODE_ENV,
		testEnabled: process.env.SEPAY_TEST_ENABLED,
		account: process.env.SEPAY_TEST_BANK_ACCOUNT,
		bin: process.env.SEPAY_TEST_BANK_BIN,
		secret: process.env.SEPAY_TEST_WEBHOOK_SECRET,
		maxAmount: process.env.SEPAY_TEST_MAX_PAYMENT_AMOUNT_VND,
	};
	Object.assign(process.env, {
		NODE_ENV: "development",
		SEPAY_TEST_ENABLED: "true",
		SEPAY_TEST_BANK_ACCOUNT: "0123456789",
		SEPAY_TEST_BANK_BIN: "970436",
		SEPAY_TEST_WEBHOOK_SECRET: "integration-test-secret-that-is-long-enough",
		SEPAY_TEST_MAX_PAYMENT_AMOUNT_VND: "2000000000",
	});

	const { createSePayOrderCheckout, createSePayRentalCheckout, applySePayTransaction, isSePayUniqueTransactionError } =
		await import("../src/lib/sepay-payments");
	const { createRentalBatch } = await import("../src/lib/services/rental-service");
	const { createPurchaseOrder } = await import("../src/lib/services/purchase-service");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const category = await prisma.category.create({ data: { name: `SePay ${suffix}`, slug: `sepay-${suffix}` } });
	const user = await prisma.user.create({
		data: { name: "SePay Integration", email: `sepay-${suffix}@example.test`, passwordHash: "unused" },
	});
	const book = await prisma.book.create({
		data: {
			title: "SePay Integration Fixture",
			slug: `sepay-${suffix}`,
			author: "Test",
			description: "Disposable SePay payment fixture",
			pricePerDay: 1000,
			salePrice: 100_000,
			saleStock: 5,
			hasDigitalContent: true,
			categoryId: category.id,
		},
	});
	let loanRequestId: string | null = null;
	let orderId: string | null = null;
	const transactionIds: number[] = [];

	try {
		const created = await createRentalBatch({
			userId: user.id,
			items: [{ bookId: book.id, days: 7 }],
			rentalMode: "ONLINE",
			paymentMethod: "SEPAY_TEST",
			idempotencyKey: `sepay-${suffix}`,
		});
		assert.ok(created.loanRequest);
		loanRequestId = created.loanRequest.id;
		const payment = await createSePayRentalCheckout(loanRequestId);
		const mismatchId = Number.parseInt(randomBytes(6).toString("hex"), 16);
		transactionIds.push(mismatchId);
		const transfer = {
			id: mismatchId,
			gateway: "Vietcombank",
			transactionDate: new Date().toISOString(),
			accountNumber: "0123456789",
			content: payment.paymentCode,
			code: payment.paymentCode,
			transferType: "in",
			transferAmount: payment.amount,
		} as const;
		const payload = { ...transfer, referenceCode: "TEST-REFERENCE" };

		const mismatch = await applySePayTransaction({
			mode: "test",
			data: { ...transfer, transferAmount: payment.amount + 1 },
			payload: { ...payload, transferAmount: payment.amount + 1 },
		});
		assert.equal(mismatch.status, "AMOUNT_MISMATCH");
		assert.equal((await prisma.loanRequest.findUniqueOrThrow({ where: { id: loanRequestId } })).paymentStatus, "PENDING");

		const rentalTransactionId = Number.parseInt(randomBytes(6).toString("hex"), 16);
		transactionIds.push(rentalTransactionId);
		const paidTransfer = { ...transfer, id: rentalTransactionId };
		const paidPayload = { ...payload, id: rentalTransactionId };
		const applied = await applySePayTransaction({ mode: "test", data: paidTransfer, payload: paidPayload });
		assert.equal(applied.status, "APPLIED");
		await assert.rejects(
			applySePayTransaction({ mode: "test", data: paidTransfer, payload: paidPayload }),
			(error: unknown) => isSePayUniqueTransactionError(error),
		);

		const purchase = await createPurchaseOrder({
			userId: user.id,
			items: [{ bookId: book.id, quantity: 1 }],
			paymentMethod: "SEPAY_TEST",
			shippingMethod: "STANDARD",
			address: {
				recipientName: "Integration Buyer",
				recipientPhone: "0900000000",
				addressDetail: "12 Test Street",
				addressWard: "Test Ward",
				addressProvince: "Test Province",
			},
			idempotencyKey: `sepay-order-${suffix}`,
		});
		orderId = purchase.order.id;
		assert.equal(purchase.order.deliveryStatus, "AWAITING_PAYMENT");
		assert.equal(purchase.order.shippingFee, 30_000);
		assert.equal(purchase.order.total, 130_000);
		const orderPayment = await createSePayOrderCheckout(orderId);
		assert.equal(orderPayment.amount, 130_000);
		const orderTransactionId = Number.parseInt(randomBytes(6).toString("hex"), 16);
		transactionIds.push(orderTransactionId);
		const orderTransfer = {
			...paidTransfer,
			id: orderTransactionId,
			content: orderPayment.paymentCode,
			code: orderPayment.paymentCode,
			transferAmount: orderPayment.amount,
		};
		const orderResult = await applySePayTransaction({
			mode: "test",
			data: orderTransfer,
			payload: { ...orderTransfer, referenceCode: "ORDER-TEST-REFERENCE" },
		});
		assert.equal(orderResult.status, "APPLIED");

		const [request, rental, recorded] = await Promise.all([
			prisma.loanRequest.findUniqueOrThrow({ where: { id: loanRequestId } }),
			prisma.rental.findFirstOrThrow({ where: { loanRequestId } }),
			prisma.sePayTransaction.findUniqueOrThrow({ where: { mode_id: { mode: "test", id: BigInt(mismatchId) } } }),
		]);
		assert.equal(request.paymentStatus, "PAID");
		assert.equal(rental.status, "ACTIVE");
		assert.equal(rental.amountPaid, payment.amount);
		assert.equal(recorded.status, "AMOUNT_MISMATCH");
		const paidOrder = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
		assert.equal(paidOrder.paymentStatus, "PAID");
		assert.equal(paidOrder.deliveryStatus, "PREPARING");
	} finally {
		if (transactionIds.length) {
			await prisma.sePayTransaction.deleteMany({ where: { mode: "test", id: { in: transactionIds.map(BigInt) } } });
		}
		if (loanRequestId) {
			await prisma.auditLog.deleteMany({ where: { entityId: loanRequestId } });
			await prisma.rental.deleteMany({ where: { loanRequestId } });
			await prisma.loanRequest.delete({ where: { id: loanRequestId } });
		}
		if (orderId) {
			await prisma.auditLog.deleteMany({ where: { entityId: orderId } });
			await prisma.order.delete({ where: { id: orderId } });
		}
		if (transactionIds.length) {
			await prisma.securityAlert.deleteMany({
				where: { dedupeKey: { in: transactionIds.map((id) => `sepay-test-amount_mismatch-${id}`) } },
			});
		}
		await prisma.auditLog.deleteMany({ where: { actorId: user.id } });
		await prisma.inventoryMovement.deleteMany({ where: { bookId: book.id } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.user.delete({ where: { id: user.id } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
		if (previousEnvironment.nodeEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
		else Object.assign(process.env, { NODE_ENV: previousEnvironment.nodeEnv });
		for (const [key, value] of [
			["SEPAY_TEST_ENABLED", previousEnvironment.testEnabled],
			["SEPAY_TEST_BANK_ACCOUNT", previousEnvironment.account],
			["SEPAY_TEST_BANK_BIN", previousEnvironment.bin],
			["SEPAY_TEST_WEBHOOK_SECRET", previousEnvironment.secret],
			["SEPAY_TEST_MAX_PAYMENT_AMOUNT_VND", previousEnvironment.maxAmount],
		] as const) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
});
