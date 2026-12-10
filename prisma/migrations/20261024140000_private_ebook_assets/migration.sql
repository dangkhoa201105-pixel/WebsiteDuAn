CREATE TABLE "EbookAsset" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL DEFAULT 'image',
    "format" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EbookAsset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EbookAsset_publicId_key" ON "EbookAsset"("publicId");
CREATE INDEX "EbookAsset_bookId_position_idx" ON "EbookAsset"("bookId", "position");

ALTER TABLE "EbookAsset"
ADD CONSTRAINT "EbookAsset_bookId_fkey"
FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
