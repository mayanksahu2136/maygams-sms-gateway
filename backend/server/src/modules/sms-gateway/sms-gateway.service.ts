import { Prisma } from '@prisma/client';
import { prisma } from '../../services/db.service.js';
import { env } from '../../config/env.js';
import {
  SmsGatewayError,
  decryptSmsBody,
  encryptSmsBody,
  generateApiKey,
  generateDeviceToken,
  generateGatewayId,
  generatePairingCode,
  hashSecret,
  maskPhoneNumber,
  sanitizeErrorForLog,
  sha256Hex,
  signWebhookPayload
} from './sms-gateway.crypto.js';
import {
  E164_REGEX,
  JOB_ID_REGEX,
  MAX_SMS_SEGMENTS,
  analyzeSmsSegments,
  validateCallbackUrl
} from './sms-gateway.validation.js';

// Interactive transactions over cloud Postgres (e.g. Neon) need margin for WAN RTT and wake-up latency.
export const GATEWAY_TX_OPTIONS = {
  maxWait: 10_000,
  timeout: 15_000
} as const;

export const GATEWAY_BATCH_TX_OPTIONS = {
  maxWait: 10_000,
  timeout: 20_000
} as const;

export type SmsJobStatus =
  | 'PENDING'
  | 'CLAIMED'
  | 'SENDING'
  | 'SUBMITTED'
  | 'DELIVERED'
  | 'FAILED'
  | 'UNKNOWN'
  | 'EXPIRED'
  | 'CANCELLED';

export type PublicSmsStatus =
  | 'QUEUED'
  | 'CLAIMED'
  | 'SENDING'
  | 'SENT_TO_MODEM'
  | 'DELIVERED'
  | 'FAILED'
  | 'UNKNOWN'
  | 'EXPIRED'
  | 'CANCELLED';

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  CLAIMED: ['SENDING', 'EXPIRED', 'FAILED', 'UNKNOWN'],
  SENDING: ['SUBMITTED', 'FAILED', 'UNKNOWN'],
  SUBMITTED: ['DELIVERED']
};

const TERMINAL_CLEAR_BODY_STATUSES = new Set([
  'SUBMITTED',
  'DELIVERED',
  'FAILED',
  'UNKNOWN',
  'EXPIRED',
  'CANCELLED'
]);

const CALLBACK_STATUSES = new Set([
  'SUBMITTED',
  'DELIVERED',
  'FAILED',
  'UNKNOWN',
  'EXPIRED',
  'CANCELLED'
]);

export function toPublicSmsStatus(status: string): PublicSmsStatus {
  if (status === 'PENDING') return 'QUEUED';
  if (status === 'SUBMITTED') return 'SENT_TO_MODEM';
  return status as PublicSmsStatus;
}

export function normalizeStatusFilter(raw?: string): string[] | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  if (!upper || upper === 'ALL') return undefined;
  if (upper === 'QUEUED' || upper === 'PENDING') return ['PENDING'];
  if (upper === 'SENT' || upper === 'SENT_TO_MODEM' || upper === 'SUBMITTED') return ['SUBMITTED'];
  if (upper === 'QUEUE') return ['PENDING', 'CLAIMED', 'SENDING'];
  return [upper];
}

function toWebhookEventName(status: string): string {
  if (status === 'SUBMITTED') return 'sms.sent_to_modem';
  if (status === 'DELIVERED') return 'sms.delivered';
  if (status === 'FAILED') return 'sms.failed';
  if (status === 'UNKNOWN') return 'sms.unknown';
  if (status === 'EXPIRED') return 'sms.expired';
  if (status === 'CANCELLED') return 'sms.cancelled';
  return `sms.job.${status.toLowerCase()}`;
}

export interface AuthenticatedDevice {
  id: string;
  name: string;
  status: string;
  simAvailable: boolean;
  appVersion: string | null;
}

export interface AuthenticatedApiKey {
  id: string;
  clientId: string | null;
  name: string;
  keyPrefix: string;
  scopes: string[];
  rateLimitPerMin: number;
  dailyQuota: number | null;
  monthlyQuota: number | null;
  client: {
    id: string;
    name: string;
    status: string;
    dailyQuota: number;
    monthlyQuota: number;
  } | null;
}

export interface CreateSmsJobInput {
  apiKeyId?: string | null;
  clientId?: string | null;
  to: string;
  body: string;
  purpose?: 'OTP' | 'TRANSACTIONAL' | 'ALERT' | 'TEST';
  sender?: string;
  ttlSeconds?: number;
  expiresAt?: Date | string;
  idempotencyKey?: string;
  maxAttempts?: number;
  targetDeviceId?: string;
  callbackUrl?: string;
  enforceQuotas?: {
    dailyQuota?: number | null;
    monthlyQuota?: number | null;
  };
}

export interface SweepSummary {
  expiredPending: number;
  expiredClaimed: number;
  maxAttemptsFailed: number;
  requeuedClaimed: number;
  timedOutSending: number;
  callbackJobIds: string[];
}

const pendingWebhookTasks = new Set<Promise<void>>();
let sweeperTimer: NodeJS.Timeout | null = null;

function dateKeysNow(d = new Date()): { dateKey: string; monthKey: string } {
  const iso = d.toISOString();
  return { dateKey: iso.slice(0, 10), monthKey: iso.slice(0, 7) };
}

export async function recordUsageCounters(params: {
  clientId?: string | null;
  apiKeyId?: string | null;
  apiRequests?: number;
  smsQueued?: number;
  smsSent?: number;
  smsDelivered?: number;
  smsFailed?: number;
}) {
  if (!params.apiKeyId) return;
  const { dateKey, monthKey } = dateKeysNow();
  try {
    await prisma.usageRecord.upsert({
      where: {
        apiKeyId_dateKey: {
          apiKeyId: params.apiKeyId,
          dateKey
        }
      },
      create: {
        clientId: params.clientId ?? null,
        apiKeyId: params.apiKeyId,
        dateKey,
        monthKey,
        apiRequests: params.apiRequests ?? 0,
        smsQueued: params.smsQueued ?? 0,
        smsSent: params.smsSent ?? 0,
        smsDelivered: params.smsDelivered ?? 0,
        smsFailed: params.smsFailed ?? 0
      },
      update: {
        ...(params.apiRequests ? { apiRequests: { increment: params.apiRequests } } : {}),
        ...(params.smsQueued ? { smsQueued: { increment: params.smsQueued } } : {}),
        ...(params.smsSent ? { smsSent: { increment: params.smsSent } } : {}),
        ...(params.smsDelivered ? { smsDelivered: { increment: params.smsDelivered } } : {}),
        ...(params.smsFailed ? { smsFailed: { increment: params.smsFailed } } : {})
      }
    });
  } catch {
    // Usage aggregation should not fail SMS state transitions
  }
}

function formatProducerJob(job: any, events?: any[]) {
  return {
    jobId: job.id,
    status: job.status,
    publicStatus: toPublicSmsStatus(job.status),
    purpose: job.purpose,
    toMasked: maskPhoneNumber(job.toNumber),
    segmentCount: job.segmentCount ?? 1,
    senderLabel: job.senderLabel ?? null,
    simSlotUsed: job.simSlotUsed ?? null,
    reason: job.reason ?? null,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    deviceId: job.deviceId ?? null,
    targetDeviceId: job.targetDeviceId ?? null,
    idempotencyKey: job.idempotencyKey ?? null,
    callbackStatus: job.callbackStatus ?? null,
    expiresAt: job.expiresAt instanceof Date ? job.expiresAt.toISOString() : job.expiresAt,
    claimedAt: job.claimedAt ? new Date(job.claimedAt).toISOString() : null,
    sendingAt: job.sendingAt ? new Date(job.sendingAt).toISOString() : null,
    sentToModemAt: job.sentToModemAt
      ? new Date(job.sentToModemAt).toISOString()
      : job.submittedAt
        ? new Date(job.submittedAt).toISOString()
        : null,
    submittedAt: job.submittedAt ? new Date(job.submittedAt).toISOString() : null,
    deliveredAt: job.deliveredAt ? new Date(job.deliveredAt).toISOString() : null,
    completedAt: job.completedAt ? new Date(job.completedAt).toISOString() : null,
    createdAt: job.createdAt instanceof Date ? job.createdAt.toISOString() : job.createdAt,
    updatedAt: job.updatedAt instanceof Date ? job.updatedAt.toISOString() : job.updatedAt,
    ...(events
      ? {
          events: events.map((ev) => ({
            fromStatus: ev.fromStatus,
            toStatus: ev.toStatus,
            publicStatus: toPublicSmsStatus(ev.toStatus),
            reason: ev.reason ?? null,
            actorType: ev.actorType,
            deviceId: ev.deviceId ?? null,
            createdAt: ev.createdAt instanceof Date ? ev.createdAt.toISOString() : ev.createdAt
          }))
        }
      : {})
  };
}

