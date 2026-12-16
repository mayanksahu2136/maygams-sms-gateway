import { Prisma } from '@prisma/client';
import { prisma, checkDatabaseHealth, db } from '../../services/db.service.js';
import { env } from '../../config/env.js';
import {
  SmsGatewayError,
  encryptSmsBody,
  getSmsGatewayEncryptionKey,
  maskPhoneNumber
} from './sms-gateway.crypto.js';
import {
  JOB_ID_REGEX,
  WEBHOOK_EVENTS,
  validateCallbackUrl
} from './sms-gateway.validation.js';
import {
  GATEWAY_TX_OPTIONS,
  normalizeStatusFilter,
  recordAdminAudit,
  scheduleWebhookCallback,
  toPublicSmsStatus
} from './sms-gateway.service.js';

export async function listPairingCodesForAdmin(limitRaw = 30) {
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 30;
  const rows = await prisma.smsGatewayPairingCode.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      mode: true,
      status: true,
      userCode: true,
      requestedDeviceName: true,
      manufacturer: true,
      model: true,
      androidVersion: true,
      appVersion: true,
      label: true,
      usedByDeviceId: true,
      approvedAt: true,
      expiresAt: true,
      usedAt: true,
      createdAt: true
    }
  });
  const now = Date.now();
  return {
    pairingCodes: rows.map((r) => ({
      ...r,
      effectiveStatus:
        r.status !== 'CONSUMED' && r.status !== 'REVOKED' && r.expiresAt.getTime() <= now
          ? 'EXPIRED'
          : r.status
    }))
  };
}

export async function listDevicesForAdmin() {
  const devices = await prisma.smsGatewayDevice.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      status: true,
      appVersion: true,
      manufacturer: true,
      model: true,
      androidVersion: true,
      simAvailable: true,
      selectedSimSlot: true,
      simInfoJson: true,
      lastError: true,
      lastSeenAt: true,
      lastHeartbeatAt: true,
      lastSyncAt: true,
      credentialRotatedAt: true,
      createdAt: true,
      revokedAt: true
    }
  });
  const onlineCutoff = Date.now() - 2 * 60 * 1000;
  return {
    devices: devices.map((device) => ({
      ...device,
      isOnline:
        device.status === 'ACTIVE' &&
        Boolean(device.lastSeenAt) &&
        device.lastSeenAt!.getTime() >= onlineCutoff
    }))
  };
}

export async function getDeviceDetailsForAdmin(deviceId: string) {
  const device = await prisma.smsGatewayDevice.findUnique({
    where: { id: deviceId },
    select: {
      id: true,
      name: true,
      status: true,
      appVersion: true,
      manufacturer: true,
      model: true,
      androidVersion: true,
      simAvailable: true,
      selectedSimSlot: true,
      simInfoJson: true,
      lastError: true,
      lastSeenAt: true,
      lastHeartbeatAt: true,
      lastSyncAt: true,
      credentialRotatedAt: true,
      createdAt: true,
      revokedAt: true,
      _count: { select: { jobs: true } }
    }
  });
  if (!device) {
    throw new SmsGatewayError(404, 'DEVICE_NOT_FOUND', 'Device was not found.');
  }
  const onlineCutoff = Date.now() - 2 * 60 * 1000;
  return {
    device: {
      ...device,
      isOnline:
        device.status === 'ACTIVE' &&
        Boolean(device.lastSeenAt) &&
        device.lastSeenAt!.getTime() >= onlineCutoff
    }
  };
}

