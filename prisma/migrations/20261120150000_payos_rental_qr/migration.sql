CREATE TYPE "LoanRequestPaymentStatus" AS ENUM ('PENDING', 'PAID', 'EXPIRED');

ALTER TABLE "Order"
ADD COLUMN "paymentQrCode" TEXT;

ALTER TABLE "LoanRequest"
ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'SIMULATED',
ADD COLUMN "paymentStatus" "LoanRequestPaymentStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "paymentOrderCode" INTEGER,
ADD COLUMN "paymentLinkId" TEXT,
ADD COLUMN "checkoutUrl" TEXT,
ADD COLUMN "paymentQrCode" TEXT,
ADD COLUMN "paymentExpiresAt" TIMESTAMP(3),
ADD COLUMN "paymentReference" TEXT;

CREATE UNIQUE INDEX "LoanRequest_paymentOrderCode_key" ON "LoanRequest"("paymentOrderCode");
CREATE UNIQUE INDEX "LoanRequest_paymentLinkId_key" ON "LoanRequest"("paymentLinkId");

UPDATE "LoanRequest" AS request
SET "paymentStatus" = 'PAID'
WHERE EXISTS (
    SELECT 1
    FROM "Rental" AS rental
    WHERE rental."loanRequestId" = request.id
)
AND NOT EXISTS (
    SELECT 1
    FROM "Rental" AS rental
    WHERE rental."loanRequestId" = request.id
      AND (rental."amountPaid" < rental.total OR rental."paidAt" IS NULL)
);
