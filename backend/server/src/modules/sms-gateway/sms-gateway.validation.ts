import { z } from 'zod';
import net from 'net';

// Exact port of Android SmsSegments.kt GSM 03.38 7-bit alphabet & UCS-2 rules
const GSM_BASIC = new Set(
  (
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡' +
    'ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
  ).split('')
);
const GSM_EXTENSION = new Set('^{}\\[~]|€'.split(''));

export interface SmsSegmentAnalysis {
  encoding: 'GSM7' | 'UCS2';
  units: number;
  segments: number;
  isSingleSegment: boolean;
}

export const MAX_SMS_SEGMENTS = 5;

export function analyzeSmsSegments(body: string): SmsSegmentAnalysis {
  let isGsm7 = true;
  let septets = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (GSM_EXTENSION.has(ch)) {
      septets += 2;
    } else if (GSM_BASIC.has(ch)) {
      septets += 1;
    } else {
      isGsm7 = false;
      break;
    }
  }

  if (isGsm7) {
    const segments = septets <= 160 ? 1 : Math.ceil(septets / 153);
    return {
      encoding: 'GSM7',
      units: septets,
      segments,
      isSingleSegment: segments <= 1
    };
  }

  const units = body.length;
  const segments = units <= 70 ? 1 : Math.ceil(units / 67);
  return {
    encoding: 'UCS2',
    units,
    segments,
    isSingleSegment: segments <= 1
  };
}

export const E164_REGEX = /^\+[1-9]\d{7,14}$/;
export const JOB_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const UUID_OR_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_.:-]{1,128}$/;

export function hasControlCharacters(value: string, allowNewlines = false): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (allowNewlines && (code === 10 || code === 13)) continue;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrLoopbackIp(normalized.slice(7));
  }
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    if (normalized.startsWith('ff')) return true;
    return false;
  }
  return false;
}

export function validateCallbackUrl(
  raw: string
): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, message: 'Webhook/callback URL must be between 1 and 512 characters.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: 'Webhook/callback URL must be a valid URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, message: 'Webhook/callback URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, message: 'Webhook/callback URL must not include credentials.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    return { ok: false, message: 'Webhook/callback URL host is not allowed.' };
  }
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host) || net.isIP(host.replace(/^\[|\]$/g, '')) !== 0) {
    if (/^(0x[0-9a-f]+|\d+)$/i.test(host) || isPrivateOrLoopbackIp(host)) {
      return {
        ok: false,
        message: 'Webhook/callback URL cannot point to an internal or private IP address.'
      };
    }
  }
  return { ok: true, url: parsed.toString() };
}

