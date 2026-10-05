-- Demo = 7 gün + 10 kredi altyapısı
-- Bu dosya hazırlandı; Railway/production'a otomatik uygulanmaz.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "trialCreditsGranted" INTEGER;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "phoneNormalized" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "User_phoneNormalized_key" ON "User"("phoneNormalized");

ALTER TABLE "SavedCalculation" ADD COLUMN IF NOT EXISTS "trialCreditConsumedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "DemoIdentity" (
    "id" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "phoneNormalized" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DemoIdentity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DemoIdentity_emailNormalized_key" ON "DemoIdentity"("emailNormalized");
CREATE UNIQUE INDEX IF NOT EXISTS "DemoIdentity_phoneNormalized_key" ON "DemoIdentity"("phoneNormalized");
CREATE UNIQUE INDEX IF NOT EXISTS "DemoIdentity_userId_key" ON "DemoIdentity"("userId");
