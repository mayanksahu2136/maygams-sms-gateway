import type {
  AdminUser,
  AnalyticsResponse,
  ApiClientItem,
  ApiKeyItem,
  ApiKeyScope,
  AuditLogItem,
  GatewayDevice,
  GatewayStats,
  PairingCodeItem,
  SmsJobItem,
  SystemConfigSummary,
  WebhookDeliveryItem,
  WebhookItem
} from './types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers
  });

  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const code = parsed?.error?.code || 'REQUEST_FAILED';
    const message = parsed?.error?.message || `HTTP ${res.status} error`;
    throw new ApiError(res.status, code, message);
  }

  return parsed as T;
}

export const adminApi = {
  async login(email: string, password: string): Promise<AdminUser> {
    const res = await requestJson<{ data: { user: AdminUser } }>('/api/v1/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    return res.data.user;
  },

  async me(): Promise<AdminUser> {
    const res = await requestJson<{ data: { user: AdminUser } }>('/api/v1/auth/admin/me');
    return res.data.user;
  },

  async logout(): Promise<void> {
    await requestJson('/api/v1/auth/admin/logout', { method: 'POST' });
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await requestJson('/api/v1/auth/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
  },

  getStats(): Promise<GatewayStats> {
    return requestJson<GatewayStats>('/api/v1/admin/sms-gateway/stats');
  },

  getAnalytics(days = 14): Promise<AnalyticsResponse> {
    return requestJson<AnalyticsResponse>(`/api/v1/admin/sms-gateway/analytics?days=${days}`);
  },

  getSystemConfig(): Promise<{ config: SystemConfigSummary }> {
    return requestJson<{ config: SystemConfigSummary }>('/api/v1/admin/sms-gateway/system-config');
  },

  getDevices(): Promise<{ devices: GatewayDevice[] }> {
    return requestJson<{ devices: GatewayDevice[] }>('/api/v1/admin/sms-gateway/devices');
  },

  revokeDevice(id: string): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/api/v1/admin/sms-gateway/devices/${id}/revoke`, {
      method: 'POST'
    });
  },

  rotateDeviceCredential(id: string): Promise<{ deviceId: string; deviceToken: string }> {
    return requestJson<{ deviceId: string; deviceToken: string }>(
      `/api/v1/admin/sms-gateway/devices/${id}/rotate`,
      { method: 'POST' }
    );
  },

  getPairingCodes(limit = 30): Promise<{ pairingCodes: PairingCodeItem[] }> {
    return requestJson<{ pairingCodes: PairingCodeItem[] }>(
      `/api/v1/admin/sms-gateway/pairing-codes?limit=${limit}`
    );
  },

  createPairingCode(payload: { label?: string; ttlMinutes?: number }): Promise<{
    pairingCode: string;
    expiresAt: string;
  }> {
    return requestJson('/api/v1/admin/sms-gateway/pairing-codes', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  approvePairingCode(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/v1/admin/sms-gateway/pairing-codes/${id}/approve`, { method: 'POST' });
  },

  revokePairingCode(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/v1/admin/sms-gateway/pairing-codes/${id}/revoke`, { method: 'POST' });
  },

  getJobs(params: {
    limit?: number;
    offset?: number;
    status?: string;
    search?: string;
    clientId?: string;
  } = {}): Promise<{ jobs: SmsJobItem[]; total: number; limit: number; offset: number }> {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    if (params.status) qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    if (params.clientId) qs.set('clientId', params.clientId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson(`/api/v1/admin/sms-gateway/jobs${suffix}`);
  },

  cancelJob(jobId: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/v1/admin/sms-gateway/jobs/${jobId}/cancel`, { method: 'POST' });
  },

  runSweep(): Promise<{ summary: Record<string, number> }> {
    return requestJson('/api/v1/admin/sms-gateway/sweep', { method: 'POST' });
  },

  getClients(): Promise<{ clients: ApiClientItem[] }> {
    return requestJson('/api/v1/admin/sms-gateway/clients');
  },

  createClient(payload: {
    name: string;
    description?: string;
    contactEmail?: string;
    dailyQuota?: number;
    monthlyQuota?: number;
    rateLimitPerMin?: number;
  }): Promise<{ client: ApiClientItem }> {
    return requestJson('/api/v1/admin/sms-gateway/clients', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  updateClient(
    id: string,
    payload: {
      status?: 'ACTIVE' | 'SUSPENDED';
      dailyQuota?: number;
      monthlyQuota?: number;
      rateLimitPerMin?: number;
    }
  ): Promise<{ client: ApiClientItem }> {
    return requestJson(`/api/v1/admin/sms-gateway/clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
  },

  getApiKeys(): Promise<{ keys: ApiKeyItem[] }> {
    return requestJson('/api/v1/admin/sms-gateway/api-keys');
  },

  createApiKey(payload: {
    name: string;
    clientId?: string;
    scopes: ApiKeyScope[];
    rateLimitPerMin?: number;
    dailyQuota?: number;
    monthlyQuota?: number;
    expiresInDays?: number;
  }): Promise<{ apiKey: string; record: ApiKeyItem }> {
    return requestJson('/api/v1/admin/sms-gateway/api-keys', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  revokeApiKey(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/v1/admin/sms-gateway/api-keys/${id}/revoke`, { method: 'POST' });
  },

  getWebhooks(): Promise<{ webhooks: WebhookItem[] }> {
    return requestJson('/api/v1/admin/sms-gateway/webhooks');
  },

  createWebhook(payload: {
    name: string;
    url: string;
    clientId?: string;
    secret?: string;
    events: string[];
    isActive?: boolean;
  }): Promise<{ webhook: WebhookItem }> {
    return requestJson('/api/v1/admin/sms-gateway/webhooks', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  updateWebhook(
    id: string,
    payload: { isActive?: boolean; name?: string; url?: string; events?: string[] }
  ): Promise<{ webhook: WebhookItem }> {
    return requestJson(`/api/v1/admin/sms-gateway/webhooks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
  },

  deleteWebhook(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/v1/admin/sms-gateway/webhooks/${id}`, { method: 'DELETE' });
  },

  getWebhookDeliveries(limit = 50): Promise<{ deliveries: WebhookDeliveryItem[] }> {
    return requestJson(`/api/v1/admin/sms-gateway/webhooks/deliveries?limit=${limit}`);
  },

  getAuditLogs(limit = 100, action?: string): Promise<{ logs: AuditLogItem[] }> {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (action) qs.set('action', action);
    return requestJson(`/api/v1/admin/sms-gateway/audit-logs?${qs.toString()}`);
  }
};
