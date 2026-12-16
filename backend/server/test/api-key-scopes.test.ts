import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApiKeySchema } from '../src/modules/sms-gateway/sms-gateway.validation.js';

describe('API Key Scope Validation', () => {
  it('accepts canonical sms:write and full canonical scope list', () => {
    const singleWrite = createApiKeySchema.safeParse({
      name: 'OTP Sender Key',
      scopes: ['sms:write']
    });
    assert.equal(singleWrite.success, true);

    const fullScopes = createApiKeySchema.safeParse({
      name: 'Full Gateway Key',
      scopes: ['sms:write', 'sms:read', 'devices:read', 'webhooks:write']
    });
    assert.equal(fullScopes.success, true);
  });

  it('rejects deprecated/invalid sms:send scope without weakening validation', () => {
    const invalidScope = createApiKeySchema.safeParse({
      name: 'Invalid Scope Key',
      scopes: ['sms:send', 'sms:read']
    });
    assert.equal(invalidScope.success, false);
    if (!invalidScope.success) {
      const msg = invalidScope.error.errors[0]?.message || '';
      assert.match(msg, /sms:write/);
      assert.match(msg, /sms:send/);
    }
  });
});
