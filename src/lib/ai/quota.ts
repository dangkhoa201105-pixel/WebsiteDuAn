import { prisma } from "@/lib/prisma";

export function positiveLimit(value: string | undefined, fallback: number, ceiling: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= ceiling ? n : fallback;
}
class QuotaExceeded extends Error {}

// Both counters reserve a slot atomically across Vercel instances.
export async function reserveQuota(userId: string) {
  const day = new Date().toISOString().slice(0, 10);
  const scopes = [
    { key: "global", limit: positiveLimit(process.env.BOOKNEST_AI_GLOBAL_DAILY, 100, 10000) },
    { key: `user:${userId}`, limit: positiveLimit(process.env.BOOKNEST_AI_USER_DAILY, 10, 1000) },
  ];
  try {
    await prisma.$transaction(async tx => {
      for (const scope of scopes) {
        const result = await tx.$queryRaw<{ count: number }[]>`
          INSERT INTO "AiDailyUsage" ("key","day","count") VALUES (${scope.key},${day},1)
          ON CONFLICT ("key","day") DO UPDATE SET "count" = "AiDailyUsage"."count" + 1
          WHERE "AiDailyUsage"."count" < ${scope.limit}
          RETURNING "count"
        `;
        if (!result.length) throw new QuotaExceeded();
      }
    });
    return true;
  } catch (error) {
    if (error instanceof QuotaExceeded) return false;
    throw error;
  }
}
