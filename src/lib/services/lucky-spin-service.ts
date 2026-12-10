import { randomBytes, randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chooseLuckySpinPrize, getVietnamSpinDate, LUCKY_SPIN_TOTAL_WEIGHT } from "@/lib/lucky-spin";

function makeSpinVoucherCode(discountPercent: number) {
	return `SPIN${discountPercent}-${randomBytes(12).toString("hex").toUpperCase()}`;
}

export async function getLuckySpinStatus(userId: string) {
	const spinDate = getVietnamSpinDate();
	const now = new Date();
	const [wallet, play, vouchers] = await Promise.all([
		prisma.coinWallet.findUnique({ where: { userId }, select: { balance: true } }),
		prisma.luckySpinPlay.findUnique({
			where: { userId_spinDate: { userId, spinDate } },
			select: { spinDate: true, rewardType: true, rewardAmount: true, voucherCode: true, createdAt: true },
		}),
		prisma.voucher.findMany({
			where: {
				issuedToUserId: userId,
				code: { startsWith: "SPIN" },
				isActive: true,
				startsAt: { lte: now },
				expiresAt: { gt: now },
				usageLimit: 1,
				usedCount: 0,
			},
			select: { code: true, value: true, minSubtotal: true, maxDiscount: true, expiresAt: true },
			orderBy: { expiresAt: "asc" },
		}),
	]);
	return { balance: wallet?.balance ?? 0, playedToday: Boolean(play), result: play, vouchers };
}

export async function playLuckySpin(userId: string) {
	const spinDate = getVietnamSpinDate();
	try {
		const result = await prisma.$transaction(async (tx) => {
			const previous = await tx.luckySpinPlay.findUnique({
				where: { userId_spinDate: { userId, spinDate } },
			});
			if (previous) return { result: previous, alreadySpun: true };

			const prize = chooseLuckySpinPrize(randomInt(LUCKY_SPIN_TOTAL_WEIGHT));
			const voucherCode = prize.type === "COINS" ? null : makeSpinVoucherCode(prize.amount);
			const play = await tx.luckySpinPlay.create({
				data: {
					userId,
					spinDate,
					rewardType: prize.type,
					rewardAmount: prize.amount,
					voucherCode,
				},
			});

			if (prize.type === "COINS") {
				const wallet = await tx.coinWallet.upsert({
					where: { userId },
					create: { userId, balance: prize.amount },
					update: { balance: { increment: prize.amount } },
				});
				await tx.coinTransaction.create({
					data: {
						userId,
						type: "SPIN",
						amount: prize.amount,
						balanceAfter: wallet.balance,
						sourceType: "LUCKY_SPIN",
						sourceId: play.id,
						idempotencyKey: `lucky-spin:${play.id}`,
						description: `Thưởng Lucky Spin: ${prize.label}`,
					},
				});
			} else {
				const now = new Date();
				await tx.voucher.create({
					data: {
						code: voucherCode!,
						issuedToUserId: userId,
						description: `Voucher Lucky Spin giảm ${prize.amount}%`,
						type: "PERCENT",
						value: prize.amount,
						minSubtotal: 100_000,
						maxDiscount: 50_000,
						usageLimit: 1,
						startsAt: now,
						expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
					},
				});
			}
			return { result: play, alreadySpun: false };
		});
		return result;
	} catch (error) {
		if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
			const result = await prisma.luckySpinPlay.findUnique({
				where: { userId_spinDate: { userId, spinDate } },
			});
			if (result) return { result, alreadySpun: true };
		}
		throw error;
	}
}
