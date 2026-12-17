import { randomBytes, randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { chooseLuckySpinPrize, getVietnamSpinDate, LUCKY_SPIN_TOTAL_WEIGHT } from "@/lib/lucky-spin";

function makeSpinVoucherCode(discountPercent: number) {
	return `SPIN${discountPercent}-${randomBytes(12).toString("hex").toUpperCase()}`;
}

export async function getLuckySpinStatus(userId: string) {
	const spinDate = getVietnamSpinDate();
	const now = new Date();
	const [wallet, play, freePlay, turns, vouchers] = await Promise.all([
		prisma.coinWallet.findUnique({ where: { userId }, select: { balance: true } }),
		prisma.luckySpinPlay.findFirst({
			where: { userId, spinDate },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			select: { spinDate: true, rewardType: true, rewardAmount: true, voucherCode: true, createdAt: true },
		}),
		prisma.luckySpinPlay.findUnique({ where: { userId_freeSpinDate: { userId, freeSpinDate: spinDate } }, select: { id: true } }),
		prisma.spinTurnWallet.findUnique({ where: { userId } }),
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
	const freeTurns = freePlay ? 0 : 1;
	const bonusTurns = turns?.balance ?? 0;
	return { balance: wallet?.balance ?? 0, playedToday: Boolean(play), freeTurns, bonusTurns, availableTurns: freeTurns + bonusTurns, result: play, vouchers };
}

export async function playLuckySpin(userId: string, requestId: string) {
  const spinDate = getVietnamSpinDate();
  return prisma.$transaction(async (tx) => {
    // Lock a single row per user; concurrent requests are serialized by PostgreSQL.
    await tx.spinTurnWallet.createMany({ data: { userId }, skipDuplicates: true });
    await tx.$queryRaw`SELECT "userId" FROM "SpinTurnWallet" WHERE "userId" = ${userId} FOR UPDATE`;
    const previous = await tx.luckySpinPlay.findUnique({
      where: { userId_requestId: { userId, requestId } },
    });
    if (previous) return { result: previous, alreadySpun: true };
    const free = !await tx.luckySpinPlay.findUnique({
      where: { userId_freeSpinDate: { userId, freeSpinDate: spinDate } },
      select: { id: true },
    });
    if (!free) {
      const spent = await tx.spinTurnWallet.updateMany({
        where: { userId, balance: { gt: 0 } }, data: { balance: { decrement: 1 } },
      });
      if (spent.count !== 1) return { result: null, alreadySpun: false };
    }

			const prize = chooseLuckySpinPrize(randomInt(LUCKY_SPIN_TOTAL_WEIGHT));
			const voucherCode = prize.type === "COINS" ? null : makeSpinVoucherCode(prize.amount);
			const play = await tx.luckySpinPlay.create({
				data: {
					userId,
					spinDate,
					freeSpinDate: free ? spinDate : null,
					requestId,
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
}