export const pairDeviceSchema = z.object({
  pairingCode: z
    .string()
    .trim()
    .min(6)
    .max(24)
    .refine((v) => !hasControlCharacters(v), 'Pairing code contains invalid characters')
    .refine(
      (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').length >= 6,
      'Pairing code must contain at least 6 alphanumeric characters'
    ),
  deviceName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((v) => !hasControlCharacters(v), 'Device name contains invalid characters'),
  appVersion: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .refine((v) => !hasControlCharacters(v), 'App version contains invalid characters')
    .optional(),
  manufacturer: z.string().trim().max(64).optional(),
  model: z.string().trim().max(64).optional(),
  androidVersion: z.string().trim().max(32).optional()
});

export const directConnectInitSchema = z.object({
  deviceName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((v) => !hasControlCharacters(v), 'Device name contains invalid characters'),
  manufacturer: z.string().trim().max(64).optional(),
  model: z.string().trim().max(64).optional(),
  androidVersion: z.string().trim().max(32).optional(),
  appVersion: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .refine((v) => !hasControlCharacters(v), 'App version contains invalid characters')
    .optional()
});

export const directConnectSessionSecretSchema = z.object({
  sessionSecret: z.string().trim().min(16).max(256)
});

export const simOptionInputSchema = z.object({
  subId: z.number().int(),
  slotIndex: z.number().int().min(0).max(7).optional(),
  label: z.string().trim().min(1).max(40),
  carrier: z.string().trim().max(64).nullable().optional(),
  isDefaultSms: z.boolean().optional()
});

export const heartbeatSchema = z.object({
  appVersion: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .refine((v) => !hasControlCharacters(v), 'App version contains invalid characters')
    .optional(),
  simAvailable: z.boolean(),
  manufacturer: z.string().trim().max(64).optional(),
  model: z.string().trim().max(64).optional(),
  androidVersion: z.string().trim().max(32).optional(),
  selectedSimSlot: z.number().int().min(0).max(7).nullable().optional(),
  simInfo: z.array(simOptionInputSchema).max(4).optional(),
  lastError: z.string().trim().max(240).nullable().optional()
});

export const jobResultSchema = z.object({
  status: z.enum([
    'SENDING',
    'SUBMITTED',
    'SENT_TO_MODEM',
    'DELIVERED',
    'FAILED',
    'UNKNOWN',
    'EXPIRED'
  ]),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .refine((v) => /^[A-Za-z0-9_.:-]+$/.test(v), 'Reason code contains invalid characters')
    .nullable()
    .optional(),
  simSlotUsed: z.number().int().min(0).max(7).nullable().optional()
});

export const createSmsJobSchema = z.object({
  to: z
    .string()
    .trim()
    .regex(E164_REGEX, 'Recipient number must be in strict E.164 format (e.g. +919876543210)'),
  body: z
    .string()
    .min(1, 'Message body cannot be empty')
    .max(765, 'Message body exceeds maximum length')
    .refine((v) => v.trim().length > 0, 'Message body cannot be blank')
    .refine((v) => !hasControlCharacters(v, true), 'Message body contains invalid control characters'),
  purpose: z.enum(['OTP', 'TRANSACTIONAL', 'ALERT', 'TEST']).optional().default('OTP'),
  sender: z.string().trim().max(32).optional(),
  ttlSeconds: z.number().int().min(10).max(86400).optional(),
  expiresAt: z.string().datetime({ offset: true }).optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(IDEMPOTENCY_KEY_REGEX, 'idempotencyKey may contain only A-Z, a-z, 0-9, _, ., :, - (max 128 chars)')
    .optional(),
  maxAttempts: z.number().int().min(1).max(5).optional().default(3),
  targetDeviceId: z
    .string()
    .trim()
    .regex(JOB_ID_REGEX, 'Invalid targetDeviceId')
    .optional(),
  callbackUrl: z.string().trim().max(512).optional()
});

export const publicSmsSendSchema = z
  .object({
    to: z
      .string()
      .trim()
      .regex(E164_REGEX, 'Recipient number must be in strict E.164 format (e.g. +919876543210)'),
    message: z
      .string()
      .min(1, 'Message cannot be empty')
      .max(765, 'Message exceeds maximum length')
      .refine((v) => v.trim().length > 0, 'Message cannot be blank')
      .refine((v) => !hasControlCharacters(v, true), 'Message contains invalid control characters')
      .optional(),
    body: z
      .string()
      .min(1, 'Message body cannot be empty')
      .max(765, 'Message body exceeds maximum length')
      .refine((v) => v.trim().length > 0, 'Message body cannot be blank')
      .refine((v) => !hasControlCharacters(v, true), 'Message body contains invalid control characters')
      .optional(),
    sender: z.string().trim().max(32).optional(),
    purpose: z.enum(['OTP', 'TRANSACTIONAL', 'ALERT', 'TEST']).optional().default('TRANSACTIONAL'),
    idempotencyKey: z
      .string()
      .trim()
      .regex(IDEMPOTENCY_KEY_REGEX, 'Invalid idempotencyKey format')
      .optional(),
    targetDeviceId: z.string().trim().regex(JOB_ID_REGEX, 'Invalid targetDeviceId').optional(),
    webhookUrl: z.string().trim().max(512).optional(),
    ttlSeconds: z.number().int().min(10).max(86400).optional()
  })
  .refine((d) => Boolean(d.message || d.body), {
    message: 'Either message or body is required.'
  });

export const createPairingCodeSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine((v) => !hasControlCharacters(v), 'Label contains invalid characters')
      .optional(),
    ttlMinutes: z.number().int().min(1).max(60).optional().default(10)
  })
  .optional()
  .default({});

export const createClientSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine((v) => !hasControlCharacters(v), 'Client name contains invalid characters'),
  description: z.string().trim().max(240).optional(),
  contactEmail: z.string().trim().email().optional().or(z.literal('')),
  dailyQuota: z.number().int().min(1).max(1_000_000).optional().default(1000),
  monthlyQuota: z.number().int().min(1).max(10_000_000).optional().default(30000),
  rateLimitPerMin: z.number().int().min(1).max(5000).optional().default(60)
});

export const updateClientSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(240).nullable().optional(),
  contactEmail: z.string().trim().email().nullable().optional().or(z.literal('')),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  dailyQuota: z.number().int().min(1).max(1_000_000).optional(),
  monthlyQuota: z.number().int().min(1).max(10_000_000).optional(),
  rateLimitPerMin: z.number().int().min(1).max(5000).optional()
});

export const createApiKeySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine((v) => !hasControlCharacters(v), 'API key name contains invalid characters'),
  clientId: z.string().trim().regex(UUID_OR_ID_REGEX, 'Invalid clientId').optional(),
  scopes: z
    .array(z.enum(['sms:write', 'sms:read', 'devices:read', 'webhooks:write']))
    .min(1)
    .max(6)
    .optional()
    .default(['sms:write', 'sms:read', 'devices:read', 'webhooks:write']),
  rateLimitPerMin: z.number().int().min(1).max(5000).optional().default(60),
  dailyQuota: z.number().int().min(1).max(1_000_000).optional(),
  monthlyQuota: z.number().int().min(1).max(10_000_000).optional(),
  expiresInDays: z.number().int().min(1).max(3650).optional()
});

export const WEBHOOK_EVENTS = [
  'sms.sent_to_modem',
  'sms.delivered',
  'sms.failed',
  'sms.unknown',
  'sms.expired'
] as const;

export const createWebhookSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .refine((v) => !hasControlCharacters(v), 'Webhook name contains invalid characters'),
  url: z.string().trim().max(512),
  clientId: z.string().trim().regex(UUID_OR_ID_REGEX, 'Invalid clientId').optional(),
  secret: z.string().trim().min(16).max(128).optional(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(10).optional(),
  isActive: z.boolean().optional().default(true)
});

export const updateWebhookSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  url: z.string().trim().max(512).optional(),
  secret: z.string().trim().min(16).max(128).optional(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).max(10).optional(),
  isActive: z.boolean().optional()
});
