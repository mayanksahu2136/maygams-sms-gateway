CREATE TABLE "sms_gateway_devices" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "appVersion" TEXT,
  "simAvailable" BOOLEAN NOT NULL DEFAULT false,
  "lastSeenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "sms_gateway_devices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sms_gateway_devices_tokenHash_key" ON "sms_gateway_devices"("tokenHash");
CREATE INDEX "sms_gateway_devices_status_lastSeenAt_idx" ON "sms_gateway_devices"("status", "lastSeenAt");

CREATE TABLE "sms_gateway_pairing_codes" (
  "id" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sms_gateway_pairing_codes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sms_gateway_pairing_codes_codeHash_key" ON "sms_gateway_pairing_codes"("codeHash");
CREATE INDEX "sms_gateway_pairing_codes_expiresAt_usedAt_idx" ON "sms_gateway_pairing_codes"("expiresAt", "usedAt");

CREATE TABLE "sms_gateway_jobs" (
  "id" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT 'OTP',
  "toNumber" TEXT NOT NULL,
  "bodyEncrypted" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reason" TEXT,
  "deviceId" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "sms_gateway_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sms_gateway_jobs_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "sms_gateway_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "sms_gateway_jobs_status_expiresAt_createdAt_idx" ON "sms_gateway_jobs"("status", "expiresAt", "createdAt");
CREATE INDEX "sms_gateway_jobs_deviceId_status_idx" ON "sms_gateway_jobs"("deviceId", "status");
