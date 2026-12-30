-- Role-based sidebar menu access config per business
-- JSON shape: { "USER": ["/dashboard", "/whatsapp", ...] }

-- AlterTable
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "menuAccess" JSONB;
