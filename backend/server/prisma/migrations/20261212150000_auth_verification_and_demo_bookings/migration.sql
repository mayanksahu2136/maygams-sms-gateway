-- AlterTable: customers (index normalized/raw phone lookup)
CREATE INDEX IF NOT EXISTS "customers_phone_idx" ON "customers"("phone");

-- AlterTable: demo_bookings (add referenceCode, customRequirement for Others, adminNotes)
ALTER TABLE "demo_bookings"
  ADD COLUMN IF NOT EXISTS "referenceCode" TEXT,
  ADD COLUMN IF NOT EXISTS "customRequirement" TEXT,
  ADD COLUMN IF NOT EXISTS "adminNotes" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "demo_bookings_referenceCode_key" ON "demo_bookings"("referenceCode");
CREATE INDEX IF NOT EXISTS "demo_bookings_customerId_idx" ON "demo_bookings"("customerId");
CREATE INDEX IF NOT EXISTS "demo_bookings_status_idx" ON "demo_bookings"("status");

-- AlterTable: magic_link_tokens (persist email, type, attempts, maxAttempts, metadata in PostgreSQL)
ALTER TABLE "magic_link_tokens"
  ALTER COLUMN "customerId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "email" TEXT,
  ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'MAGIC_LINK',
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "metadata" JSONB;

CREATE INDEX IF NOT EXISTS "magic_link_tokens_email_type_idx" ON "magic_link_tokens"("email", "type");
CREATE INDEX IF NOT EXISTS "magic_link_tokens_customerId_type_idx" ON "magic_link_tokens"("customerId", "type");
