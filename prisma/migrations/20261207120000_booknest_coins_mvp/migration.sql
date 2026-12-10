CREATE TYPE "CoinTransactionType" AS ENUM ('EARN', 'SPEND', 'REFUND', 'ADJUST');

ALTER TABLE "Order"
  ADD COLUMN "coinsSpent" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "coinDiscount" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Order_coinsSpent_check" CHECK ("coinsSpent" >= 0),
  ADD CONSTRAINT "Order_coinDiscount_check" CHECK ("coinDiscount" >= 0);

CREATE TABLE "CoinWallet" (
  "userId" TEXT NOT NULL,
  "balance" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CoinWallet_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "CoinWallet_balance_check" CHECK ("balance" >= 0)
);

CREATE TABLE "CoinTransaction" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT,
  "type" "CoinTransactionType" NOT NULL,
  "amount" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CoinTransaction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CoinTransaction_amount_check" CHECK ("amount" <> 0),
  CONSTRAINT "CoinTransaction_balanceAfter_check" CHECK ("balanceAfter" >= 0)
);

CREATE UNIQUE INDEX "CoinTransaction_idempotencyKey_key" ON "CoinTransaction"("idempotencyKey");
CREATE UNIQUE INDEX "CoinTransaction_userId_sourceType_sourceId_type_key"
  ON "CoinTransaction"("userId", "sourceType", "sourceId", "type");
CREATE INDEX "CoinTransaction_userId_createdAt_idx" ON "CoinTransaction"("userId", "createdAt");
CREATE INDEX "CoinTransaction_orderId_idx" ON "CoinTransaction"("orderId");
ALTER TABLE "CoinWallet"
  ADD CONSTRAINT "CoinWallet_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CoinTransaction"
  ADD CONSTRAINT "CoinTransaction_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CoinTransaction_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