export async function recordAdminAudit(params: {
  adminId?: string;
  action: string;
  entity: string;
  entityId?: string;
  details?: Record<string, unknown>;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        adminId: params.adminId || null,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId || null,
        details: (params.details || {}) as Prisma.InputJsonValue
      }
    });
  } catch {
    // Non-blocking audit logging
  }
}

export async function createPairingCode(opts: {
  label?: string;
  ttlMinutes?: number;
  adminId?: string;
}) {
  const ttlMinutes = Math.min(60, Math.max(1, opts.ttlMinutes ?? 10));
  const { formatted, normalized } = generatePairingCode();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
  const record = await prisma.smsGatewayPairingCode.create({
    data: {
      id: generateGatewayId('code'),
      mode: 'ADMIN_GENERATED',
      status: 'APPROVED',
      userCode: formatted,
      codeHash: hashSecret(normalized),
      label: opts.label || null,
      createdByAdminId: opts.adminId || null,
      approvedByAdminId: opts.adminId || null,
      approvedAt: new Date(),
      expiresAt
    }
  });
  await recordAdminAudit({
    adminId: opts.adminId,
    action: 'SMS_GATEWAY_PAIRING_CODE_CREATED',
    entity: 'SmsGatewayPairingCode',
    entityId: record.id,
    details: { label: record.label, expiresAt: expiresAt.toISOString() }
  });
  return { id: record.id, code: formatted, expiresAt: expiresAt.toISOString() };
}

export async function createDirectConnectSession(input: {
  deviceName: string;
  manufacturer?: string;
  model?: string;
  androidVersion?: string;
  appVersion?: string;
}) {
  const { formatted, normalized } = generatePairingCode();
  const sessionSecret = generateDeviceToken();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  const record = await prisma.smsGatewayPairingCode.create({
    data: {
      id: generateGatewayId('code'),
      mode: 'DIRECT_CONNECT',
      status: 'PENDING_APPROVAL',
      userCode: formatted,
      codeHash: hashSecret(normalized),
      sessionSecretHash: hashSecret(sessionSecret),
      requestedDeviceName: input.deviceName,
      manufacturer: input.manufacturer ?? null,
      model: input.model ?? null,
      androidVersion: input.androidVersion ?? null,
      appVersion: input.appVersion ?? null,
      expiresAt
    }
  });

  return {
    sessionId: record.id,
    pairingCode: formatted,
    sessionSecret,
    expiresAt: expiresAt.toISOString(),
    pollIntervalSeconds: 3
  };
}

export async function approvePairingCode(pairingId: string, adminId?: string) {
  const existing = await prisma.smsGatewayPairingCode.findUnique({ where: { id: pairingId } });
  if (!existing) {
    throw new SmsGatewayError(404, 'PAIRING_NOT_FOUND', 'Pairing session was not found.');
  }
  const now = new Date();
  if (existing.expiresAt <= now) {
    throw new SmsGatewayError(410, 'PAIRING_EXPIRED', 'Pairing session has expired.');
  }
  if (existing.status === 'CONSUMED' || existing.usedAt) {
    throw new SmsGatewayError(409, 'PAIRING_ALREADY_USED', 'Pairing code has already been used.');
  }
  if (existing.status === 'REVOKED') {
    throw new SmsGatewayError(409, 'PAIRING_REVOKED', 'Pairing session was cancelled/revoked.');
  }
  const updated = await prisma.smsGatewayPairingCode.update({
    where: { id: pairingId },
    data: {
      status: 'APPROVED',
      approvedAt: now,
      approvedByAdminId: adminId || null
    }
  });
  await recordAdminAudit({
    adminId,
    action: 'SMS_GATEWAY_DIRECT_CONNECT_APPROVED',
    entity: 'SmsGatewayPairingCode',
    entityId: pairingId,
    details: { deviceName: updated.requestedDeviceName, userCode: updated.userCode }
  });
  return {
    ok: true,
    id: updated.id,
    status: updated.status,
    approvedAt: updated.approvedAt?.toISOString() ?? null
  };
}

export async function revokePairingCode(pairingId: string, adminId?: string) {
  const existing = await prisma.smsGatewayPairingCode.findUnique({ where: { id: pairingId } });
  if (!existing) {
    throw new SmsGatewayError(404, 'PAIRING_NOT_FOUND', 'Pairing session was not found.');
  }
  if (existing.status === 'CONSUMED' || existing.usedAt) {
    throw new SmsGatewayError(409, 'PAIRING_ALREADY_USED', 'Pairing session already completed.');
  }
  await prisma.smsGatewayPairingCode.update({
    where: { id: pairingId },
    data: { status: 'REVOKED' }
  });
  await recordAdminAudit({
    adminId,
    action: 'SMS_GATEWAY_PAIRING_REVOKED',
    entity: 'SmsGatewayPairingCode',
    entityId: pairingId
  });
  return { ok: true };
}

export async function completeDirectConnectSession(sessionId: string, sessionSecret: string) {
  const secretHash = hashSecret(sessionSecret.trim());
  const rawToken = generateDeviceToken();
  const deviceId = generateGatewayId('dev');

  const outcome = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const pairing = await tx.smsGatewayPairingCode.findUnique({ where: { id: sessionId } });
    if (!pairing || !pairing.sessionSecretHash || pairing.sessionSecretHash !== secretHash) {
      throw new SmsGatewayError(401, 'PAIRING_UNAUTHORIZED', 'Pairing session credentials are invalid.');
    }
    if (pairing.status === 'REVOKED') {
      throw new SmsGatewayError(403, 'PAIRING_REVOKED', 'Pairing session was cancelled or rejected.');
    }
    if (pairing.expiresAt <= now) {
      if (pairing.status !== 'CONSUMED') {
        await tx.smsGatewayPairingCode.update({
          where: { id: pairing.id },
          data: { status: 'EXPIRED' }
        });
      }
      throw new SmsGatewayError(410, 'PAIRING_EXPIRED', 'Pairing session has expired. Start again.');
    }
    if (pairing.status === 'CONSUMED' || pairing.usedAt) {
      throw new SmsGatewayError(409, 'PAIRING_CONSUMED', 'Pairing session was already completed.');
    }
    if (pairing.status !== 'APPROVED') {
      return {
        approved: false as const,
        status: pairing.status,
        expiresAt: pairing.expiresAt.toISOString()
      };
    }

    const claimed = await tx.smsGatewayPairingCode.updateMany({
      where: {
        id: pairing.id,
        status: 'APPROVED',
        usedAt: null,
        expiresAt: { gt: now }
      },
      data: {
        status: 'CONSUMED',
        usedAt: now,
        usedByDeviceId: deviceId
      }
    });
    if (claimed.count !== 1) {
      throw new SmsGatewayError(409, 'PAIRING_CONSUMED', 'Pairing session was already completed.');
    }

    const device = await tx.smsGatewayDevice.create({
      data: {
        id: deviceId,
        name: pairing.requestedDeviceName || pairing.model || 'Android Gateway',
        tokenHash: hashSecret(rawToken),
        appVersion: pairing.appVersion ?? null,
        manufacturer: pairing.manufacturer ?? null,
        model: pairing.model ?? null,
        androidVersion: pairing.androidVersion ?? null,
        pairingCodeId: pairing.id
      }
    });

    return {
      approved: true as const,
      status: 'APPROVED' as const,
      device
    };
  }, GATEWAY_TX_OPTIONS);

  if (!outcome.approved) {
    return outcome;
  }

  await recordAdminAudit({
    action: 'SMS_GATEWAY_DEVICE_DIRECT_CONNECTED',
    entity: 'SmsGatewayDevice',
    entityId: outcome.device.id,
    details: { name: outcome.device.name, model: outcome.device.model }
  });

  return {
    approved: true,
    status: 'APPROVED',
    deviceId: outcome.device.id,
    deviceToken: rawToken
  };
}

export async function cancelDirectConnectSession(sessionId: string, sessionSecret: string) {
  const secretHash = hashSecret(sessionSecret.trim());
  const pairing = await prisma.smsGatewayPairingCode.findUnique({ where: { id: sessionId } });
  if (!pairing || !pairing.sessionSecretHash || pairing.sessionSecretHash !== secretHash) {
    throw new SmsGatewayError(401, 'PAIRING_UNAUTHORIZED', 'Pairing session credentials are invalid.');
  }
  if (pairing.status === 'PENDING_APPROVAL' || pairing.status === 'APPROVED') {
    await prisma.smsGatewayPairingCode.update({
      where: { id: sessionId },
      data: { status: 'REVOKED' }
    });
  }
  return { ok: true };
}