export async function listJobsForAdmin(opts: {
  limit?: number;
  offset?: number;
  status?: string;
  search?: string;
  clientId?: string;
} | number = 30) {
  const normalized =
    typeof opts === 'number'
      ? { limit: opts, offset: 0 }
      : opts;
  const limit = Number.isFinite(normalized.limit)
    ? Math.min(100, Math.max(1, Math.floor(normalized.limit!)))
    : 30;
  const offset = Number.isFinite(normalized.offset)
    ? Math.max(0, Math.floor(normalized.offset!))
    : 0;

  const statuses = normalizeStatusFilter(normalized.status);
  const searchTerm = normalized.search?.trim();
  const where: Prisma.SmsJobWhereInput = {
    ...(statuses ? { status: { in: statuses } } : {}),
    ...(normalized.clientId ? { clientId: normalized.clientId } : {}),
    ...(searchTerm
      ? {
          OR: [
            { id: { contains: searchTerm, mode: 'insensitive' } },
            { toNumber: { endsWith: searchTerm } },
            { reason: { contains: searchTerm, mode: 'insensitive' } }
          ]
        }
      : {})
  };

  const [jobs, total] = await Promise.all([
    prisma.smsJob.findMany({
      where,
      take: limit,
      skip: offset,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        purpose: true,
        toNumber: true,
        status: true,
        reason: true,
        senderLabel: true,
        segmentCount: true,
        simSlotUsed: true,
        attempts: true,
        maxAttempts: true,
        createdAt: true,
        updatedAt: true,
        expiresAt: true,
        sentToModemAt: true,
        submittedAt: true,
        deliveredAt: true,
        completedAt: true,
        deviceId: true,
        clientId: true,
        apiKeyId: true,
        device: { select: { id: true, name: true } },
        client: { select: { id: true, name: true } },
        events: {
          orderBy: { createdAt: 'asc' },
          select: { fromStatus: true, toStatus: true, reason: true, actorType: true, createdAt: true }
        }
      }
    }),
    prisma.smsJob.count({ where })
  ]);

  return {
    jobs: jobs.map((job) => ({
      ...job,
      publicStatus: toPublicSmsStatus(job.status),
      toNumber: maskPhoneNumber(job.toNumber)
    })),
    total,
    limit,
    offset
  };
}

export async function cancelJobForAdmin(jobId: string, adminId?: string) {
  if (!JOB_ID_REGEX.test(jobId)) {
    throw new SmsGatewayError(400, 'INVALID_JOB_ID', 'Invalid jobId format.');
  }
  const cancelled = await prisma.$transaction(async (tx) => {
    const job = await tx.smsJob.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new SmsGatewayError(404, 'JOB_NOT_FOUND', 'Job not found.');
    }
    if (job.status !== 'PENDING') {
      throw new SmsGatewayError(
        409,
        'INVALID_TRANSITION',
        `Cannot cancel job in '${job.status}' state.`
      );
    }
    const now = new Date();
    await tx.smsJob.update({
      where: { id: jobId },
      data: {
        status: 'CANCELLED',
        reason: 'CANCELLED_BY_ADMIN',
        bodyEncrypted: '',
        completedAt: now,
        ...(job.callbackUrl ? { callbackStatus: 'PENDING' } : {})
      }
    });
    await tx.smsJobEvent.create({
      data: {
        jobId,
        fromStatus: 'PENDING',
        toStatus: 'CANCELLED',
        reason: 'CANCELLED_BY_ADMIN',
        actorType: 'ADMIN'
      }
    });
    return { callbackUrl: job.callbackUrl };
  }, GATEWAY_TX_OPTIONS);

  if (cancelled.callbackUrl) {
    scheduleWebhookCallback(jobId);
  }
  await recordAdminAudit({
    adminId,
    action: 'SMS_GATEWAY_JOB_CANCELLED',
    entity: 'SmsJob',
    entityId: jobId
  });
  return { ok: true };
}

