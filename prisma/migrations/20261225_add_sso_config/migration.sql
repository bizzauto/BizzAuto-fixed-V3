-- Ensure SSOConfig exists for databases provisioned without the original init table.
CREATE TABLE IF NOT EXISTS "SSOConfig" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientSecret" TEXT NOT NULL,
    "domain" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SSOConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SSOConfig_businessId_provider_key" ON "SSOConfig"("businessId", "provider");
CREATE INDEX IF NOT EXISTS "SSOConfig_businessId_idx" ON "SSOConfig"("businessId");