export async function pairDevice(input: {
  pairingCode: string;
  deviceName: string;
  appVersion?: string;
  manufacturer?: string;
  model?: string;
  androidVersion?: string;
}) {
  const normalizedCode = input.pairingCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const codeHash = hashSecret(normalizedCode);
  const rawToken = generateDeviceToken();
  const deviceId = generateGatewayId('dev');

  const device = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const pairing = await tx.smsGatewayPairingCode.findUnique({ where: { codeHash } });
    if (
      !pairing ||
      pairing.usedAt ||
      pairing.expiresAt <= now ||
      pairing.status === 'REVOKED' ||
      pairing.status === 'CONSUMED'
    ) {
      throw new SmsGatewayError(
        401,
        'PAIRING_INVALID',
        'Pairing code is invalid, expired or already used.'
      );
    }

    const claimed = await tx.smsGatewayPairingCode.updateMany({
      where: {
        id: pairing.id,
        usedAt: null,
        expiresAt: { gt: now },
        status: { notIn: ['REVOKED', 'CONSUMED', 'EXPIRED'] }
      },
      data: {
        status: 'CONSUMED',
        usedAt: now,
        usedByDeviceId: deviceId,
        approvedAt: pairing.approvedAt ?? now
      }
    });
    if (claimed.count !== 1) {
      throw new SmsGatewayError(
        401,
        'PAIRING_INVALID',
        'Pairing code is invalid, expired or already used.'
      );
    }

    return tx.smsGatewayDevice.create({
      data: {
        id: deviceId,
        name: input.deviceName,
        tokenHash: hashSecret(rawToken),
        appVersion: input.appVersion ?? null,
        manufacturer: input.manufacturer ?? null,
        model: input.model ?? null,
        androidVersion: input.androidVersion ?? null,
        pairingCodeId: pairing.id
      }
    });
  }, GATEWAY_TX_OPTIONS);

  await recordAdminAudit({
    action: 'SMS_GATEWAY_DEVICE_PAIRED',
    entity: 'SmsGatewayDevice',
    entityId: device.id,
    details: { name: device.name, appVersion: device.appVersion }
  });

  return { deviceId: device.id, deviceToken: rawToken };
}

export async function authenticateDeviceToken(
  authHeader: string | undefined
): Promise<AuthenticatedDevice> {
  const token = authHeader?.match(/^Bearer\s+(\S+)$/i)?.[1]?.trim();
  if (!token || token.length < 32 || token.length > 256 || token.startsWith('sgw_')) {
    throw new SmsGatewayError(401, 'DEVICE_UNAUTHORIZED', 'Device authentication required.');
  }

  const device = await prisma.smsGatewayDevice.findUnique({
    where: { tokenHash: hashSecret(token) },
    select: { id: true, name: true, status: true, simAvailable: true, appVersion: true, revokedAt: true }
  });

  if (!device || device.status !== 'ACTIVE' || device.revokedAt !== null) {
    throw new SmsGatewayError(401, 'DEVICE_UNAUTHORIZED', 'Device is not active. Pair again.');
  }

  return device;
}

export async function recordDeviceHeartbeat(
  deviceId: string,
  input: {
    appVersion?: string;
    simAvailable: boolean;
    manufacturer?: string;
    model?: string;
    androidVersion?: string;
    selectedSimSlot?: number | null;
    simInfo?: Array<{
      subId: number;
      slotIndex?: number;
      label: string;
      carrier?: string | null;
      isDefaultSms?: boolean;
    }>;
    lastError?: string | null;
  }
) {
  const now = new Date();
  const device = await prisma.smsGatewayDevice.update({
    where: { id: deviceId },
    data: {
      ...(input.appVersion !== undefined ? { appVersion: input.appVersion } : {}),
      ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.androidVersion !== undefined ? { androidVersion: input.androidVersion } : {}),
      ...(input.selectedSimSlot !== undefined ? { selectedSimSlot: input.selectedSimSlot } : {}),
      ...(input.simInfo !== undefined
        ? { simInfoJson: input.simInfo as unknown as Prisma.InputJsonValue }
        : {}),
      ...(input.lastError !== undefined ? { lastError: input.lastError } : {}),
      simAvailable: input.simAvailable,
      lastSeenAt: now,
      lastHeartbeatAt: now
    }
  });

  let pendingCount = 0;
  if (device.simAvailable) {
    pendingCount = await prisma.smsJob.count({
      where: {
        status: 'PENDING',
        expiresAt: { gt: now },
        AND: [
          { OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] },
          { OR: [{ targetDeviceId: null }, { targetDeviceId: deviceId }] }
        ]
      }
    });
  }

  return {
    pendingCount,
    serverTime: now.toISOString()
  };
}