export async function getGatewayStatsForAdmin() {
  const onlineCutoff = new Date(Date.now() - 2 * 60 * 1000);
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const startOfMonth = new Date(Date.UTC(startOfDay.getUTCFullYear(), startOfDay.getUTCMonth(), 1));
  const dateKey = startOfDay.toISOString().slice(0, 10);
  const monthKey = startOfDay.toISOString().slice(0, 7);

  const [
    groupedJobs,
    activeDevices,
    onlineDevices,
    offlineDevices,
    simDevices,
    activeApiKeys,
    activeClients,
    pendingApprovals,
    smsToday,
    smsThisMonth,
    usageTodayAgg,
    usageMonthAgg
  ] = await Promise.all([
    prisma.smsJob.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.smsGatewayDevice.count({ where: { status: 'ACTIVE' } }),
    prisma.smsGatewayDevice.count({ where: { status: 'ACTIVE', lastSeenAt: { gte: onlineCutoff } } }),
    prisma.smsGatewayDevice.count({
      where: {
        status: 'ACTIVE',
        OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: onlineCutoff } }]
      }
    }),
    prisma.smsGatewayDevice.count({ where: { status: 'ACTIVE', simAvailable: true } }),
    prisma.smsGatewayApiKey.count({ where: { status: 'ACTIVE' } }),
    prisma.apiClient.count({ where: { status: 'ACTIVE' } }),
    prisma.smsGatewayPairingCode.count({
      where: { status: 'PENDING_APPROVAL', expiresAt: { gt: new Date() } }
    }),
    prisma.smsJob.count({ where: { createdAt: { gte: startOfDay } } }),
    prisma.smsJob.count({ where: { createdAt: { gte: startOfMonth } } }),
    prisma.usageRecord.aggregate({ where: { dateKey }, _sum: { apiRequests: true } }),
    prisma.usageRecord.aggregate({ where: { monthKey }, _sum: { apiRequests: true } })
  ]);

  const byStatus: Record<string, number> = {};
  for (const row of groupedJobs) {
    byStatus[row.status] = row._count._all;
  }

  return {
    devices: {
      active: activeDevices,
      online: onlineDevices,
      offline: offlineDevices,
      simAvailable: simDevices
    },
    apiKeys: {
      active: activeApiKeys
    },
    clients: {
      active: activeClients
    },
    pendingPairingApprovals: pendingApprovals,
    summary: {
      smsToday,
      smsThisMonth,
      successfulSms: (byStatus.SUBMITTED ?? 0) + (byStatus.DELIVERED ?? 0),
      deliveredSms: byStatus.DELIVERED ?? 0,
      failedSms: (byStatus.FAILED ?? 0) + (byStatus.EXPIRED ?? 0),
      unknownSms: byStatus.UNKNOWN ?? 0,
      queuedSms: (byStatus.PENDING ?? 0) + (byStatus.CLAIMED ?? 0) + (byStatus.SENDING ?? 0),
      apiRequestsToday: usageTodayAgg._sum.apiRequests ?? 0,
      apiRequestsMonth: usageMonthAgg._sum.apiRequests ?? 0
    },
    jobsByStatus: byStatus
  };
}

export async function getGatewayAnalyticsForAdmin(daysRaw = 14) {
  const days = Math.min(90, Math.max(1, Math.floor(daysRaw)));
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const [stats, jobsSince, usageRows] = await Promise.all([
    getGatewayStatsForAdmin(),
    prisma.smsJob.findMany({
      where: { createdAt: { gte: since } },
      select: { status: true, createdAt: true }
    }),
    prisma.usageRecord.findMany({
      where: { dateKey: { gte: since.toISOString().slice(0, 10) } }
    })
  ]);

  const seriesMap = new Map<
    string,
    { date: string; total: number; sent: number; delivered: number; failed: number; apiRequests: number }
  >();
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    seriesMap.set(key, { date: key, total: 0, sent: 0, delivered: 0, failed: 0, apiRequests: 0 });
  }

  for (const job of jobsSince) {
    const key = job.createdAt.toISOString().slice(0, 10);
    const bucket = seriesMap.get(key);
    if (!bucket) continue;
    bucket.total += 1;
    if (job.status === 'SUBMITTED') bucket.sent += 1;
    else if (job.status === 'DELIVERED') bucket.delivered += 1;
    else if (job.status === 'FAILED' || job.status === 'EXPIRED' || job.status === 'UNKNOWN') {
      bucket.failed += 1;
    }
  }

  for (const row of usageRows) {
    const bucket = seriesMap.get(row.dateKey);
    if (bucket) bucket.apiRequests += row.apiRequests;
  }

  return {
    ...stats,
    dailySeries: Array.from(seriesMap.values())
  };
}

