-- Demo kredi: inputFingerprint başına idempotent tüketim ledger'ı
-- Bu dosya hazırlandı; Railway/production'a otomatik uygulanmaz. Onay bekler.

CREATE TABLE IF NOT EXISTS "TrialCreditConsumption" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "calculationType" TEXT NOT NULL,
    "calculationId" TEXT NOT NULL,
    "inputFingerprint" TEXT NOT NULL,
    "consumedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrialCreditConsumption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "TrialCreditConsumption_idempotency_key"
ON "TrialCreditConsumption"("userId", "calculationType", "calculationId", "inputFingerprint");

CREATE INDEX IF NOT EXISTS "TrialCreditConsumption_userId_consumedAt_idx"
ON "TrialCreditConsumption"("userId", "consumedAt" DESC);

CREATE INDEX IF NOT EXISTS "TrialCreditConsumption_calculationId_idx"
ON "TrialCreditConsumption"("calculationId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'TrialCreditConsumption_userId_fkey'
  ) THEN
    ALTER TABLE "TrialCreditConsumption"
      ADD CONSTRAINT "TrialCreditConsumption_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