export async function sweepExpiredAndStaleJobsInTx(
  tx: Prisma.TransactionClient
): Promise<SweepSummary> {
  const nowIso = new Date().toISOString();
  const summary: SweepSummary = {
    expiredPending: 0,
    expiredClaimed: 0,
    maxAttemptsFailed: 0,
    requeuedClaimed: 0,
    timedOutSending: 0,
    callbackJobIds: []
  };
  const eventsToCreate: Prisma.SmsJobEventCreateManyInput[] = [];

  const expiredPendingRows = await tx.$queryRaw<
    Array<{ id: string; callbackUrl: string | null; clientId: string | null; apiKeyId: string | null }>
  >(
    Prisma.sql`
      WITH target AS (
        SELECT "id" FROM "sms_gateway_jobs"
        WHERE "status" = 'PENDING' AND "expiresAt" <= ${nowIso}::timestamp
        ORDER BY "createdAt" ASC
        LIMIT 200
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "sms_gateway_jobs" j
      SET "status" = 'EXPIRED',
          "reason" = 'JOB_EXPIRED',
          "bodyEncrypted" = '',
          "completedAt" = ${nowIso}::timestamp,
          "callbackStatus" = CASE WHEN j."callbackUrl" IS NOT NULL THEN 'PENDING' ELSE j."callbackStatus" END,
          "updatedAt" = ${nowIso}::timestamp
      FROM target
      WHERE j."id" = target."id"
      RETURNING j."id", j."callbackUrl", j."clientId", j."apiKeyId";
    `
  );
  summary.expiredPending = expiredPendingRows.length;
  for (const row of expiredPendingRows) {
    eventsToCreate.push({
      jobId: row.id,
      fromStatus: 'PENDING',
      toStatus: 'EXPIRED',
      reason: 'JOB_EXPIRED',
      actorType: 'SYSTEM'
    });
    summary.callbackJobIds.push(row.id);
  }

  const expiredClaimedRows = await tx.$queryRaw<
    Array<{ id: string; deviceId: string | null; callbackUrl: string | null }>
  >(
    Prisma.sql`
      WITH target AS (
        SELECT "id" FROM "sms_gateway_jobs"
        WHERE "status" = 'CLAIMED' AND "leaseExpiresAt" <= ${nowIso}::timestamp AND "expiresAt" <= ${nowIso}::timestamp
        ORDER BY "createdAt" ASC
        LIMIT 200
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "sms_gateway_jobs" j
      SET "status" = 'EXPIRED',
          "reason" = 'JOB_EXPIRED',
          "bodyEncrypted" = '',
          "leaseExpiresAt" = NULL,
          "completedAt" = ${nowIso}::timestamp,
          "callbackStatus" = CASE WHEN j."callbackUrl" IS NOT NULL THEN 'PENDING' ELSE j."callbackStatus" END,
          "updatedAt" = ${nowIso}::timestamp
      FROM target
      WHERE j."id" = target."id"
      RETURNING j."id", j."deviceId", j."callbackUrl";
    `
  );
  summary.expiredClaimed = expiredClaimedRows.length;
  for (const row of expiredClaimedRows) {
    eventsToCreate.push({
      jobId: row.id,
      deviceId: row.deviceId,
      fromStatus: 'CLAIMED',
      toStatus: 'EXPIRED',
      reason: 'JOB_EXPIRED',
      actorType: 'SYSTEM'
    });
    summary.callbackJobIds.push(row.id);
  }

  const maxAttemptsRows = await tx.$queryRaw<
    Array<{ id: string; deviceId: string | null; callbackUrl: string | null }>
  >(
    Prisma.sql`
      WITH target AS (
        SELECT "id" FROM "sms_gateway_jobs"
        WHERE "status" = 'CLAIMED'
          AND "leaseExpiresAt" <= ${nowIso}::timestamp
          AND "expiresAt" > ${nowIso}::timestamp
          AND "attempts" >= "maxAttempts"
        ORDER BY "createdAt" ASC
        LIMIT 200
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "sms_gateway_jobs" j
      SET "status" = 'FAILED',
          "reason" = 'MAX_ATTEMPTS_EXCEEDED',
          "bodyEncrypted" = '',
          "leaseExpiresAt" = NULL,
          "completedAt" = ${nowIso}::timestamp,
          "callbackStatus" = CASE WHEN j."callbackUrl" IS NOT NULL THEN 'PENDING' ELSE j."callbackStatus" END,
          "updatedAt" = ${nowIso}::timestamp
      FROM target
      WHERE j."id" = target."id"
      RETURNING j."id", j."deviceId", j."callbackUrl";
    `
  );
  summary.maxAttemptsFailed = maxAttemptsRows.length;
  for (const row of maxAttemptsRows) {
    eventsToCreate.push({
      jobId: row.id,
      deviceId: row.deviceId,
      fromStatus: 'CLAIMED',
      toStatus: 'FAILED',
      reason: 'MAX_ATTEMPTS_EXCEEDED',
      actorType: 'SYSTEM'
    });
    summary.callbackJobIds.push(row.id);
  }

  const requeuedRows = await tx.$queryRaw<Array<{ id: string; previousDeviceId: string | null }>>(
    Prisma.sql`
      WITH target AS (
        SELECT "id", "deviceId" FROM "sms_gateway_jobs"
        WHERE "status" = 'CLAIMED'
          AND "leaseExpiresAt" <= ${nowIso}::timestamp
          AND "expiresAt" > ${nowIso}::timestamp
          AND "attempts" < "maxAttempts"
        ORDER BY "createdAt" ASC
        LIMIT 200
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "sms_gateway_jobs" j
      SET "status" = 'PENDING',
          "deviceId" = NULL,
          "leaseExpiresAt" = NULL,
          "nextRetryAt" = ${nowIso}::timestamp,
          "updatedAt" = ${nowIso}::timestamp
      FROM target
      WHERE j."id" = target."id"
      RETURNING j."id", target."deviceId" AS "previousDeviceId";
    `
  );
  summary.requeuedClaimed = requeuedRows.length;
  for (const row of requeuedRows) {
    eventsToCreate.push({
      jobId: row.id,
      deviceId: row.previousDeviceId,
      fromStatus: 'CLAIMED',
      toStatus: 'PENDING',
      reason: 'LEASE_EXPIRED_REQUEUED',
      actorType: 'SYSTEM'
    });
  }

  const timedOutSendingRows = await tx.$queryRaw<
    Array<{ id: string; deviceId: string | null; callbackUrl: string | null }>
  >(
    Prisma.sql`
      WITH target AS (
        SELECT "id" FROM "sms_gateway_jobs"
        WHERE "status" = 'SENDING' AND "leaseExpiresAt" <= ${nowIso}::timestamp
        ORDER BY "createdAt" ASC
        LIMIT 200
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "sms_gateway_jobs" j
      SET "status" = 'UNKNOWN',
          "reason" = 'SEND_RESULT_TIMEOUT',
          "bodyEncrypted" = '',
          "leaseExpiresAt" = NULL,
          "completedAt" = ${nowIso}::timestamp,
          "callbackStatus" = CASE WHEN j."callbackUrl" IS NOT NULL THEN 'PENDING' ELSE j."callbackStatus" END,
          "updatedAt" = ${nowIso}::timestamp
      FROM target
      WHERE j."id" = target."id"
      RETURNING j."id", j."deviceId", j."callbackUrl";
    `
  );
  summary.timedOutSending = timedOutSendingRows.length;
  for (const row of timedOutSendingRows) {
    eventsToCreate.push({
      jobId: row.id,
      deviceId: row.deviceId,
      fromStatus: 'SENDING',
      toStatus: 'UNKNOWN',
      reason: 'SEND_RESULT_TIMEOUT',
      actorType: 'SYSTEM'
    });
    summary.callbackJobIds.push(row.id);
  }

  if (eventsToCreate.length > 0) {
    await tx.smsJobEvent.createMany({ data: eventsToCreate });
  }

  return summary;
}

export async function sweepSmsJobs(): Promise<SweepSummary> {
  const summary = await prisma.$transaction(
    (tx) => sweepExpiredAndStaleJobsInTx(tx),
    GATEWAY_BATCH_TX_OPTIONS
  );
  for (const jobId of summary.callbackJobIds) {
    scheduleWebhookCallback(jobId);
  }
  return summary;
}

export async function claimNextJob(device: AuthenticatedDevice) {
  const now = new Date();
  void prisma.smsGatewayDevice
    .update({ where: { id: device.id }, data: { lastSyncAt: now } })
    .catch(() => {});

  if (!device.simAvailable) {
    return { job: null };
  }

  const nowIso = now.toISOString();
  const leaseExpiresAtIso = new Date(
    now.getTime() + env.SMS_GATEWAY_LEASE_SECONDS * 1000
  ).toISOString();

  const { claimedRow, sweepSummary } = await prisma.$transaction(async (tx) => {
    const sweep = await sweepExpiredAndStaleJobsInTx(tx);
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        toNumber: string;
        bodyEncrypted: string;
        purpose: string;
        segmentCount: number;
        expiresAt: Date;
      }>
    >(
      Prisma.sql`
        UPDATE "sms_gateway_jobs"
        SET "status" = 'CLAIMED',
            "deviceId" = ${device.id},
            "leaseExpiresAt" = ${leaseExpiresAtIso}::timestamp,
            "claimedAt" = COALESCE("claimedAt", ${nowIso}::timestamp),
            "attempts" = "attempts" + 1,
            "nextRetryAt" = NULL,
            "updatedAt" = ${nowIso}::timestamp
        WHERE "id" = (
          SELECT "id" FROM "sms_gateway_jobs"
          WHERE "status" = 'PENDING'
            AND "expiresAt" > ${nowIso}::timestamp
            AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= ${nowIso}::timestamp)
            AND ("targetDeviceId" IS NULL OR "targetDeviceId" = ${device.id})
            AND "attempts" < "maxAttempts"
          ORDER BY "createdAt" ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        RETURNING "id", "toNumber", "bodyEncrypted", "purpose", "segmentCount", "expiresAt";
      `
    );

    if (rows.length > 0) {
      await tx.smsJobEvent.create({
        data: {
          jobId: rows[0].id,
          deviceId: device.id,
          fromStatus: 'PENDING',
          toStatus: 'CLAIMED',
          actorType: 'DEVICE'
        }
      });
    }

    return { claimedRow: rows[0] ?? null, sweepSummary: sweep };
  }, GATEWAY_BATCH_TX_OPTIONS);

  for (const jobId of sweepSummary.callbackJobIds) {
    scheduleWebhookCallback(jobId);
  }

  if (!claimedRow) {
    return { job: null };
  }

  let plainBody: string;
  try {
    plainBody = decryptSmsBody(claimedRow.bodyEncrypted);
  } catch {
    await prisma
      .$transaction(async (tx) => {
        const updated = await tx.smsJob.updateMany({
          where: { id: claimedRow.id, deviceId: device.id, status: 'CLAIMED' },
          data: {
            status: 'FAILED',
            reason: 'DECRYPTION_ERROR',
            bodyEncrypted: '',
            leaseExpiresAt: null,
            completedAt: new Date()
          }
        });
        if (updated.count === 1) {
          await tx.smsJobEvent.create({
            data: {
              jobId: claimedRow.id,
              deviceId: device.id,
              fromStatus: 'CLAIMED',
              toStatus: 'FAILED',
              reason: 'DECRYPTION_ERROR',
              actorType: 'SYSTEM'
            }
          });
        }
      }, GATEWAY_TX_OPTIONS)
      .catch(() => {});
    throw new SmsGatewayError(
      500,
      'JOB_CLAIM_FAILED',
      'Queued job payload could not be decrypted.'
    );
  }

  return {
    job: {
      jobId: claimedRow.id,
      to: claimedRow.toNumber,
      body: plainBody,
      purpose: claimedRow.purpose || 'OTP',
      segmentCount: claimedRow.segmentCount ?? 1,
      expiresAt: claimedRow.expiresAt.toISOString()
    }
  };
}

