-- AddColumn whatsappConnectionMode to Business
ALTER TABLE "Business" ADD COLUMN "whatsappConnectionMode" VARCHAR(255) DEFAULT 'meta';

-- Add index for faster queries
CREATE INDEX "Business_whatsappConnectionMode_idx" ON "Business"("whatsappConnectionMode");

-- Add comments for clarity
COMMENT ON COLUMN "Business"."whatsappConnectionMode" IS 'WhatsApp integration mode: meta (official), evolution (Evolution API), or unofficial (third-party gateway)';
