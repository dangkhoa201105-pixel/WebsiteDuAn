CREATE TABLE "AiDailyUsage" (
    "key" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "AiDailyUsage_pkey" PRIMARY KEY ("key","day")
);
CREATE INDEX "AiDailyUsage_day_idx" ON "AiDailyUsage"("day");