export async function reportJobResult(
  deviceId: string,
  jobId: string,
  input: { status: string; reason?: string | null; simSlotUsed?: number | null }
) {
  const normalizedStatus = input.status === 'SENT_TO_MODEM' ? 'SUBMITTED' : input.status;
  const leaseSeconds = env.SMS_GATEWAY_LEASE_SECONDS;

  const outcome = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw<
      Array<{
        id: string;
        status: string;
        deviceId: string | null;
        apiKeyId: string | null;
        clientId: string | null;
        expiresAt: Date;
        callbackUrl: string | null;
      }>
    >(
      Prisma.sql`
        SELECT "id", "status", "deviceId", "apiKeyId", "clientId", "expiresAt", "callbackUrl"
        FROM "sms_gateway_jobs"
        WHERE "id" = ${jobId}
        FOR UPDATE
      `
    );

    const job = lockedRows[0];
    if (!job) {
      throw new SmsGatewayError(404, 'JOB_NOT_FOUND', 'Job was not found.');
    }

    if (job.deviceId !== deviceId) {
      if (job.deviceId === null) {
        throw new SmsGatewayError(
          409,
          'STATE_CHANGED',
          'Job lease expired and is no longer assigned to this device.'
        );
      }
      throw new SmsGatewayError(403, 'DEVICE_MISMATCH', 'This job belongs to another device.');
    }

    const now = new Date();
    if (normalizedStatus === 'EXPIRED' && job.expiresAt > now) {
      throw new SmsGatewayError(409, 'JOB_NOT_EXPIRED', 'This job has not expired yet.');
    }

    if (job.status === normalizedStatus) {
      return { ok: true, triggerWebhooks: false, jobMeta: null };
    }

    if (!ALLOWED_TRANSITIONS[job.status]?.includes(normalizedStatus)) {
      throw new SmsGatewayError(
        409,
        'INVALID_TRANSITION',
        'This job status transition is not allowed.'
      );
    }

    const isTerminal = TERMINAL_CLEAR_BODY_STATUSES.has(normalizedStatus);
    const shouldTriggerCallback = CALLBACK_STATUSES.has(normalizedStatus);

    const updateData: Prisma.SmsJobUpdateInput = {
      status: normalizedStatus,
      reason: input.reason ?? null,
      leaseExpiresAt:
        normalizedStatus === 'SENDING' ? new Date(now.getTime() + leaseSeconds * 1000) : null,
      ...(input.simSlotUsed !== undefined ? { simSlotUsed: input.simSlotUsed } : {}),
      ...(isTerminal ? { bodyEncrypted: '', completedAt: now } : {}),
      ...(normalizedStatus === 'SENDING' ? { sendingAt: now } : {}),
      ...(normalizedStatus === 'SUBMITTED' ? { submittedAt: now, sentToModemAt: now } : {}),
      ...(normalizedStatus === 'DELIVERED' ? { deliveredAt: now } : {}),
      ...(job.callbackUrl && shouldTriggerCallback ? { callbackStatus: 'PENDING' } : {})
    };

    await tx.smsJob.update({
      where: { id: job.id },
      data: updateData
    });

    await tx.smsJobEvent.create({
      data: {
        jobId: job.id,
        deviceId,
        fromStatus: job.status,
        toStatus: normalizedStatus,
        reason: input.reason ?? null,
        actorType: 'DEVICE'
      }
    });

    return {
      ok: true,
      triggerWebhooks: shouldTriggerCallback,
      jobMeta: {
        apiKeyId: job.apiKeyId,
        clientId: job.clientId,
        toStatus: normalizedStatus
      }
    };
  }, GATEWAY_TX_OPTIONS);

  if (outcome.jobMeta) {
    const s = outcome.jobMeta.toStatus;
    void recordUsageCounters({
      apiKeyId: outcome.jobMeta.apiKeyId,
      clientId: outcome.jobMeta.clientId,
      ...(s === 'SUBMITTED' ? { smsSent: 1 } : {}),
      ...(s === 'DELIVERED' ? { smsDelivered: 1 } : {}),
      ...(s === 'FAILED' || s === 'UNKNOWN' || s === 'EXPIRED' ? { smsFailed: 1 } : {})
    });
  }

  if (outcome.triggerWebhooks) {
    scheduleWebhookCallback(jobId);
  }

  return { ok: true };
}

export async function revokeDevice(
  deviceId: string,
  opts: { actorType: 'DEVICE' | 'ADMIN'; adminId?: string }
) {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.smsGatewayDevice.findUnique({
      where: { id: deviceId },
      select: { id: true, status: true }
    });
    if (!existing) {
      throw new SmsGatewayError(404, 'DEVICE_NOT_FOUND', 'Device was not found.');
    }

    const now = new Date();
    // Lock all in-flight jobs for this device in deterministic order to avoid sequential scans and races.
    const activeJobs = await tx.$queryRaw<
      Array<{ id: string; status: string; expiresAt: Date }>
    >(
      Prisma.sql`
        SELECT "id", "status", "expiresAt"
        FROM "sms_gateway_jobs"
        WHERE "deviceId" = ${deviceId}
          AND "status" IN ('CLAIMED', 'SENDING')
        ORDER BY "id" ASC
        FOR UPDATE
      `
    );

    const expiredClaimedIds: string[] = [];
    const validClaimedIds: string[] = [];
    const sendingIds: string[] = [];
    const eventsToCreate: Prisma.SmsJobEventCreateManyInput[] = [];

    for (const job of activeJobs) {
      if (job.status === 'CLAIMED') {
        const expiresAt = job.expiresAt instanceof Date ? job.expiresAt : new Date(job.expiresAt);
        if (expiresAt <= now) {
          expiredClaimedIds.push(job.id);
          eventsToCreate.push({
            jobId: job.id,
            deviceId,
            fromStatus: 'CLAIMED',
            toStatus: 'EXPIRED',
            reason: 'JOB_EXPIRED',
            actorType: opts.actorType
          });
        } else {
          validClaimedIds.push(job.id);
          eventsToCreate.push({
            jobId: job.id,
            deviceId,
            fromStatus: 'CLAIMED',
            toStatus: 'PENDING',
            reason: 'DEVICE_REVOKED',
            actorType: opts.actorType
          });
        }
      } else if (job.status === 'SENDING') {
        sendingIds.push(job.id);
        eventsToCreate.push({
          jobId: job.id,
          deviceId,
          fromStatus: 'SENDING',
          toStatus: 'UNKNOWN',
          reason: 'DEVICE_REVOKED',
          actorType: opts.actorType
        });
      }
    }

    if (expiredClaimedIds.length > 0) {
      await tx.smsJob.updateMany({
        where: { id: { in: expiredClaimedIds } },
        data: {
          status: 'EXPIRED',
          reason: 'JOB_EXPIRED',
          bodyEncrypted: '',
          leaseExpiresAt: null,
          completedAt: now
        }
      });
    }

    if (validClaimedIds.length > 0) {
      await tx.smsJob.updateMany({
        where: { id: { in: validClaimedIds } },
        data: { status: 'PENDING', deviceId: null, leaseExpiresAt: null, nextRetryAt: now }
      });
    }

    if (sendingIds.length > 0) {
      await tx.smsJob.updateMany({
        where: { id: { in: sendingIds } },
        data: {
          status: 'UNKNOWN',
          bodyEncrypted: '',
          reason: 'DEVICE_REVOKED',
          leaseExpiresAt: null,
          completedAt: now
        }
      });
    }

    if (eventsToCreate.length > 0) {
      await tx.smsJobEvent.createMany({ data: eventsToCreate });
    }

    if (existing.status === 'ACTIVE') {
      await tx.smsGatewayDevice.update({
        where: { id: deviceId },
        data: { status: 'REVOKED', revokedAt: now }
      });
    }

    return {
      callbackJobIds: [...expiredClaimedIds, ...sendingIds]
    };
  }, GATEWAY_BATCH_TX_OPTIONS);

  for (const jobId of result.callbackJobIds) {
    scheduleWebhookCallback(jobId);
  }

  await recordAdminAudit({
    adminId: opts.adminId,
    action: 'SMS_GATEWAY_DEVICE_REVOKED',
    entity: 'SmsGatewayDevice',
    entityId: deviceId,
    details: { actorType: opts.actorType }
  });

  return { ok: true };
}

export async function rotateDeviceCredential(deviceId: string, adminId?: string) {
  const existing = await prisma.smsGatewayDevice.findUnique({ where: { id: deviceId } });
  if (!existing || existing.status !== 'ACTIVE' || existing.revokedAt) {
    throw new SmsGatewayError(404, 'DEVICE_NOT_FOUND', 'Active device was not found.');
  }
  const now = new Date();
  const newToken = generateDeviceToken();
  await prisma.smsGatewayDevice.update({
    where: { id: deviceId },
    data: {
      tokenHash: hashSecret(newToken),
      credentialRotatedAt: now
    }
  });
  await recordAdminAudit({
    adminId,
    action: 'SMS_GATEWAY_DEVICE_CREDENTIAL_ROTATED',
    entity: 'SmsGatewayDevice',
    entityId: deviceId
  });
  return {
    ok: true,
    deviceId,
    deviceToken: newToken,
    rotatedAt: now.toISOString()
  };
}