export async function createApiClient(input: {
  name: string;
  description?: string;
  contactEmail?: string;
  dailyQuota?: number;
  monthlyQuota?: number;
  rateLimitPerMin?: number;
  adminId?: string;
}) {
  const client = await prisma.apiClient.create({
    data: {
      name: input.name,
      description: input.description || null,
      contactEmail: input.contactEmail || null,
      dailyQuota: input.dailyQuota ?? 1000,
      monthlyQuota: input.monthlyQuota ?? 30000,
      rateLimitPerMin: input.rateLimitPerMin ?? 60,
      createdByAdminId: input.adminId || null
    }
  });
  await recordAdminAudit({
    adminId: input.adminId,
    action: 'API_CLIENT_CREATED',
    entity: 'ApiClient',
    entityId: client.id,
    details: { name: client.name }
  });
  return { client };
}

export async function listApiClients() {
  const clients = await prisma.apiClient.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      _count: { select: { apiKeys: true, webhooks: true, jobs: true } }
    }
  });
  return { clients };
}

export async function updateApiClient(
  clientId: string,
  input: {
    name?: string;
    description?: string | null;
    contactEmail?: string | null;
    status?: 'ACTIVE' | 'SUSPENDED';
    dailyQuota?: number;
    monthlyQuota?: number;
    rateLimitPerMin?: number;
  },
  adminId?: string
) {
  const existing = await prisma.apiClient.findUnique({ where: { id: clientId } });
  if (!existing) {
    throw new SmsGatewayError(404, 'CLIENT_NOT_FOUND', 'API client was not found.');
  }
  const updated = await prisma.apiClient.update({
    where: { id: clientId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.contactEmail !== undefined
        ? { contactEmail: input.contactEmail || null }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.dailyQuota !== undefined ? { dailyQuota: input.dailyQuota } : {}),
      ...(input.monthlyQuota !== undefined ? { monthlyQuota: input.monthlyQuota } : {}),
      ...(input.rateLimitPerMin !== undefined ? { rateLimitPerMin: input.rateLimitPerMin } : {})
    }
  });
  await recordAdminAudit({
    adminId,
    action: 'API_CLIENT_UPDATED',
    entity: 'ApiClient',
    entityId: clientId,
    details: { status: updated.status, dailyQuota: updated.dailyQuota }
  });
  return { client: updated };
}

export async function createWebhookConfig(input: {
  name: string;
  url: string;
  clientId?: string;
  secret?: string;
  events?: string[];
  isActive?: boolean;
  adminId?: string;
}) {
  const urlCheck = validateCallbackUrl(input.url);
  if (!urlCheck.ok) {
    throw new SmsGatewayError(400, 'INVALID_WEBHOOK_URL', urlCheck.message);
  }
  if (input.clientId) {
    const client = await prisma.apiClient.findUnique({ where: { id: input.clientId } });
    if (!client) {
      throw new SmsGatewayError(404, 'CLIENT_NOT_FOUND', 'API client was not found.');
    }
  }

  const secretEnc = input.secret ? encryptSmsBody(input.secret) : null;
  const secretHint = input.secret ? `••••${input.secret.slice(-4)}` : null;

  const webhook = await prisma.webhook.create({
    data: {
      name: input.name,
      url: urlCheck.url,
      clientId: input.clientId ?? null,
      secretEnc,
      secretHint,
      events: input.events?.length ? input.events : [...WEBHOOK_EVENTS],
      isActive: input.isActive ?? true,
      createdByAdminId: input.adminId || null
    },
    select: {
      id: true,
      clientId: true,
      name: true,
      url: true,
      secretHint: true,
      events: true,
      isActive: true,
      createdAt: true,
      updatedAt: true
    }
  });
  await recordAdminAudit({
    adminId: input.adminId,
    action: 'WEBHOOK_CREATED',
    entity: 'Webhook',
    entityId: webhook.id,
    details: { name: webhook.name, url: webhook.url, clientId: webhook.clientId }
  });
  return { webhook };
}

