import crypto from 'crypto';
import { env, isValidBase64Key32 } from '../../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class SmsGatewayError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'SmsGatewayError';
  }
}

export function getSmsGatewayEncryptionKey(): Buffer {
  const rawOverride = process.env.SMS_GATEWAY_ENCRYPTION_KEY?.trim();
  const candidate = rawOverride || env.SMS_GATEWAY_ENCRYPTION_KEY;
  if (!candidate || !isValidBase64Key32(candidate)) {
    throw new SmsGatewayError(
      500,
      'ENCRYPTION_NOT_CONFIGURED',
      'SMS gateway encryption key is not configured.'
    );
  }
  const buf = Buffer.from(candidate, 'base64');
  if (buf.length !== 32) {
    throw new SmsGatewayError(
      500,
      'ENCRYPTION_NOT_CONFIGURED',
      'SMS gateway encryption key must decode to 32 bytes.'
    );
  }
  return buf;
}

export function encryptSmsBody(plainText: string): string {
  const key = getSmsGatewayEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const data = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${data.toString('hex')}`;
}

export function decryptSmsBody(payload: string): string {
  const parts = (payload || '').split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted SMS payload');
  }
  const [ivHex, tagHex, bodyHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const body = Buffer.from(bodyHex, 'hex');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || body.length === 0) {
    throw new Error('Invalid encrypted SMS payload framing');
  }
  const decipher = crypto.createDecipheriv(ALGORITHM, getSmsGatewayEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

export function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function generatePairingCode(): { formatted: string; normalized: string } {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const normalized = Array.from({ length: 8 }, () =>
    alphabet[crypto.randomInt(0, alphabet.length)]
  ).join('');
  return {
    formatted: `${normalized.slice(0, 4)}-${normalized.slice(4)}`,
    normalized
  };
}

export function generateDeviceToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateApiKey(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const rawKey = `sgw_live_${crypto.randomBytes(24).toString('hex')}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 17),
    keyHash: hashSecret(rawKey)
  };
}

export function generateGatewayId(prefix: 'dev' | 'job' | 'key' | 'code'): string {
  return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
}

export function maskPhoneNumber(toNumber: string): string {
  if (!toNumber) return '***';
  return toNumber.replace(/(\+?\d{2})\d+(\d{2})$/, '$1••••••$2');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function signWebhookPayload(secret: string, timestampSec: number, bodyJson: string): string {
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${bodyJson}`)
    .digest('hex');
  return `t=${timestampSec},v1=${signature}`;
}

export function isDatabaseUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { name?: string; code?: string; message?: string };
  const name = anyErr.name || '';
  const code = anyErr.code || '';
  const message = anyErr.message || '';

  if (
    name === 'PrismaClientInitializationError' ||
    name === 'PrismaClientRustPanicError'
  ) {
    return true;
  }
  if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028'].includes(code)) {
    return true;
  }
  if (['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', '57P01', '57P03'].includes(code)) {
    return true;
  }
  return /Can't reach database server|Connection terminated|ECONNREFUSED|ETIMEDOUT|Timed out fetching a new connection|Server has closed the connection/i.test(
    message
  );
}

export function sanitizeErrorForLog(err: unknown): {
  name: string;
  code?: string;
  message: string;
} {
  if (!err || typeof err !== 'object') {
    return { name: 'UnknownError', message: String(err).slice(0, 200) };
  }
  const anyErr = err as { name?: string; code?: string; message?: string };
  const rawMessage = String(anyErr.message || 'Unexpected error');
  const redactedMessage = rawMessage
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[REDACTED_DB_URL]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/sgw_(?:live|test)_[A-Za-z0-9]+/gi, '[REDACTED_API_KEY]')
    .replace(/\+[1-9]\d{7,14}/g, '[REDACTED_PHONE]')
    .slice(0, 300);

  return {
    name: String(anyErr.name || 'Error').slice(0, 80),
    ...(anyErr.code ? { code: String(anyErr.code).slice(0, 32) } : {}),
    message: redactedMessage
  };
}
