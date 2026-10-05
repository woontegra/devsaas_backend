-- AKTUERYA_SAAS provision idempotency. Bu dosya hazırlandı; Railway/production'a uygulanmaz.

CREATE TABLE "LicenseProvision" (
    "id" TEXT NOT NULL,
    "externalOrderId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LicenseProvision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LicenseProvision_externalOrderId_key" ON "LicenseProvision"("externalOrderId");

CREATE INDEX "LicenseProvision_userId_idx" ON "LicenseProvision"("userId");

ALTER TABLE "LicenseProvision" ADD CONSTRAINT "LicenseProvision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