export async function createProducerApiKey(input: {
  name: string;
  clientId?: string;
  scopes?: string[];
  rateLimitPerMin?: number;
  dailyQuota?: number;
  monthlyQuota?: number;
  expiresInDays?: number;
  adminId?: string;
}) {
  if (input.clientId) {
    const client = await prisma.apiClient.findUnique({ where: { id: input.clientId } });
    if (!client) {
      throw new SmsGatewayError(404, 'CLIENT_NOT_FOUND', 'API client was not found.');
    }
  }

  const { rawKey, keyPrefix, keyHash } = generateApiKey();
  const expiresAt = input.expiresInDays
    ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
    : null;

  const created = await prisma.smsGatewayApiKey.create({
    data: {
      id: generateGatewayId('key'),
      clientId: input.clientId ?? null,
      name: input.name,
      keyPrefix,
      keyHash,
      scopes: input.scopes?.length
        ? input.scopes
        : ['sms:write', 'sms:read', 'devices:read', 'webhooks:write'],
      rateLimitPerMin: input.rateLimitPerMin ?? 60,
      dailyQuota: input.dailyQuota ?? null,
      monthlyQuota: input.monthlyQuota ?? null,
      expiresAt,
      createdByAdminId: input.adminId || null
    }
  });

  await recordAdminAudit({
    adminId: input.adminId,
    action: 'SMS_GATEWAY_API_KEY_CREATED',
    entity: 'SmsGatewayApiKey',
    entityId: created.id,
    details: { name: created.name, clientId: created.clientId, keyPrefix: created.keyPrefix, scopes: created.scopes }
  });

  return {
    id: created.id,
    clientId: created.clientId,
    name: created.name,
    keyPrefix: created.keyPrefix,
    apiKey: rawKey,
    scopes: created.scopes,
    rateLimitPerMin: created.rateLimitPerMin,
    dailyQuota: created.dailyQuota,
    monthlyQuota: created.monthlyQuota,
    expiresAt: created.expiresAt?.toISOString() ?? null,
    createdAt: created.createdAt.toISOString()
  };
}

export async function authenticateProducerApiKey(
  headers: Record<string, string | string[] | undefined>,
  requiredScope: 'sms:write' | 'sms:read' | 'devices:read' | 'webhooks:write'
): Promise<AuthenticatedApiKey> {
  const xApiKeyRaw = Array.isArray(headers['x-api-key'])
    ? headers['x-api-key'][0]
    : headers['x-api-key'];
  const authRaw = Array.isArray(headers['authorization'])
    ? headers['authorization'][0]
    : headers['authorization'];
  const bearerRaw = authRaw?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const rawKey = (xApiKeyRaw || bearerRaw || '').trim();

  if (!rawKey || !rawKey.startsWith('sgw_') || rawKey.length < 24 || rawKey.length > 256) {
    throw new SmsGatewayError(401, 'API_KEY_UNAUTHORIZED', 'Valid API key is required.');
  }

  const record = await prisma.smsGatewayApiKey.findUnique({
    where: { keyHash: hashSecret(rawKey) },
    include: {
      client: {
        select: { id: true, name: true, status: true, dailyQuota: true, monthlyQuota: true }
      }
    }
  });

  if (
    !record ||
    record.status !== 'ACTIVE' ||
    record.revokedAt !== null ||
    (record.expiresAt && record.expiresAt <= new Date())
  ) {
    throw new SmsGatewayError(
      401,
      'API_KEY_UNAUTHORIZED',
      'API key is invalid, revoked, or expired.'
    );
  }

  if (record.client && record.client.status !== 'ACTIVE') {
    throw new SmsGatewayError(403, 'CLIENT_SUSPENDED', 'API client account is suspended.');
  }

  if (!record.scopes.includes(requiredScope)) {
    throw new SmsGatewayError(
      403,
      'API_KEY_FORBIDDEN',
      `API key lacks required '${requiredScope}' scope.`
    );
  }

  void prisma.smsGatewayApiKey
    .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
    .catch(() => {});

  void recordUsageCounters({
    apiKeyId: record.id,
    clientId: record.clientId,
    apiRequests: 1
  });

  return {
    id: record.id,
    clientId: record.clientId,
    name: record.name,
    keyPrefix: record.keyPrefix,
    scopes: record.scopes,
    rateLimitPerMin: record.rateLimitPerMin,
    dailyQuota: record.dailyQuota,
    monthlyQuota: record.monthlyQuota,
    client: record.client
  };
}

export async function listProducerApiKeys() {
  const keys = await prisma.smsGatewayApiKey.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      clientId: true,
      client: { select: { id: true, name: true, status: true } },
      name: true,
      keyPrefix: true,
      scopes: true,
      status: true,
      rateLimitPerMin: true,
      dailyQuota: true,
      monthlyQuota: true,
      expiresAt: true,
      lastUsedAt: true,
      createdAt: true,
      revokedAt: true
    }
  });
  return { keys };
}

export async function revokeProducerApiKey(keyId: string, adminId?: string) {
  const key = await prisma.smsGatewayApiKey.findUnique({ where: { id: keyId } });
  if (!key) {
    throw new SmsGatewayError(404, 'API_KEY_NOT_FOUND', 'API key was not found.');
  }
  if (key.status === 'ACTIVE') {
    await prisma.smsGatewayApiKey.update({
      where: { id: keyId },
      data: { status: 'REVOKED', revokedAt: new Date() }
    });
  }
  await recordAdminAudit({
    adminId,
    action: 'SMS_GATEWAY_API_KEY_REVOKED',
    entity: 'SmsGatewayApiKey',
    entityId: keyId,
    details: { keyPrefix: key.keyPrefix }
  });
  return { ok: true };
}

async function checkQuotaLimits(input: CreateSmsJobInput) {
  const { dateKey, monthKey } = dateKeysNow();
  const dailyCap = input.enforceQuotas?.dailyQuota ?? null;
  const monthlyCap = input.enforceQuotas?.monthlyQuota ?? null;

  if (input.apiKeyId && (dailyCap || monthlyCap)) {
    if (dailyCap) {
      const todayRec = await prisma.usageRecord.findUnique({
        where: { apiKeyId_dateKey: { apiKeyId: input.apiKeyId, dateKey } },
        select: { smsQueued: true }
      });
      if ((todayRec?.smsQueued ?? 0) >= dailyCap) {
        throw new SmsGatewayError(429, 'QUOTA_EXCEEDED', 'Daily SMS sending quota exceeded.');
      }
    }
    if (monthlyCap) {
      const monthAgg = await prisma.usageRecord.aggregate({
        where: {
          ...(input.clientId ? { clientId: input.clientId } : { apiKeyId: input.apiKeyId }),
          monthKey
        },
        _sum: { smsQueued: true }
      });
      if ((monthAgg._sum.smsQueued ?? 0) >= monthlyCap) {
        throw new SmsGatewayError(429, 'QUOTA_EXCEEDED', 'Monthly SMS sending quota exceeded.');
      }
    }
  }
}

