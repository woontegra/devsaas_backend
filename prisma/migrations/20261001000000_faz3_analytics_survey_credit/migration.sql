-- Faz 3: creditBalance, geo indexes, AppSetting, PricingSurveyResponse
-- Bu dosya hazırlandı; Railway/production'a otomatik uygulanmaz.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "creditBalance" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "UserSession_geoCountry_idx" ON "UserSession"("geoCountry");
CREATE INDEX IF NOT EXISTS "UserSession_geoCity_idx" ON "UserSession"("geoCity");
CREATE INDEX IF NOT EXISTS "UserSession_clientType_idx" ON "UserSession"("clientType");

CREATE TABLE IF NOT EXISTS "AppSetting" (
    "key" TEXT NOT NULL,
    "valueJson" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "PricingSurveyResponse" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "monthlyPriceSuggested" INTEGER NOT NULL,
    "yearlyPriceSuggested" INTEGER NOT NULL,
    "purchaseIntent" TEXT NOT NULL,
    "comment" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingSurveyResponse_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PricingSurveyResponse_userId_key" ON "PricingSurveyResponse"("userId");
CREATE INDEX IF NOT EXISTS "PricingSurveyResponse_submittedAt_idx" ON "PricingSurveyResponse"("submittedAt");
CREATE INDEX IF NOT EXISTS "PricingSurveyResponse_purchaseIntent_idx" ON "PricingSurveyResponse"("purchaseIntent");

DO $$ BEGIN
  ALTER TABLE "PricingSurveyResponse"
    ADD CONSTRAINT "PricingSurveyResponse_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Varsayılan fiyat anketi flag'i (kapalı — admin açar)
INSERT INTO "AppSetting" ("key", "valueJson", "updatedAt")
VALUES (
  'pricingSurvey',
  '{"enabled":false,"audience":"TRIAL"}'::jsonb,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;
