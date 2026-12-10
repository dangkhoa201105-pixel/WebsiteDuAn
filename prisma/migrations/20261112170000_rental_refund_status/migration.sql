CREATE TYPE "RefundStatus" AS ENUM (
  'NONE',
  'PENDING',
  'CONFIRMED',
  'SIMULATED',
  'FAILED'
);

ALTER TABLE "Rental"
ADD COLUMN "refundStatus" "RefundStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN "refundRecordedAt" TIMESTAMP(3);

UPDATE "Rental"
SET
  "refundStatus" = 'SIMULATED',
  "refundRecordedAt" = COALESCE("refundedAt", "returnedAt", "updatedAt")
WHERE "refundedAmount" > 0;

UPDATE "Rental"
SET
  "refundRecordedAt" = COALESCE("refundRecordedAt", "refundedAt"),
  "refundedAt" = NULL
WHERE "refundedAt" IS NOT NULL;
