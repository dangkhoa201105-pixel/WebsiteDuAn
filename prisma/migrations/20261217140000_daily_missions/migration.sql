BEGIN;
-- Preserve every existing play as the free play for that Vietnam date.
ALTER TABLE "LuckySpinPlay" ADD COLUMN "freeSpinDate" TEXT, ADD COLUMN "requestId" TEXT;
UPDATE "LuckySpinPlay" SET "freeSpinDate" = "spinDate";
CREATE UNIQUE INDEX "LuckySpinPlay_userId_freeSpinDate_key" ON "LuckySpinPlay"("userId","freeSpinDate");
CREATE UNIQUE INDEX "LuckySpinPlay_userId_requestId_key" ON "LuckySpinPlay"("userId","requestId");
CREATE INDEX "LuckySpinPlay_userId_spinDate_idx" ON "LuckySpinPlay"("userId","spinDate");
DROP INDEX "LuckySpinPlay_userId_spinDate_key";

CREATE TABLE "SpinTurnWallet" (
  "userId" TEXT NOT NULL PRIMARY KEY,
  "balance" INTEGER NOT NULL DEFAULT 0 CHECK ("balance" >= 0),
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "DailyMissionProgress" (
  "userId" TEXT NOT NULL,
  "missionDate" TEXT NOT NULL,
  "activeSeconds" INTEGER NOT NULL DEFAULT 0 CHECK ("activeSeconds" BETWEEN 0 AND 300),
  "lastHeartbeatAt" TIMESTAMP(3),
  "cartCompleted" BOOLEAN NOT NULL DEFAULT false,
  "shareCompleted" BOOLEAN NOT NULL DEFAULT false,
  "claimed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  PRIMARY KEY ("userId","missionDate"),
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

COMMIT;
