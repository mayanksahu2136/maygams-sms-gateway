import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import crypto from 'crypto';
import { z } from 'zod';

const serverRoot = path.resolve(__dirname, '..', '..');
const repoRoot = path.resolve(serverRoot, '..', '..');

const isRunningTests =
  process.env.NODE_ENV === 'test' ||
  process.argv.some((arg) => typeof arg === 'string' && (arg.includes('.test.') || arg.includes('test')));
if (isRunningTests) {
  process.env.NODE_ENV = 'test';
}

// Load environment files in priority order without overriding explicit shell variables.
// Tests skip .env.local so local test runs never wipe a configured Neon branch.
const envFileCandidates = isRunningTests
  ? [
      path.join(serverRoot, '.env.test.local'),
      path.join(serverRoot, '.env.test'),
      path.join(serverRoot, '.env'),
      path.join(repoRoot, '.env.test.local'),
      path.join(repoRoot, '.env.test'),
      path.join(repoRoot, '.env')
    ]
  : [
      path.join(serverRoot, '.env.local'),
      path.join(serverRoot, '.env'),
      path.join(repoRoot, '.env.local'),
      path.join(repoRoot, '.env')
    ];

for (const filePath of envFileCandidates) {
  if (fs.existsSync(filePath)) {
    dotenv.config({ path: filePath, override: false });
  }
}

export function deriveUnpooledDatabaseUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('-pooler.')) {
      parsed.hostname = parsed.hostname.replace(/-pooler\./, '.');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

if (process.env.DATABASE_URL?.trim() && !process.env.DATABASE_URL_UNPOOLED?.trim()) {
  process.env.DATABASE_URL_UNPOOLED = deriveUnpooledDatabaseUrl(process.env.DATABASE_URL.trim());
}

const nodeEnv = isRunningTests ? 'test' : process.env.NODE_ENV || 'development';
const isDev = nodeEnv === 'development';
const isTest = nodeEnv === 'test';
const isProd = nodeEnv === 'production';

// Known insecure / previously committed secrets that MUST be rejected
const KNOWN_INSECURE_SECRETS = new Set([
  'c8f8b656b2674e3da8f831fbb143cb8d298f6d63eefba760368fa9fbb61014e7',
  'default_super_secret_jwt_key_pdtechno_enterprise_2026',
  'e1f0e2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1',
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  'PdTechno@Admin2026!',
  'Admin@PDTechno#2026'
]);

export function redactDatabaseUrl(rawUrl: string): string {
  if (!rawUrl) return '[UNSET]';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.password) parsed.password = '****';
    if (parsed.username) parsed.username = '****';
    return parsed.toString();
  } catch {
    return '[REDACTED_DATABASE_URL]';
  }
}

export function isValidBase64Key32(val: string): boolean {
  const trimmed = val.trim();
  if (!/^[A-Za-z0-9+/]{43}=$|^[A-Za-z0-9+/]{44}$/.test(trimmed)) return false;
  return Buffer.from(trimmed, 'base64').length === 32;
}

function checkNotKnownInsecure(val: string, name: string): void {
  if (KNOWN_INSECURE_SECRETS.has(val)) {
    console.error(
      `\n\x1b[31m[FATAL SECURITY ERROR] Known compromised default secret detected for ${name}!\n` +
        `Previously committed constants are strictly rejected. Set a fresh random value in .env.\x1b[0m\n`
    );
    process.exit(1);
  }
}

// Development / Test dynamic secret generation with clear warning
function resolveDevSecret(
  envVar: string | undefined,
  name: string,
  generator: () => string,
  requiredInProd = true
): string {
  if (envVar && envVar.trim().length > 0) {
    if (!isTest) {
      checkNotKnownInsecure(envVar.trim(), name);
    }
    return envVar.trim();
  }

  if (isDev) {
    const generated = generator();
    console.warn(
      `\n\x1b[33m================================================================================\n` +
        `[SECURITY WARNING] ${name} was not provided in .env!\n` +
        `  A temporary random secret was generated for this session.\n` +
        `  Sessions and encrypted records will NOT persist across restarts.\n` +
        `================================================================================\x1b[0m\n`
    );
    return generated;
  }

  if (isTest || !requiredInProd) {
    return generator();
  }

  return '';
}

const resolvedJwtSecret = resolveDevSecret(process.env.JWT_SECRET, 'JWT_SECRET', () =>
  crypto.randomBytes(32).toString('hex')
);

const resolvedSmsGatewayKey = resolveDevSecret(
  process.env.SMS_GATEWAY_ENCRYPTION_KEY,
  'SMS_GATEWAY_ENCRYPTION_KEY',
  () => crypto.randomBytes(32).toString('base64'),
  true
);

const resolvedAdminPassword = resolveDevSecret(
  process.env.ADMIN_INITIAL_PASSWORD,
  'ADMIN_INITIAL_PASSWORD',
  () => `DevAdmin_${crypto.randomBytes(8).toString('hex')}!`,
  false
);

