-- Add production tracking columns and indexes to sms_gateway_devices
ALTER TABLE "sms_gateway_devices"
  ADD COLUMN IF NOT EXISTS "pairingCodeId" TEXT;

-- Add metadata columns to sms_gateway_pairing_codes
ALTER TABLE "sms_gateway_pairing_codes"
  ADD COLUMN IF NOT EXISTS "label" TEXT,
  ADD COLUMN IF NOT EXISTS "createdByAdminId" TEXT,
  ADD COLUMN IF NOT EXISTS "usedByDeviceId" TEXT;

-- Create sms_gateway_api_keys table for producer API key authentication
CREATE TABLE IF NOT EXISTS "sms_gateway_api_keys" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "keyPrefix" TEXT NOT NULL,
  "keyHash" TEXT NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY['sms:write', 'sms:read']::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "rateLimitPerMin" INTEGER NOT NULL DEFAULT 60,
  "expiresAt" TIMESTAMP(3),
  "lastUsedAt" TIMESTAMP(3),
  "createdByAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "sms_gateway_api_keys_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "sms_gateway_api_keys_keyHash_key" ON "sms_gateway_api_keys"("keyHash");
CREATE INDEX IF NOT EXISTS "sms_gateway_api_keys_status_expiresAt_idx" ON "sms_gateway_api_keys"("status", "expiresAt");

-- Add idempotency, retry, targeting, callback, and lifecycle timestamp columns to sms_gateway_jobs
ALTER TABLE "sms_gateway_jobs"
  ADD COLUMN IF NOT EXISTS "apiKeyId" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotencyScope" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "payloadHash" TEXT,
  ADD COLUMN IF NOT EXISTS "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "nextRetryAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "targetDeviceId" TEXT,
  ADD COLUMN IF NOT EXISTS "callbackUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "callbackStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "callbackAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "callbackLastError" TEXT,
  ADD COLUMN IF NOT EXISTS "callbackDeliveredAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "claimedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "sendingAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "submittedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sms_gateway_jobs_apiKeyId_fkey'
  ) THEN
    ALTER TABLE "sms_gateway_jobs"
      ADD CONSTRAINT "sms_gateway_jobs_apiKeyId_fkey"
      FOREIGN KEY ("apiKeyId") REFERENCES "sms_gateway_api_keys"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "sms_gateway_jobs_idempotencyScope_idempotencyKey_key"
  ON "sms_gateway_jobs"("idempotencyScope", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "sms_gateway_jobs_status_leaseExpiresAt_idx"
  ON "sms_gateway_jobs"("status", "leaseExpiresAt");
CREATE INDEX IF NOT EXISTS "sms_gateway_jobs_status_nextRetryAt_expiresAt_createdAt_idx"
  ON "sms_gateway_jobs"("status", "nextRetryAt", "expiresAt", "createdAt");
CREATE INDEX IF NOT EXISTS "sms_gateway_jobs_apiKeyId_createdAt_idx"
  ON "sms_gateway_jobs"("apiKeyId", "createdAt");
CREATE INDEX IF NOT EXISTS "sms_gateway_jobs_createdAt_idx"
  ON "sms_gateway_jobs"("createdAt");

-- Create sms_gateway_job_events table for auditable state transition logs
CREATE TABLE IF NOT EXISTS "sms_gateway_job_events" (
  "id" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "deviceId" TEXT,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "reason" TEXT,
  "actorType" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sms_gateway_job_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sms_gateway_job_events_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "sms_gateway_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sms_gateway_job_events_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "sms_gateway_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sms_gateway_job_events_jobId_createdAt_idx" ON "sms_gateway_job_events"("jobId", "createdAt");
CREATE INDEX IF NOT EXISTS "sms_gateway_job_events_createdAt_idx" ON "sms_gateway_job_events"("createdAt");