export async function createSmsJob(input: CreateSmsJobInput) {
  const to = (input.to || '').trim();
  const body = input.body || '';
  const purpose = input.purpose || 'OTP';

  if (!E164_REGEX.test(to)) {
    throw new SmsGatewayError(
      400,
      'INVALID_RECIPIENT',
      'Recipient number must be in strict E.164 format (e.g. +919876543210).'
    );
  }
  if (!body.trim()) {
    throw new SmsGatewayError(400, 'EMPTY_BODY', 'Message body cannot be blank.');
  }

  const analysis = analyzeSmsSegments(body);
  if (analysis.segments > MAX_SMS_SEGMENTS) {
    throw new SmsGatewayError(
      400,
      'BODY_TOO_LONG',
      `Message requires ${analysis.segments} SMS segments (${analysis.units} ${analysis.encoding} units). Maximum allowed is ${MAX_SMS_SEGMENTS} segments.`
    );
  }

  let validatedCallbackUrl: string | null = null;
  if (input.callbackUrl) {
    const check = validateCallbackUrl(input.callbackUrl);
    if (!check.ok) {
      throw new SmsGatewayError(400, 'INVALID_CALLBACK_URL', check.message);
    }
    validatedCallbackUrl = check.url;
  }

  if (input.targetDeviceId) {
    if (!JOB_ID_REGEX.test(input.targetDeviceId)) {
      throw new SmsGatewayError(400, 'INVALID_TARGET_DEVICE', 'Invalid targetDeviceId format.');
    }
    const targetDevice = await prisma.smsGatewayDevice.findUnique({
      where: { id: input.targetDeviceId },
      select: { id: true, status: true }
    });
    if (!targetDevice || targetDevice.status !== 'ACTIVE') {
      throw new SmsGatewayError(
        400,
        'INVALID_TARGET_DEVICE',
        'Specified target device was not found or is not active.'
      );
    }
  }

  const nowMs = Date.now();
  const maxAllowedTtlMs =
    purpose === 'OTP' ? 10 * 60 * 1000 : env.SMS_GATEWAY_MAX_TTL_SECONDS * 1000;
  let expiresAt: Date;

  if (input.expiresAt !== undefined) {
    expiresAt = input.expiresAt instanceof Date ? input.expiresAt : new Date(input.expiresAt);
    if (!Number.isFinite(expiresAt.getTime())) {
      throw new SmsGatewayError(400, 'INVALID_EXPIRY', 'expiresAt must be a valid ISO timestamp.');
    }
  } else {
    const ttlMs = (input.ttlSeconds ?? env.SMS_GATEWAY_DEFAULT_TTL_SECONDS) * 1000;
    expiresAt = new Date(nowMs + ttlMs);
  }

  const deltaMs = expiresAt.getTime() - nowMs;
  if (deltaMs < 10_000 || deltaMs > maxAllowedTtlMs) {
    throw new SmsGatewayError(
      400,
      'INVALID_EXPIRY',
      `Job expiry must be between 10 seconds and ${Math.round(maxAllowedTtlMs / 1000)} seconds in the future.`
    );
  }

  const idempotencyKey = input.idempotencyKey?.trim() || null;
  const idempotencyScope = idempotencyKey ? input.apiKeyId || 'internal' : null;
  const payloadHash = sha256Hex(
    JSON.stringify({
      to,
      body,
      purpose,
      sender: input.sender || null,
      targetDeviceId: input.targetDeviceId || null,
      callbackUrl: validatedCallbackUrl
    })
  );

  if (idempotencyKey && idempotencyScope) {
    const existing = await prisma.smsJob.findUnique({
      where: {
        idempotencyScope_idempotencyKey: {
          idempotencyScope,
          idempotencyKey
        }
      }
    });
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new SmsGatewayError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency key was already used with a different SMS payload.'
        );
      }
      return { job: formatProducerJob(existing), idempotent: true };
    }
  }

  await checkQuotaLimits(input);

  const bodyEncrypted = encryptSmsBody(body);
  const maxAttempts = Math.min(5, Math.max(1, input.maxAttempts ?? 3));

  try {
    const created = await prisma.$transaction(async (tx) => {
      const job = await tx.smsJob.create({
        data: {
          id: generateGatewayId('job'),
          purpose,
          toNumber: to,
          bodyEncrypted,
          status: 'PENDING',
          senderLabel: input.sender ?? null,
          segmentCount: analysis.segments,
          clientId: input.clientId ?? null,
          apiKeyId: input.apiKeyId ?? null,
          idempotencyScope,
          idempotencyKey,
          payloadHash,
          maxAttempts,
          targetDeviceId: input.targetDeviceId ?? null,
          callbackUrl: validatedCallbackUrl,
          expiresAt
        }
      });
      await tx.smsJobEvent.create({
        data: {
          jobId: job.id,
          fromStatus: null,
          toStatus: 'PENDING',
          actorType: input.apiKeyId ? 'PRODUCER' : 'SYSTEM'
        }
      });
      return job;
    }, GATEWAY_TX_OPTIONS);

    if (input.apiKeyId) {
      void recordUsageCounters({
        apiKeyId: input.apiKeyId,
        clientId: input.clientId,
        smsQueued: 1
      });
    }

    return { job: formatProducerJob(created), idempotent: false };
  } catch (err: unknown) {
    if (
      idempotencyKey &&
      idempotencyScope &&
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      const existing = await prisma.smsJob.findUnique({
        where: {
          idempotencyScope_idempotencyKey: {
            idempotencyScope,
            idempotencyKey
          }
        }
      });
      if (existing) {
        if (existing.payloadHash !== payloadHash) {
          throw new SmsGatewayError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Idempotency key was already used with a different SMS payload.'
          );
        }
        return { job: formatProducerJob(existing), idempotent: true };
      }
    }
    throw err;
  }
}

export async function getSmsJobForProducer(
  jobId: string,
  apiKeyId: string,
  clientId?: string | null
) {
  if (!JOB_ID_REGEX.test(jobId)) {
    throw new SmsGatewayError(400, 'INVALID_JOB_ID', 'Job ID is invalid.');
  }
  const job = await prisma.smsJob.findUnique({
    where: { id: jobId },
    include: {
      events: { orderBy: { createdAt: 'asc' } }
    }
  });
  const authorized =
    Boolean(job) &&
    (job!.apiKeyId === apiKeyId || (Boolean(clientId) && job!.clientId === clientId));
  if (!authorized || !job) {
    throw new SmsGatewayError(404, 'JOB_NOT_FOUND', 'SMS job was not found.');
  }
  return { job: formatProducerJob(job, job.events) };
}

export async function listSmsJobsForProducer(
  apiKeyId: string,
  opts: { clientId?: string | null; status?: string; limit?: number; offset?: number }
) {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 30));
  const offset = Math.max(0, opts.offset ?? 0);
  const statuses = normalizeStatusFilter(opts.status);

  const ownershipFilter: Prisma.SmsJobWhereInput = opts.clientId
    ? { OR: [{ apiKeyId }, { clientId: opts.clientId }] }
    : { apiKeyId };

  const where: Prisma.SmsJobWhereInput = {
    ...ownershipFilter,
    ...(statuses ? { status: { in: statuses } } : {})
  };
  const [jobs, total] = await Promise.all([
    prisma.smsJob.findMany({
      where,
      take: limit,
      skip: offset,
      orderBy: { createdAt: 'desc' }
    }),
    prisma.smsJob.count({ where })
  ]);
  return {
    jobs: jobs.map((j) => formatProducerJob(j)),
    total,
    limit,
    offset
  };
}

export async function cancelSmsJobForProducer(jobId: string, apiKeyId: string) {
  if (!JOB_ID_REGEX.test(jobId)) {
    throw new SmsGatewayError(400, 'INVALID_JOB_ID', 'Job ID is invalid.');
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; status: string; apiKeyId: string | null; callbackUrl: string | null }>
    >(
      Prisma.sql`
        SELECT "id", "status", "apiKeyId", "callbackUrl"
        FROM "sms_gateway_jobs"
        WHERE "id" = ${jobId}
        FOR UPDATE
      `
    );

    const job = lockedRows[0];
    if (!job || job.apiKeyId !== apiKeyId) {
      throw new SmsGatewayError(404, 'JOB_NOT_FOUND', 'SMS job was not found.');
    }

    if (job.status === 'CANCELLED') {
      return { alreadyCancelled: true, callbackUrl: null as string | null };
    }

    if (job.status !== 'PENDING') {
      throw new SmsGatewayError(
        409,
        'INVALID_TRANSITION',
        `Cannot cancel job in '${job.status}' status.`
      );
    }

    const now = new Date();
    await tx.smsJob.update({
      where: { id: job.id },
      data: {
        status: 'CANCELLED',
        reason: 'CANCELLED_BY_PRODUCER',
        bodyEncrypted: '',
        completedAt: now,
        ...(job.callbackUrl ? { callbackStatus: 'PENDING' } : {})
      }
    });

    await tx.smsJobEvent.create({
      data: {
        jobId: job.id,
        fromStatus: 'PENDING',
        toStatus: 'CANCELLED',
        reason: 'CANCELLED_BY_PRODUCER',
        actorType: 'PRODUCER'
      }
    });

    return { alreadyCancelled: false, callbackUrl: job.callbackUrl };
  }, GATEWAY_TX_OPTIONS);

  if (cancelled.callbackUrl) {
    scheduleWebhookCallback(jobId);
  }

  const updated = await prisma.smsJob.findUnique({ where: { id: jobId } });
  return { job: formatProducerJob(updated) };
}

