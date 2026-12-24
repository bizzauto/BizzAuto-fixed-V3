-- Bring Your Own Key (BYOK): per-business AI provider credentials
-- Provider keys are stored encrypted (AES-256-CBC via server ENCRYPTION_KEY)

-- CreateTable
CREATE TABLE "aiProviderConfig" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "apiKeyEnc" TEXT NOT NULL,
    "keyHint" TEXT,
    "baseUrl" TEXT,
    "defaultModel" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "lastValidatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aiProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "aiProviderConfig_businessId_provider_key" ON "aiProviderConfig"("businessId", "provider");

-- CreateIndex
CREATE INDEX "aiProviderConfig_businessId_idx" ON "aiProviderConfig"("businessId");

-- AddForeignKey
ALTER TABLE "aiProviderConfig" ADD CONSTRAINT "aiProviderConfig_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