export async function listWebhookConfigs(clientId?: string | null) {
  const webhooks = await prisma.webhook.findMany({
    where: clientId ? { clientId } : undefined,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      clientId: true,
      client: { select: { id: true, name: true } },
      name: true,
      url: true,
      secretHint: true,
      events: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { deliveries: true } }
    }
  });
  return { webhooks };
}

export async function updateWebhookConfig(
  webhookId: string,
  input: {
    name?: string;
    url?: string;
    secret?: string;
    events?: string[];
    isActive?: boolean;
  },
  adminId?: string
) {
  const existing = await prisma.webhook.findUnique({ where: { id: webhookId } });
  if (!existing) {
    throw new SmsGatewayError(404, 'WEBHOOK_NOT_FOUND', 'Webhook was not found.');
  }
  let url = existing.url;
  if (input.url !== undefined) {
    const check = validateCallbackUrl(input.url);
    if (!check.ok) throw new SmsGatewayError(400, 'INVALID_WEBHOOK_URL', check.message);
    url = check.url;
  }
  const updated = await prisma.webhook.update({
    where: { id: webhookId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.url !== undefined ? { url } : {}),
      ...(input.secret !== undefined
        ? { secretEnc: encryptSmsBody(input.secret), secretHint: `••••${input.secret.slice(-4)}` }
        : {}),
      ...(input.events !== undefined ? { events: input.events } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
    },
    select: {
      id: true,
      clientId: true,
      name: true,
      url: true,
      secretHint: true,
      events: true,
      isActive: true,
      createdAt: true,
      updatedAt: true
    }
  });
  await recordAdminAudit({
    adminId,
    action: 'WEBHOOK_UPDATED',
    entity: 'Webhook',
    entityId: webhookId
  });
  return { webhook: updated };
}

export async function deleteWebhookConfig(
  webhookId: string,
  scopeClientId?: string | null,
  adminId?: string
) {
  const existing = await prisma.webhook.findUnique({ where: { id: webhookId } });
  if (!existing || (scopeClientId !== undefined && existing.clientId !== scopeClientId)) {
    throw new SmsGatewayError(404, 'WEBHOOK_NOT_FOUND', 'Webhook was not found.');
  }
  await prisma.webhook.delete({ where: { id: webhookId } });
  if (adminId) {
    await recordAdminAudit({
      adminId,
      action: 'WEBHOOK_DELETED',
      entity: 'Webhook',
      entityId: webhookId
    });
  }
  return { ok: true };
}

export async function listWebhookDeliveries(limitRaw = 50) {
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 50;
  const deliveries = await prisma.webhookDelivery.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    include: {
      webhook: { select: { id: true, name: true } }
    }
  });
  return { deliveries };
}

export async function listAuditLogsForAdmin(limitRaw = 50, action?: string) {
  const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.floor(limitRaw))) : 50;
  const logs = await db.auditLogs.findMany(limit, action);
  return { logs };
}

export async function getSystemHealthSummary() {
  let encryptionConfigured = false;
  try {
    getSmsGatewayEncryptionKey();
    encryptionConfigured = true;
  } catch {
    encryptionConfigured = false;
  }
  const dbHealthy = db.isPostgres ? await checkDatabaseHealth(3000) : false;

  return {
    service: 'maygam-sms-gateway',
    nodeEnv: env.NODE_ENV,
    uptimeSeconds: Math.round(process.uptime()),
    database: dbHealthy ? 'ok' : 'unavailable',
    encryption: encryptionConfigured ? 'ok' : 'misconfigured',
    sweepIntervalMs: env.SMS_GATEWAY_SWEEP_INTERVAL_MS,
    leaseSeconds: env.SMS_GATEWAY_LEASE_SECONDS,
    defaultTtlSeconds: env.SMS_GATEWAY_DEFAULT_TTL_SECONDS,
    maxTtlSeconds: env.SMS_GATEWAY_MAX_TTL_SECONDS,
    allowBearerAuth: env.ALLOW_BEARER_AUTH
  };
}
