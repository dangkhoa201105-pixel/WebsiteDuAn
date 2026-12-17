import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BROWSE_SECONDS, heartbeatCredit, missionComplete, MISSIONS, type MissionId, vietnamDayWindow } from "@/lib/daily-missions";

type DB = Prisma.TransactionClient;
const empty = { activeSeconds: 0, cartCompleted: false, shareCompleted: false, claimed: [] as string[] };
const key = (userId: string, missionDate: string) => ({ userId_missionDate: { userId, missionDate } });

async function ensureDay(tx: DB, userId: string, missionDate: string) {
  await tx.dailyMissionProgress.createMany({ data: { userId, missionDate }, skipDuplicates: true });
  return tx.dailyMissionProgress.findUniqueOrThrow({ where: key(userId, missionDate) });
}

// Real paid orders only. SePay uses the existing authenticated webhook and APPLIED transaction;
// sandbox/simulated orders and unpaid COD do not qualify.
async function paidToday(tx: DB, userId: string, start: Date, end: Date) {
  const orders = await tx.order.findMany({
    where: { userId, paymentStatus: "PAID", status: "CONFIRMED", total: { gt: 0 },
      paidAt: { gte: start, lt: end }, items: { some: {} },
      paymentMethod: { in: ["SEPAY", "PAYOS", "CASH"] } },
    select: { id: true, paymentMethod: true, total: true, deliveryStatus: true },
  });
  if (orders.some(o => o.paymentMethod === "PAYOS" || (o.paymentMethod === "CASH" && o.deliveryStatus === "DELIVERED"))) return true;
  const sepay = orders.filter(o => o.paymentMethod === "SEPAY");
  if (!sepay.length) return false;
  return Boolean(await tx.sePayTransaction.findFirst({ where: {
    mode: "live", status: "APPLIED",
    OR: sepay.map(o => ({ orderId: o.id, transferAmount: BigInt(o.total) })),
  }, select: { id: true } }));
}

export async function getMissionStatus(userId: string, now = new Date()) {
  const { day, start, end } = vietnamDayWindow(now);
  const [progress, paid, wallet] = await Promise.all([
    prisma.dailyMissionProgress.findUnique({ where: key(userId, day) }),
    paidToday(prisma, userId, start, end),
    prisma.spinTurnWallet.findUnique({ where: { userId } }),
  ]);
  const row = progress ?? empty;
  return { day, resetsAt: end.toISOString(), bonusTurns: wallet?.balance ?? 0,
    activeSeconds: row.activeSeconds,
    claimedTurns: MISSIONS.filter(m => row.claimed.includes(m.id)).reduce((sum, m) => sum + m.reward, 0),
    missions: MISSIONS.map(m => ({ ...m, completed: missionComplete(m.id, row, paid), claimed: row.claimed.includes(m.id) })),
  };
}

export async function recordCartMission(tx: DB, userId: string, now = new Date()) {
  const { day } = vietnamDayWindow(now);
  await tx.dailyMissionProgress.upsert({ where: key(userId, day),
    create: { userId, missionDate: day, cartCompleted: true }, update: { cartCompleted: true } });
}

export async function recordShareMission(userId: string, now = new Date()) {
  const { day } = vietnamDayWindow(now);
  await prisma.dailyMissionProgress.upsert({ where: key(userId, day),
    create: { userId, missionDate: day, shareCompleted: true }, update: { shareCompleted: true } });
}

export async function recordHeartbeat(userId: string, start: boolean, now = new Date()) {
  const { day } = vietnamDayWindow(now);
  await prisma.$transaction(async tx => {
    const row = await ensureDay(tx, userId, day);
    if (row.activeSeconds >= BROWSE_SECONDS || (row.lastHeartbeatAt && now.getTime() - row.lastHeartbeatAt.getTime() < 1000)) return;
    const credit = heartbeatCredit(row.lastHeartbeatAt, now, row.activeSeconds, start);
    // CAS prevents simultaneous tabs/devices from counting the same interval.
    await tx.dailyMissionProgress.updateMany({
      where: { userId, missionDate: day, lastHeartbeatAt: row.lastHeartbeatAt, activeSeconds: row.activeSeconds },
      data: { lastHeartbeatAt: now, activeSeconds: { increment: credit } },
    });
  });
}

export async function claimMission(userId: string, id: MissionId, now = new Date()) {
  const { day, start, end } = vietnamDayWindow(now);
  const mission = MISSIONS.find(m => m.id === id);
  if (!mission) throw new Error("INVALID_MISSION");
  return prisma.$transaction(async tx => {
    const row = await ensureDay(tx, userId, day);
    if (row.claimed.includes(id)) return "already-claimed" as const;
    const paid = id === "PAYMENT" && await paidToday(tx, userId, start, end);
    if (!missionComplete(id, row, paid)) return "incomplete" as const;
    const claimed = await tx.dailyMissionProgress.updateMany({
      where: { userId, missionDate: day, NOT: { claimed: { has: id } } },
      data: { claimed: { push: id } },
    });
    if (claimed.count !== 1) return "already-claimed" as const;
    await tx.spinTurnWallet.createMany({ data: { userId }, skipDuplicates: true });
    await tx.spinTurnWallet.update({ where: { userId }, data: { balance: { increment: mission.reward } } });
    return "claimed" as const;
  });
}
