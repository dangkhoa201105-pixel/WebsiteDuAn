ALTER TYPE "PaymentMethod" ADD VALUE 'SEPAY';
ALTER TYPE "PaymentMethod" ADD VALUE 'SEPAY_TEST';

CREATE TYPE "SePayTransactionStatus" AS ENUM (
    'APPLIED',
    'UNMATCHED',
    'AMOUNT_MISMATCH',
    'WRONG_ACCOUNT',
    'LATE_PAYMENT',
    'OUTGOING'
);

ALTER TABLE "Order"
ADD COLUMN "sepayPaymentCode" TEXT;

ALTER TABLE "LoanRequest"
ADD COLUMN "sepayPaymentCode" TEXT;

CREATE UNIQUE INDEX "Order_sepayPaymentCode_key" ON "Order"("sepayPaymentCode");
CREATE UNIQUE INDEX "LoanRequest_sepayPaymentCode_key" ON "LoanRequest"("sepayPaymentCode");

CREATE TABLE "SePayTransaction" (
    "id" BIGINT NOT NULL,
    "mode" TEXT NOT NULL,
    "gateway" TEXT NOT NULL,
    "transactionDate" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "transferType" TEXT NOT NULL,
    "transferAmount" BIGINT NOT NULL,
    "content" TEXT NOT NULL,
    "paymentCode" TEXT,
    "referenceCode" TEXT,
    "status" "SePayTransactionStatus" NOT NULL,
    "orderId" TEXT,
    "loanRequestId" TEXT,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SePayTransaction_pkey" PRIMARY KEY ("mode", "id")
);

CREATE INDEX "SePayTransaction_paymentCode_receivedAt_idx" ON "SePayTransaction"("paymentCode", "receivedAt");
CREATE INDEX "SePayTransaction_status_receivedAt_idx" ON "SePayTransaction"("status", "receivedAt");
CREATE INDEX "SePayTransaction_orderId_idx" ON "SePayTransaction"("orderId");
CREATE INDEX "SePayTransaction_loanRequestId_idx" ON "SePayTransaction"("loanRequestId");
