import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const serverRoot = path.resolve(__dirname, '..');
export const repoRoot = path.resolve(serverRoot, '..', '..');

/**
 * Derives a direct (unpooled) Postgres connection URL from a pooled Neon URL
 * when DATABASE_URL_UNPOOLED is not explicitly supplied.
 */
export function deriveUnpooledDatabaseUrl(rawUrl) {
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

/**
 * Loads .env files in priority order without overriding already-set process.env keys.
 */
export function loadServerEnvFiles({ isTest = process.env.NODE_ENV === 'test' } = {}) {
  const candidates = isTest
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

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

/**
 * Ensures DATABASE_URL and DATABASE_URL_UNPOOLED are populated cleanly for Prisma CLI calls.
 */
export function ensurePrismaEnv({ allowBuildPlaceholder = false } = {}) {
  loadServerEnvFiles();

  const currentUrl = process.env.DATABASE_URL?.trim();
  const currentUnpooled = process.env.DATABASE_URL_UNPOOLED?.trim();

  if (currentUrl && !currentUnpooled) {
    process.env.DATABASE_URL_UNPOOLED = deriveUnpooledDatabaseUrl(currentUrl);
  }

  if (allowBuildPlaceholder) {
    if (!process.env.DATABASE_URL?.trim()) {
      process.env.DATABASE_URL =
        'postgresql://build:build@localhost:5432/maygam_sms_gateway?schema=public';
    }
    if (!process.env.DATABASE_URL_UNPOOLED?.trim()) {
      process.env.DATABASE_URL_UNPOOLED = deriveUnpooledDatabaseUrl(process.env.DATABASE_URL);
    }
  }
}
