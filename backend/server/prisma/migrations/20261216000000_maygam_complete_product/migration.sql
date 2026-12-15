-- Additive Maygam Complete Product Migration
-- Preserves all historical tables and SMS Gateway data safely without destructive drops.

CREATE TABLE "api_clients" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "contactEmail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "dailyQuota" INTEGER NOT NULL DEFAULT 1000,
    "monthlyQuota" INTEGER NOT NULL DEFAULT 30000,
    "rateLimitPerMin" INTEGER NOT NULL DEFAULT 60,
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "api_clients_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "sms_gateway_devices"
    ADD COLUMN "manufacturer" TEXT,
    ADD COLUMN "model" TEXT,
    ADD COLUMN "androidVersion" TEXT,
    ADD COLUMN "selectedSimSlot" INTEGER,
    ADD COLUMN "simInfoJson" JSONB,
    ADD COLUMN "lastError" TEXT,
    ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3),
    ADD COLUMN "lastSyncAt" TIMESTAMP(3),
    ADD COLUMN "credentialRotatedAt" TIMESTAMP(3);

ALTER TABLE "sms_gateway_pairing_codes"
    ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'ADMIN_GENERATED',
    ADD COLUMN "status" TEXT NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "userCode" TEXT,
    ADD COLUMN "sessionSecretHash" TEXT,
    ADD COLUMN "requestedDeviceName" TEXT,
    ADD COLUMN "manufacturer" TEXT,
    ADD COLUMN "model" TEXT,
    ADD COLUMN "androidVersion" TEXT,
    ADD COLUMN "appVersion" TEXT,
    ADD COLUMN "approvedAt" TIMESTAMP(3),
    ADD COLUMN "approvedByAdminId" TEXT;

ALTER TABLE "sms_gateway_api_keys"
    ADD COLUMN "clientId" TEXT,
    ADD COLUMN "dailyQuota" INTEGER,
    ADD COLUMN "monthlyQuota" INTEGER;

ALTER TABLE "sms_gateway_jobs"
    ADD COLUMN "senderLabel" TEXT,
    ADD COLUMN "segmentCount" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "simSlotUsed" INTEGER,
    ADD COLUMN "clientId" TEXT,
    ADD COLUMN "sentToModemAt" TIMESTAMP(3);

CREATE TABLE "webhooks" (
    "id" TEXT NOT NULL,
    "clientId" TEXT,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secretEnc" TEXT,
    "secretHint" TEXT,
    "events" TEXT[] DEFAULT ARRAY['sms.sent_to_modem', 'sms.delivered', 'sms.failed', 'sms.unknown', 'sms.expired']::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "webhooks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "webhook_deliveries" (
    "id" TEXT NOT NULL,
    "webhookId" TEXT,
    "jobId" TEXT,
    "event" TEXT NOT NULL,
    "targetUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "httpStatus" INTEGER,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "usage_records" (
    "id" TEXT NOT NULL,
    "clientId" TEXT,
    "apiKeyId" TEXT,
    "dateKey" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "apiRequests" INTEGER NOT NULL DEFAULT 0,
    "smsQueued" INTEGER NOT NULL DEFAULT 0,
    "smsSent" INTEGER NOT NULL DEFAULT 0,
    "smsDelivered" INTEGER NOT NULL DEFAULT 0,
    "smsFailed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "api_clients_status_createdAt_idx" ON "api_clients"("status", "createdAt");
CREATE UNIQUE INDEX "sms_gateway_pairing_codes_sessionSecretHash_key" ON "sms_gateway_pairing_codes"("sessionSecretHash");
CREATE INDEX "sms_gateway_pairing_codes_status_expiresAt_idx" ON "sms_gateway_pairing_codes"("status", "expiresAt");
CREATE INDEX "sms_gateway_api_keys_clientId_status_idx" ON "sms_gateway_api_keys"("clientId", "status");
CREATE INDEX "sms_gateway_jobs_clientId_createdAt_idx" ON "sms_gateway_jobs"("clientId", "createdAt");
CREATE INDEX "webhooks_clientId_isActive_idx" ON "webhooks"("clientId", "isActive");
CREATE INDEX "webhook_deliveries_webhookId_createdAt_idx" ON "webhook_deliveries"("webhookId", "createdAt");
CREATE INDEX "webhook_deliveries_jobId_createdAt_idx" ON "webhook_deliveries"("jobId", "createdAt");
CREATE INDEX "webhook_deliveries_status_createdAt_idx" ON "webhook_deliveries"("status", "createdAt");
CREATE UNIQUE INDEX "usage_records_apiKeyId_dateKey_key" ON "usage_records"("apiKeyId", "dateKey");
CREATE INDEX "usage_records_clientId_dateKey_idx" ON "usage_records"("clientId", "dateKey");
CREATE INDEX "usage_records_monthKey_idx" ON "usage_records"("monthKey");

ALTER TABLE "sms_gateway_api_keys" ADD CONSTRAINT "sms_gateway_api_keys_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "api_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sms_gateway_jobs" ADD CONSTRAINT "sms_gateway_jobs_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "api_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "webhooks" ADD CONSTRAINT "webhooks_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "api_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_webhookId_fkey"
    FOREIGN KEY ("webhookId") REFERENCES "webhooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "sms_gateway_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "api_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_apiKeyId_fkey"
    FOREIGN KEY ("apiKeyId") REFERENCES "sms_gateway_api_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