const resolvedWebhookSecret = resolveDevSecret(
  process.env.SMS_GATEWAY_WEBHOOK_SECRET,
  'SMS_GATEWAY_WEBHOOK_SECRET',
  () => crypto.randomBytes(32).toString('hex'),
  false
);

const envSchema = z.object({
  PORT: z
    .string()
    .default('4000')
    .transform((v) => parseInt(v, 10))
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 65535, 'PORT must be a valid TCP port'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  CLIENT_URL: z.string().default(isProd ? '' : 'http://localhost:5173'),
  CORS_ALLOWED_ORIGINS: z.string().optional().default(''),
  DATABASE_URL: z
    .string()
    .default('postgresql://postgres:postgres@localhost:5432/maygam_sms_gateway?schema=public'),
  DATABASE_URL_UNPOOLED: z
    .string()
    .optional()
    .default(''),
  ALLOW_MEMORY_DB: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),
  TRUST_PROXY: z.string().default('1'),
  ALLOW_BEARER_AUTH: z
    .string()
    .default(isTest ? 'true' : 'false')
    .transform((v) => v.toLowerCase() === 'true'),
  JWT_SECRET: z
    .string({ required_error: 'JWT_SECRET is required.' })
    .min(32, 'JWT_SECRET must be at least 32 characters long'),
  SMS_GATEWAY_ENCRYPTION_KEY: z
    .string({ required_error: 'SMS_GATEWAY_ENCRYPTION_KEY is required (32-byte base64 key).' })
    .refine(isValidBase64Key32, 'SMS_GATEWAY_ENCRYPTION_KEY must be a valid 32-byte base64 string'),
  SMS_GATEWAY_WEBHOOK_SECRET: z
    .string()
    .min(16, 'SMS_GATEWAY_WEBHOOK_SECRET must be at least 16 characters long'),
  SMS_GATEWAY_SWEEP_INTERVAL_MS: z
    .string()
    .default(isTest ? '0' : '30000')
    .transform((v) => {
      const parsed = parseInt(v, 10);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 30000;
    }),
  SMS_GATEWAY_LEASE_SECONDS: z
    .string()
    .default('90')
    .transform((v) => {
      const parsed = parseInt(v, 10);
      return Number.isFinite(parsed) ? Math.min(300, Math.max(30, parsed)) : 90;
    }),
  SMS_GATEWAY_DEFAULT_TTL_SECONDS: z
    .string()
    .default('300')
    .transform((v) => {
      const parsed = parseInt(v, 10);
      return Number.isFinite(parsed) ? Math.min(600, Math.max(30, parsed)) : 300;
    }),
  SMS_GATEWAY_MAX_TTL_SECONDS: z
    .string()
    .default('3600')
    .transform((v) => {
      const parsed = parseInt(v, 10);
      return Number.isFinite(parsed) ? Math.min(86400, Math.max(60, parsed)) : 3600;
    }),
  ADMIN_EMAIL: z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? undefined : v.trim()) : v),
    z.string().email().default('admin@sms-gateway.local')
  ),
  ADMIN_INITIAL_PASSWORD: z
    .string()
    .min(8, 'ADMIN_INITIAL_PASSWORD must be at least 8 characters long')
});

const rawValues = {
  ...process.env,
  NODE_ENV: nodeEnv,
  JWT_SECRET: resolvedJwtSecret,
  SMS_GATEWAY_ENCRYPTION_KEY: resolvedSmsGatewayKey,
  SMS_GATEWAY_WEBHOOK_SECRET: resolvedWebhookSecret,
  ADMIN_INITIAL_PASSWORD: resolvedAdminPassword
};

const parsed = envSchema.safeParse(rawValues);

if (!parsed.success) {
  console.error('\n\x1b[31m[FATAL ERROR] Invalid environment configuration:\x1b[0m');
  console.error(JSON.stringify(parsed.error.format(), null, 2));
  process.exit(1);
}

if (parsed.data.NODE_ENV === 'production') {
  if (parsed.data.ALLOW_MEMORY_DB) {
    console.error(
      '\n\x1b[31m[FATAL SECURITY ERROR] ALLOW_MEMORY_DB=true is strictly forbidden in production.\x1b[0m\n'
    );
    process.exit(1);
  }
  if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.trim()) {
    console.error('\n\x1b[31m[FATAL CONFIG ERROR] DATABASE_URL is required in production.\x1b[0m\n');
    process.exit(1);
  }
  checkNotKnownInsecure(parsed.data.JWT_SECRET, 'JWT_SECRET');
  checkNotKnownInsecure(parsed.data.SMS_GATEWAY_ENCRYPTION_KEY, 'SMS_GATEWAY_ENCRYPTION_KEY');
  checkNotKnownInsecure(parsed.data.ADMIN_INITIAL_PASSWORD, 'ADMIN_INITIAL_PASSWORD');
}

export const env = parsed.data;
