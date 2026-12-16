export type AdminPageId =
  | 'overview'
  | 'devices'
  | 'messages'
  | 'queue'
  | 'clients'
  | 'api-keys'
  | 'webhooks'
  | 'analytics'
  | 'audit-logs'
  | 'profile'
  | 'settings';

export const API_KEY_SCOPES = [
  'sms:write',
  'sms:read',
  'devices:read',
  'webhooks:write'
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  mustChangePassword: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
}

export interface GatewayStats {
  devices: {
    active: number;
    online: number;
    offline: number;
    simAvailable: number;
  };
  apiKeys: {
    active: number;
  };
  clients: {
    active: number;
  };
  pendingPairingApprovals: number;
  summary: {
    smsToday: number;
    smsThisMonth: number;
    successfulSms: number;
    deliveredSms: number;
    failedSms: number;
    unknownSms: number;
    queuedSms: number;
    apiRequestsToday: number;
    apiRequestsMonth: number;
  };
  jobsByStatus: Record<string, number>;
}

export interface AnalyticsResponse extends GatewayStats {
  dailySeries: Array<{
    date: string;
    total: number;
    sent: number;
    delivered: number;
    failed: number;
    apiRequests: number;
  }>;
}

export interface PairingCodeItem {
  id: string;
  mode: string;
  status: string;
  effectiveStatus: string;
  userCode: string | null;
  requestedDeviceName: string | null;
  manufacturer: string | null;
  model: string | null;
  androidVersion: string | null;
  appVersion: string | null;
  label: string | null;
  usedByDeviceId: string | null;
  approvedAt: string | null;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface GatewayDevice {
  id: string;
  name: string;
  status: string;
  appVersion: string | null;
  manufacturer: string | null;
  model: string | null;
  androidVersion: string | null;
  simAvailable: boolean;
  selectedSimSlot: number | null;
  simInfoJson: string | null;
  lastError: string | null;
  lastSeenAt: string | null;
  lastHeartbeatAt: string | null;
  lastSyncAt: string | null;
  credentialRotatedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
  isOnline: boolean;
}

export interface SmsJobEventItem {
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  actorType: string;
  createdAt: string;
}

export interface SmsJobItem {
  id: string;
  purpose: string;
  toNumber: string;
  status: string;
  publicStatus: string;
  reason: string | null;
  senderLabel: string | null;
  segmentCount: number;
  simSlotUsed: number | null;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  sentToModemAt: string | null;
  submittedAt: string | null;
  deliveredAt: string | null;
  completedAt: string | null;
  deviceId: string | null;
  clientId: string | null;
  apiKeyId: string | null;
  device: { id: string; name: string } | null;
  client: { id: string; name: string } | null;
  events: SmsJobEventItem[];
}

export interface ApiClientItem {
  id: string;
  name: string;
  description: string | null;
  contactEmail: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  dailyQuota: number;
  monthlyQuota: number;
  rateLimitPerMin: number;
  createdAt: string;
  _count?: {
    apiKeys: number;
    webhooks: number;
    jobs: number;
  };
}

export interface ApiKeyItem {
  id: string;
  clientId: string | null;
  client: { id: string; name: string; status: string } | null;
  name: string;
  keyPrefix: string;
  scopes: string[];
  status: string;
  rateLimitPerMin: number | null;
  dailyQuota: number | null;
  monthlyQuota: number | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface WebhookItem {
  id: string;
  clientId: string | null;
  client: { id: string; name: string } | null;
  name: string;
  url: string;
  secretHint: string | null;
  events: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { deliveries: number };
}

export interface WebhookDeliveryItem {
  id: string;
  webhookId: string;
  webhook?: { id: string; name: string };
  jobId: string | null;
  event: string;
  targetUrl: string;
  status: string;
  httpStatus: number | null;
  attempts: number;
  lastError: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  details: string | null;
  ipAddress: string | null;
  createdAt: string;
  admin?: {
    id: string;
    name: string;
    email: string;
  } | null;
}

export interface SystemConfigSummary {
  service: string;
  nodeEnv: string;
  uptimeSeconds: number;
  database: string;
  encryption: string;
  sweepIntervalMs: number;
  leaseSeconds: number;
  defaultTtlSeconds: number;
  maxTtlSeconds: number;
  allowBearerAuth: boolean;
}
