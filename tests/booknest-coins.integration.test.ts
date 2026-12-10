import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { test } from "node:test";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test("purchase coin redemption, delivered-order earning, and unpaid-order refund are atomic", {
	skip: !testDatabaseUrl && "Set TEST_DATABASE_URL to a migrated, disposable PostgreSQL database.",
}, async () => {
	const { createPurchaseOrder } = await import("../src/lib/services/purchase-service");
	const { advanceOrderDelivery, confirmSimulatedOrderPayment } = await import("../src/lib/services/delivery-service");
	const { refundOrderCoins } = await import("../src/lib/coin-ledger");
	const prisma = new PrismaClient({ datasources: { db: { url: testDatabaseUrl! } } });
	const suffix = randomUUID();
	const user = await prisma.user.create({
		data: { name: "Coin Integration", email: `coin-${suffix}@example.test`, passwordHash: "unused" },
	});
	const category = await prisma.category.create({
		data: { name: `Coin ${suffix}`, slug: `coin-${suffix}` },
	});
	const book = await prisma.book.create({
		data: {
			title: "Coin Integration Fixture",
			slug: `coin-${suffix}`,
			author: "Test",
			description: "Disposable BookNest Xu integration fixture",
			pricePerDay: 1000,
			salePrice: 100_000,
			saleStock: 5,
			categoryId: category.id,
		},
	});
	const orderIds: string[] = [];

	try {
		await prisma.coinWallet.create({ data: { userId: user.id, balance: 3_000 } });
		const first = await createPurchaseOrder({
			userId: user.id,
			items: [{ bookId: book.id, quantity: 1 }],
			paymentMethod: "SIMULATED",
			shippingMethod: "STANDARD",
			coinsToUse: 1_000,
			address: {
				recipientName: "Coin Buyer",
				recipientPhone: "0900000000",
				addressDetail: "12 Test Street",
				addressWard: "Test Ward",
				addressProvince: "Test Province",
			},
			idempotencyKey: `coin-order-${suffix}-1`,
		});
		orderIds.push(first.order.id);
		assert.equal(first.order.coinsSpent, 1_000);
		assert.equal(first.order.coinDiscount, 10_000);
		assert.equal(first.order.total, 120_000);
		assert.equal((await prisma.coinWallet.findUniqueOrThrow({ where: { userId: user.id } })).balance, 2_000);

		await confirmSimulatedOrderPayment({ orderId: first.order.id, userId: user.id });
		await advanceOrderDelivery({
			orderId: first.order.id,
			action: "SHIP",
			actorId: user.id,
			shipment: { carrier: "Test Carrier", trackingNumber: `T-${suffix}` },
		});
		await advanceOrderDelivery({ orderId: first.order.id, action: "DELIVER", actorId: user.id });
		assert.equal((await prisma.coinWallet.findUniqueOrThrow({ where: { userId: user.id } })).balance, 2_090);
		assert.equal(await prisma.coinTransaction.count({ where: { orderId: first.order.id, type: "EARN" } }), 1);
		await assert.rejects(advanceOrderDelivery({ orderId: first.order.id, action: "DELIVER", actorId: user.id }));
		assert.equal((await prisma.coinWallet.findUniqueOrThrow({ where: { userId: user.id } })).balance, 2_090);

		const second = await createPurchaseOrder({
			userId: user.id,
			items: [{ bookId: book.id, quantity: 1 }],
			paymentMethod: "SIMULATED",
			shippingMethod: "STANDARD",
			coinsToUse: 200,
			address: {
				recipientName: "Coin Buyer",
				recipientPhone: "0900000000",
				addressDetail: "12 Test Street",
				addressWard: "Test Ward",
				addressProvince: "Test Province",
			},
			idempotencyKey: `coin-order-${suffix}-2`,
		});
		orderIds.push(second.order.id);
		await prisma.$transaction((tx) => refundOrderCoins(tx, second.order.id));
		await prisma.$transaction((tx) => refundOrderCoins(tx, second.order.id));
		assert.equal((await prisma.coinWallet.findUniqueOrThrow({ where: { userId: user.id } })).balance, 2_090);
		assert.equal(await prisma.coinTransaction.count({ where: { orderId: second.order.id, type: "REFUND" } }), 1);
	} finally {
		await prisma.coinTransaction.deleteMany({ where: { userId: user.id } });
		await prisma.coinWallet.deleteMany({ where: { userId: user.id } });
		if (orderIds.length) await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
		await prisma.auditLog.deleteMany({ where: { actorId: user.id } });
		await prisma.inventoryMovement.deleteMany({ where: { bookId: book.id } });
		await prisma.book.delete({ where: { id: book.id } });
		await prisma.user.delete({ where: { id: user.id } });
		await prisma.category.delete({ where: { id: category.id } });
		await prisma.$disconnect();
	}
});
