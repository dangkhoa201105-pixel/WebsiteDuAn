import type { Prisma } from "@prisma/client";
import { calculateEarnedCoins } from "@/lib/booknest-coins";

type TransactionClient = Prisma.TransactionClient;

export async function spendCoinsForOrder(
	tx: TransactionClient,
	input: { userId: string; orderId: string; coins: number },
) {
	if (input.coins === 0) return;
	await tx.coinWallet.upsert({
		where: { userId: input.userId },
		create: { userId: input.userId },
		update: {},
	});
	const changed = await tx.coinWallet.updateMany({
		where: { userId: input.userId, balance: { gte: input.coins } },
		data: { balance: { decrement: input.coins } },
	});
	if (changed.count !== 1) throw new Error("COINS_BALANCE_CHANGED");
	const wallet = await tx.coinWallet.findUniqueOrThrow({ where: { userId: input.userId } });
	await tx.coinTransaction.create({
		data: {
			userId: input.userId,
			orderId: input.orderId,
			type: "SPEND",
			amount: -input.coins,
			balanceAfter: wallet.balance,
			sourceType: "ORDER",
			sourceId: input.orderId,
			idempotencyKey: `order-coins-spend:${input.orderId}`,
			description: "Dùng xu giảm giá đơn mua sách",
		},
	});
}

export async function refundOrderCoins(tx: TransactionClient, orderId: string) {
	const spending = await tx.coinTransaction.findUnique({
		where: { idempotencyKey: `order-coins-spend:${orderId}` },
	});
	if (!spending) return false;
	if (await tx.coinTransaction.findUnique({
		where: { idempotencyKey: `order-coins-refund:${orderId}` },
		select: { id: true },
	})) return false;
	await tx.coinWallet.upsert({
		where: { userId: spending.userId },
		create: { userId: spending.userId, balance: spending.amount * -1 },
		update: { balance: { increment: spending.amount * -1 } },
	});
	const wallet = await tx.coinWallet.findUniqueOrThrow({ where: { userId: spending.userId } });
	await tx.coinTransaction.create({
		data: {
			userId: spending.userId,
			orderId,
			type: "REFUND",
			amount: spending.amount * -1,
			balanceAfter: wallet.balance,
			sourceType: "ORDER",
			sourceId: orderId,
			idempotencyKey: `order-coins-refund:${orderId}`,
			description: "Hoàn xu khi đơn mua bị hủy hoặc hết hạn trước thanh toán",
		},
	});
	return true;
}

export async function awardDeliveredOrderCoins(
	tx: TransactionClient,
	input: {
		userId: string;
		orderId: string;
		productSubtotal: number;
		voucherDiscount: number;
		coinDiscount: number;
	},
) {
	const earned = calculateEarnedCoins(input);
	if (earned === 0) return 0;
	const idempotencyKey = `order-coins-earn:${input.orderId}`;
	if (await tx.coinTransaction.findUnique({ where: { idempotencyKey }, select: { id: true } })) return 0;
	const wallet = await tx.coinWallet.upsert({
		where: { userId: input.userId },
		create: { userId: input.userId, balance: earned },
		update: { balance: { increment: earned } },
	});
	await tx.coinTransaction.create({
		data: {
			userId: input.userId,
			orderId: input.orderId,
			type: "EARN",
			amount: earned,
			balanceAfter: wallet.balance,
			sourceType: "ORDER",
			sourceId: input.orderId,
			idempotencyKey,
			description: "Tích xu từ đơn mua đã thanh toán và giao thành công",
		},
	});
	return earned;
}
