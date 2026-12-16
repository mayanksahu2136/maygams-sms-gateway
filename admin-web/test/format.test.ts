import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ApiError } from '../src/api.ts';
import { API_KEY_SCOPES } from '../src/types.ts';
import {
  formatDuration,
  formatStatusBadgeClass,
  normalizeDisplayStatus
} from '../src/utils/format.ts';

describe('Maygam Admin Web Utilities', () => {
  it('normalizes legacy and internal SMS statuses to clear Admin labels', () => {
    assert.equal(normalizeDisplayStatus('PENDING'), 'QUEUED');
    assert.equal(normalizeDisplayStatus('CLAIMED'), 'QUEUED');
    assert.equal(normalizeDisplayStatus('SUBMITTED'), 'SENT_TO_MODEM');
    assert.equal(normalizeDisplayStatus('DELIVERED'), 'DELIVERED');
    assert.equal(normalizeDisplayStatus('UNKNOWN'), 'UNKNOWN');
  });

  it('assigns semantic Theme B badge classes across states', () => {
    assert.equal(formatStatusBadgeClass('DELIVERED'), 'badge badge-green');
    assert.equal(formatStatusBadgeClass('ONLINE'), 'badge badge-green');
    assert.equal(formatStatusBadgeClass('SENT_TO_MODEM'), 'badge badge-blue');
    assert.equal(formatStatusBadgeClass('UNKNOWN'), 'badge badge-amber');
    assert.equal(formatStatusBadgeClass('FAILED'), 'badge badge-red');
    assert.equal(formatStatusBadgeClass('REVOKED'), 'badge badge-red');
  });

  it('formats durations cleanly', () => {
    assert.equal(formatDuration(45), '45s');
    assert.equal(formatDuration(125), '2m 5s');
    assert.equal(formatDuration(3665), '1h 1m');
  });

  it('constructs structured ApiError values', () => {
    const err = new ApiError(401, 'UNAUTHORIZED', 'Admin session required');
    assert.equal(err.status, 401);
    assert.equal(err.code, 'UNAUTHORIZED');
    assert.equal(err.message, 'Admin session required');
  });

  it('uses canonical API key scopes with sms:write and excludes stale sms:send', () => {
    assert.deepEqual([...API_KEY_SCOPES], [
      'sms:write',
      'sms:read',
      'devices:read',
      'webhooks:write'
    ]);
    assert.equal(API_KEY_SCOPES.includes('sms:write'), true);
    assert.equal((API_KEY_SCOPES as readonly string[]).includes('sms:send'), false);

    const apiKeysPageSource = fs.readFileSync(
      path.resolve(import.meta.dirname, '..', 'src', 'pages', 'ApiKeysPage.tsx'),
      'utf8'
    );
    assert.equal(apiKeysPageSource.includes('API_KEY_SCOPES'), true);
    assert.equal(apiKeysPageSource.includes('sms:send'), false);
  });
});
