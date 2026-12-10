CREATE TYPE "DeliveryStatus" AS ENUM (
  'NOT_TRACKED',
  'AWAITING_QUOTE',
  'AWAITING_PAYMENT',
  'PREPARING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'EXPIRED'
);

ALTER TABLE "Order"
ADD COLUMN "deliveryStatus" "DeliveryStatus" NOT NULL DEFAULT 'NOT_TRACKED',
ADD COLUMN "subtotal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "shippingFee" INTEGER,
ADD COLUMN "recipientName" TEXT,
ADD COLUMN "recipientPhone" TEXT,
ADD COLUMN "addressDetail" TEXT,
ADD COLUMN "addressWard" TEXT,
ADD COLUMN "addressProvince" TEXT;

UPDATE "Order" SET "subtotal" = "total";

ALTER TABLE "Order"
ADD CONSTRAINT "Order_subtotal_nonnegative_check" CHECK ("subtotal" >= 0),
ADD CONSTRAINT "Order_shippingFee_nonnegative_check" CHECK ("shippingFee" IS NULL OR "shippingFee" >= 0);
