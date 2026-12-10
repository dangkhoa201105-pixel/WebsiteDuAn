CREATE TYPE "ShippingMethod" AS ENUM ('STANDARD', 'EXPRESS');
CREATE TYPE "VoucherDiscountType" AS ENUM ('FIXED', 'PERCENT');

CREATE TABLE "UserAddress" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "recipientName" TEXT NOT NULL,
  "recipientPhone" TEXT NOT NULL,
  "addressDetail" TEXT NOT NULL,
  "addressWard" TEXT NOT NULL,
  "addressDistrict" TEXT,
  "addressProvince" TEXT NOT NULL,
  "deliveryNote" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UserAddress_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UserAddress_label_length_check" CHECK (length(trim("label")) > 0),
  CONSTRAINT "UserAddress_recipientName_length_check" CHECK (length(trim("recipientName")) >= 2),
  CONSTRAINT "UserAddress_recipientPhone_length_check" CHECK (length(trim("recipientPhone")) >= 9),
  CONSTRAINT "UserAddress_addressDetail_length_check" CHECK (length(trim("addressDetail")) >= 5)
);

CREATE TABLE "PurchaseCart" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PurchaseCart_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseCartItem" (
  "id" TEXT NOT NULL,
  "cartId" TEXT NOT NULL,
  "bookId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PurchaseCartItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PurchaseCartItem_quantity_check" CHECK ("quantity" BETWEEN 1 AND 10)
);

CREATE TABLE "RentalCart" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "rentalMode" "RentalMode" NOT NULL DEFAULT 'OFFLINE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RentalCart_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RentalCartItem" (
  "id" TEXT NOT NULL,
  "cartId" TEXT NOT NULL,
  "bookId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RentalCartItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Voucher" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "type" "VoucherDiscountType" NOT NULL,
  "value" INTEGER NOT NULL,
  "minSubtotal" INTEGER NOT NULL DEFAULT 0,
  "maxDiscount" INTEGER,
  "usageLimit" INTEGER,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Voucher_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Voucher_value_check" CHECK (
    ("type" = 'FIXED' AND "value" > 0) OR
    ("type" = 'PERCENT' AND "value" BETWEEN 1 AND 100)
  ),
  CONSTRAINT "Voucher_minSubtotal_check" CHECK ("minSubtotal" >= 0),
  CONSTRAINT "Voucher_maxDiscount_check" CHECK ("maxDiscount" IS NULL OR "maxDiscount" > 0),
  CONSTRAINT "Voucher_usageLimit_check" CHECK ("usageLimit" IS NULL OR "usageLimit" > 0),
  CONSTRAINT "Voucher_usedCount_check" CHECK ("usedCount" >= 0)
);

CREATE TABLE "VoucherRedemption" (
  "id" TEXT NOT NULL,
  "voucherId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "discountAmount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VoucherRedemption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VoucherRedemption_discountAmount_check" CHECK ("discountAmount" >= 0)
);

CREATE TABLE "Shipment" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "carrier" TEXT,
  "serviceName" TEXT,
  "trackingNumber" TEXT,
  "trackingUrl" TEXT,
  "shippedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderStatusHistory" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "actorId" TEXT,
  "orderStatus" "OrderStatus" NOT NULL,
  "deliveryStatus" "DeliveryStatus" NOT NULL,
  "paymentStatus" "PaymentStatus" NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Order"
  ADD COLUMN "addressDistrict" TEXT,
  ADD COLUMN "deliveryNote" TEXT,
  ADD COLUMN "shippingMethod" "ShippingMethod",
  ADD COLUMN "discountAmount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "voucherCode" TEXT,
  ADD COLUMN "addressId" TEXT,
  ADD COLUMN "voucherId" TEXT,
  ADD CONSTRAINT "Order_discountAmount_check" CHECK ("discountAmount" >= 0);

CREATE UNIQUE INDEX "PurchaseCart_userId_key" ON "PurchaseCart"("userId");
CREATE UNIQUE INDEX "PurchaseCartItem_cartId_bookId_key" ON "PurchaseCartItem"("cartId", "bookId");
CREATE INDEX "PurchaseCartItem_cartId_updatedAt_idx" ON "PurchaseCartItem"("cartId", "updatedAt");
CREATE UNIQUE INDEX "RentalCart_userId_key" ON "RentalCart"("userId");
CREATE UNIQUE INDEX "RentalCartItem_cartId_bookId_key" ON "RentalCartItem"("cartId", "bookId");
CREATE INDEX "RentalCartItem_cartId_updatedAt_idx" ON "RentalCartItem"("cartId", "updatedAt");
CREATE INDEX "UserAddress_userId_isDefault_createdAt_idx" ON "UserAddress"("userId", "isDefault", "createdAt");
CREATE UNIQUE INDEX "Voucher_code_key" ON "Voucher"("code");
CREATE INDEX "Voucher_isActive_startsAt_expiresAt_idx" ON "Voucher"("isActive", "startsAt", "expiresAt");
CREATE UNIQUE INDEX "VoucherRedemption_orderId_key" ON "VoucherRedemption"("orderId");
CREATE UNIQUE INDEX "VoucherRedemption_voucherId_userId_key" ON "VoucherRedemption"("voucherId", "userId");
CREATE INDEX "VoucherRedemption_voucherId_createdAt_idx" ON "VoucherRedemption"("voucherId", "createdAt");
CREATE UNIQUE INDEX "Shipment_orderId_key" ON "Shipment"("orderId");
CREATE INDEX "OrderStatusHistory_orderId_createdAt_idx" ON "OrderStatusHistory"("orderId", "createdAt");
CREATE INDEX "OrderStatusHistory_actorId_createdAt_idx" ON "OrderStatusHistory"("actorId", "createdAt");
CREATE INDEX "Order_addressId_idx" ON "Order"("addressId");
CREATE INDEX "Order_voucherId_idx" ON "Order"("voucherId");

INSERT INTO "OrderStatusHistory" (
  "id", "orderId", "orderStatus", "deliveryStatus", "paymentStatus", "note", "createdAt"
)
SELECT
  'legacy-' || "id", "id", "status", "deliveryStatus", "paymentStatus",
  'Trạng thái hiện tại được ghi nhận khi bật lịch sử đơn hàng.', "createdAt"
FROM "Order";

ALTER TABLE "UserAddress"
  ADD CONSTRAINT "UserAddress_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseCart"
  ADD CONSTRAINT "PurchaseCart_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseCartItem"
  ADD CONSTRAINT "PurchaseCartItem_cartId_fkey"
  FOREIGN KEY ("cartId") REFERENCES "PurchaseCart"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PurchaseCartItem_bookId_fkey"
  FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RentalCart"
  ADD CONSTRAINT "RentalCart_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RentalCartItem"
  ADD CONSTRAINT "RentalCartItem_cartId_fkey"
  FOREIGN KEY ("cartId") REFERENCES "RentalCart"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "RentalCartItem_bookId_fkey"
  FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VoucherRedemption"
  ADD CONSTRAINT "VoucherRedemption_voucherId_fkey"
  FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "VoucherRedemption_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "VoucherRedemption_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Shipment"
  ADD CONSTRAINT "Shipment_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderStatusHistory"
  ADD CONSTRAINT "OrderStatusHistory_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OrderStatusHistory_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_addressId_fkey"
  FOREIGN KEY ("addressId") REFERENCES "UserAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Order_voucherId_fkey"
  FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;
