ALTER TYPE "CoinTransactionType" ADD VALUE 'SPIN';

ALTER TABLE "Voucher"
  ADD COLUMN "issuedToUserId" TEXT;

CREATE INDEX "Voucher_issuedToUserId_idx" ON "Voucher"("issuedToUserId");

ALTER TABLE "Voucher"
  ADD CONSTRAINT "Voucher_issuedToUserId_fkey"
  FOREIGN KEY ("issuedToUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "LuckySpinPlay" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "spinDate" TEXT NOT NULL,
  "rewardType" TEXT NOT NULL,
  "rewardAmount" INTEGER NOT NULL DEFAULT 0,
  "voucherCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LuckySpinPlay_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LuckySpinPlay_rewardAmount_check" CHECK ("rewardAmount" >= 0)
);

CREATE UNIQUE INDEX "LuckySpinPlay_userId_spinDate_key" ON "LuckySpinPlay"("userId", "spinDate");
CREATE INDEX "LuckySpinPlay_userId_createdAt_idx" ON "LuckySpinPlay"("userId", "createdAt");

ALTER TABLE "LuckySpinPlay"
  ADD CONSTRAINT "LuckySpinPlay_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