export async function listPublicDevicesForClient() {
  const devices = await prisma.smsGatewayDevice.findMany({
    where: { status: 'ACTIVE', revokedAt: null },
    orderBy: { lastSeenAt: 'desc' },
    select: {
      id: true,
      name: true,
      status: true,
      manufacturer: true,
      model: true,
      androidVersion: true,
      appVersion: true,
      simAvailable: true,
      selectedSimSlot: true,
      lastSeenAt: true,
      lastHeartbeatAt: true
    }
  });
  const onlineCutoff = Date.now() - 2 * 60 * 1000;
  return {
    devices: devices.map((d) => ({
      id: d.id,
      name: d.name,
      status: d.status,
      isOnline: Boolean(d.lastSeenAt && d.lastSeenAt.getTime() >= onlineCutoff),
      manufacturer: d.manufacturer,
      model: d.model,
      androidVersion: d.androidVersion,
      appVersion: d.appVersion,
      simAvailable: d.simAvailable,
      selectedSimSlot: d.selectedSimSlot,
      lastHeartbeatAt: (d.lastHeartbeatAt ?? d.lastSeenAt)?.toISOString() ?? null
    }))
  };
}

async function sendSignedWebhookRequest(params: {
  webhookId?: string | null;
  jobId: string;
  event: string;
  targetUrl: string;
  secret: string;
  bodyJson: string;
}): Promise<{ ok: boolean; attempts: number; httpStatus: number | null; lastError: string | null }> {
  const urlCheck = validateCallbackUrl(params.targetUrl);
  if (!urlCheck.ok) {
    if (params.webhookId) {
      await prisma.webhookDelivery
        .create({
          data: {
            webhookId: params.webhookId,
            jobId: params.jobId,
            event: params.event,
            targetUrl: params.targetUrl,
            status: 'FAILED',
            attempts: 0,
            lastError: urlCheck.message.slice(0, 120)
          }
        })
        .catch(() => {});
    }
    return { ok: false, attempts: 0, httpStatus: null, lastError: urlCheck.message.slice(0, 120) };
  }

  const maxRetries = 3;
  let lastError: string | null = 'Webhook delivery failed';
  let lastStatus: number | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const sig = signWebhookPayload(params.secret, ts, params.bodyJson);
      const res = await fetch(urlCheck.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Maygam-SMS-Gateway-Webhook/1.0',
          'X-SMS-Gateway-Event': params.event,
          'X-SMS-Gateway-Signature': sig
        },
        body: bodyJsonToSend(params.bodyJson),
        redirect: 'manual',
        signal: AbortSignal.timeout(5000)
      });

      lastStatus = res.status;
      if (res.ok) {
        if (params.webhookId) {
          await prisma.webhookDelivery
            .create({
              data: {
                webhookId: params.webhookId,
                jobId: params.jobId,
                event: params.event,
                targetUrl: urlCheck.url,
                status: 'SENT',
                httpStatus: res.status,
                attempts: attempt,
                deliveredAt: new Date()
              }
            })
            .catch(() => {});
        }
        return { ok: true, attempts: attempt, httpStatus: res.status, lastError: null };
      }

      lastError = `HTTP ${res.status}`;
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        break;
      }
    } catch (err: unknown) {
      lastError = sanitizeErrorForLog(err).message;
    }

    if (attempt < maxRetries) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 300));
    }
  }

  if (params.webhookId) {
    await prisma.webhookDelivery
      .create({
        data: {
          webhookId: params.webhookId,
          jobId: params.jobId,
          event: params.event,
          targetUrl: urlCheck.url,
          status: 'FAILED',
          httpStatus: lastStatus,
          attempts: maxRetries,
          lastError: (lastError || 'Webhook delivery failed').slice(0, 120)
        }
      })
      .catch(() => {});
  }

  return {
    ok: false,
    attempts: maxRetries,
    httpStatus: lastStatus,
    lastError: (lastError || 'Webhook delivery failed').slice(0, 120)
  };
}

function bodyJsonToSend(raw: string): string {
  return raw;
}

export async function deliverWebhookCallbackNow(jobId: string): Promise<void> {
  const job = await prisma.smsJob.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      status: true,
      purpose: true,
      toNumber: true,
      reason: true,
      attempts: true,
      deviceId: true,
      clientId: true,
      segmentCount: true,
      idempotencyKey: true,
      callbackUrl: true,
      callbackStatus: true
    }
  });
  if (!job) return;

  const eventName = toWebhookEventName(job.status);
  const legacyEventName = `sms.job.${job.status.toLowerCase()}`;

  const payload = {
    event: eventName,
    legacyEvent: legacyEventName,
    jobId: job.id,
    status: toPublicSmsStatus(job.status),
    internalStatus: job.status,
    purpose: job.purpose,
    toMasked: maskPhoneNumber(job.toNumber),
    segmentCount: job.segmentCount ?? 1,
    reason: job.reason ?? null,
    attempts: job.attempts,
    deviceId: job.deviceId ?? null,
    idempotencyKey: job.idempotencyKey ?? null,
    occurredAt: new Date().toISOString()
  };
  const bodyJson = JSON.stringify(payload);

  // 1. Per-job callbackUrl dispatch (direct inline compatibility with callbackStatus field)
  if (job.callbackUrl) {
    const directRes = await sendSignedWebhookRequest({
      jobId: job.id,
      event: legacyEventName,
      targetUrl: job.callbackUrl,
      secret: env.SMS_GATEWAY_WEBHOOK_SECRET,
      bodyJson: JSON.stringify({
        ...payload,
        event: legacyEventName,
        status: job.status,
        publicStatus: toPublicSmsStatus(job.status)
      })
    });
    await prisma.smsJob
      .update({
        where: { id: job.id },
        data: directRes.ok
          ? {
              callbackStatus: 'SENT',
              callbackAttempts: directRes.attempts,
              callbackLastError: null,
              callbackDeliveredAt: new Date()
            }
          : {
              callbackStatus: 'FAILED',
              callbackAttempts: directRes.attempts,
              callbackLastError: directRes.lastError
            }
      })
      .catch(() => {});
  }

  // 2. Registered Webhook table entries matching clientId (or global) and event
  const matchingHooks = await prisma.webhook.findMany({
    where: {
      isActive: true,
      OR: [{ clientId: null }, ...(job.clientId ? [{ clientId: job.clientId }] : [])]
    }
  });

  for (const hook of matchingHooks) {
    if (!hook.events.includes(eventName) && !hook.events.includes('*')) continue;
    let secret = env.SMS_GATEWAY_WEBHOOK_SECRET;
    if (hook.secretEnc) {
      try {
        secret = decryptSmsBody(hook.secretEnc);
      } catch {
        // Fallback to gateway secret if decrypt fails
      }
    }
    await sendSignedWebhookRequest({
      webhookId: hook.id,
      jobId: job.id,
      event: eventName,
      targetUrl: hook.url,
      secret,
      bodyJson
    });
  }
}

export function scheduleWebhookCallback(jobId: string): void {
  const task = deliverWebhookCallbackNow(jobId)
    .catch(() => {})
    .finally(() => {
      pendingWebhookTasks.delete(task);
    });
  pendingWebhookTasks.add(task);
}

export async function waitForPendingWebhooks(): Promise<void> {
  await Promise.allSettled(Array.from(pendingWebhookTasks));
}

export function startSmsGatewaySweeper(): void {
  if (sweeperTimer || env.SMS_GATEWAY_SWEEP_INTERVAL_MS <= 0) return;
  const intervalMs = Math.max(1000, env.SMS_GATEWAY_SWEEP_INTERVAL_MS);
  sweeperTimer = setInterval(() => {
    void sweepSmsJobs().catch((err) => {
      console.error('[SMS Gateway Sweeper Error]', sanitizeErrorForLog(err));
    });
  }, intervalMs);
  sweeperTimer.unref();
  console.log(`[SMS Gateway] Background lease/expiry sweeper active (interval=${intervalMs}ms).`);
}

export function stopSmsGatewaySweeper(): void {
  if (sweeperTimer) {
    clearInterval(sweeperTimer);
    sweeperTimer = null;
  }
}

export async function enqueueSmsOtp(toNumber: string, body: string, expiresAt: Date) {
  if (!(expiresAt instanceof Date) || !Number.isFinite(expiresAt.getTime())) {
    throw new Error('Invalid SMS OTP job');
  }
  try {
    const created = await createSmsJob({
      apiKeyId: null,
      to: toNumber,
      body,
      purpose: 'OTP',
      expiresAt
    });
    return prisma.smsJob.findUniqueOrThrow({ where: { id: created.job.jobId } });
  } catch (err) {
    if (err instanceof SmsGatewayError) {
      throw new Error(`Invalid SMS OTP job: ${err.message}`);
    }
    throw err;
  }
}
