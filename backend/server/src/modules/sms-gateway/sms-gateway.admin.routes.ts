import { Router, Request, Response } from 'express';
import { requireRole } from '../../middlewares/auth.middleware.js';
import { handleGatewayError, sendGatewayError } from './sms-gateway.routes.js';
import {
  createApiKeySchema,
  createClientSchema,
  createPairingCodeSchema,
  createWebhookSchema,
  updateClientSchema,
  updateWebhookSchema
} from './sms-gateway.validation.js';
import {
  approvePairingCode,
  createPairingCode,
  createProducerApiKey,
  listProducerApiKeys,
  revokeDevice,
  revokePairingCode,
  revokeProducerApiKey,
  rotateDeviceCredential,
  sweepSmsJobs
} from './sms-gateway.service.js';
import {
  cancelJobForAdmin,
  createApiClient,
  createWebhookConfig,
  deleteWebhookConfig,
  getDeviceDetailsForAdmin,
  getGatewayAnalyticsForAdmin,
  getGatewayStatsForAdmin,
  getSystemHealthSummary,
  listApiClients,
  listAuditLogsForAdmin,
  listDevicesForAdmin,
  listJobsForAdmin,
  listPairingCodesForAdmin,
  listWebhookConfigs,
  listWebhookDeliveries,
  updateApiClient,
  updateWebhookConfig
} from './sms-gateway.admin.service.js';

export const smsGatewayAdminRouter = Router();

// Pairing codes & Direct Connect approvals
smsGatewayAdminRouter.post(
  '/pairing-codes',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    const parsed = createPairingCodeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendGatewayError(res, 400, 'INVALID_BODY', 'Pairing code request is invalid.');
    }
    try {
      const result = await createPairingCode({
        label: parsed.data.label,
        ttlMinutes: parsed.data.ttlMinutes,
        adminId: req.admin?.id
      });
      return res.status(201).json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'PAIRING_CODE_CREATE_FAILED',
        'Could not create pairing code.'
      );
    }
  }
);

smsGatewayAdminRouter.get(
  '/pairing-codes',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const limit = Number(req.query.limit || 30);
      const result = await listPairingCodesForAdmin(limit);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'PAIRING_CODES_FETCH_FAILED',
        'Could not load pairing sessions.'
      );
    }
  }
);

smsGatewayAdminRouter.post(
  '/pairing-codes/:id/approve',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const result = await approvePairingCode(req.params.id, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'PAIRING_APPROVE_FAILED',
        'Could not approve pairing session.'
      );
    }
  }
);

smsGatewayAdminRouter.post(
  '/pairing-codes/:id/revoke',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const result = await revokePairingCode(req.params.id, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'PAIRING_REVOKE_FAILED',
        'Could not revoke pairing session.'
      );
    }
  }
);

// Devices
smsGatewayAdminRouter.get(
  '/devices',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const result = await listDevicesForAdmin();
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'DEVICES_FETCH_FAILED',
        'Could not load SMS gateway devices.'
      );
    }
  }
);

smsGatewayAdminRouter.get(
  '/devices/:id',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const result = await getDeviceDetailsForAdmin(req.params.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'DEVICE_FETCH_FAILED', 'Could not load device.');
    }
  }
);

smsGatewayAdminRouter.post(
  '/devices/:id/revoke',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const result = await revokeDevice(req.params.id, {
        actorType: 'ADMIN',
        adminId: req.admin?.id
      });
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'DEVICE_REVOKE_FAILED',
        'Could not revoke device.'
      );
    }
  }
);

smsGatewayAdminRouter.post(
  '/devices/:id/rotate',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const result = await rotateDeviceCredential(req.params.id, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'DEVICE_ROTATE_FAILED',
        'Could not rotate device credential.'
      );
    }
  }
);

// Jobs & Queue
smsGatewayAdminRouter.get(
  '/jobs',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 30;
      const offset = req.query.offset ? Number(req.query.offset) : 0;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : undefined;
      const result = await listJobsForAdmin({ limit, offset, status, search, clientId });
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'JOBS_FETCH_FAILED',
        'Could not load SMS gateway jobs.'
      );
    }
  }
);

smsGatewayAdminRouter.post(
  '/jobs/:jobId/cancel',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const result = await cancelJobForAdmin(req.params.jobId, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'JOB_CANCEL_FAILED', 'Could not cancel SMS job.');
    }
  }
);

smsGatewayAdminRouter.post(
  '/sweep',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const summary = await sweepSmsJobs();
      return res.json({ summary });
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'SWEEP_FAILED',
        'Could not run lease/expiry sweep.'
      );
    }
  }
);

// Stats & Analytics
smsGatewayAdminRouter.get(
  '/stats',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const result = await getGatewayStatsForAdmin();
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'STATS_FETCH_FAILED',
        'Could not load SMS gateway statistics.'
      );
    }
  }
);

smsGatewayAdminRouter.get(
  '/analytics',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const days = req.query.days ? Number(req.query.days) : 14;
      const result = await getGatewayAnalyticsForAdmin(days);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'ANALYTICS_FETCH_FAILED',
        'Could not load gateway analytics.'
      );
    }
  }
);

// API Clients
smsGatewayAdminRouter.get(
  '/clients',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const result = await listApiClients();
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'CLIENTS_FETCH_FAILED', 'Could not load API clients.');
    }
  }
);

smsGatewayAdminRouter.post(
  '/clients',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    const parsed = createClientSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        parsed.error.errors[0]?.message || 'Client details are invalid.'
      );
    }
    try {
      const result = await createApiClient({ ...parsed.data, adminId: req.admin?.id });
      return res.status(201).json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'CLIENT_CREATE_FAILED', 'Could not create API client.');
    }
  }
);

smsGatewayAdminRouter.patch(
  '/clients/:id',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    const parsed = updateClientSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        parsed.error.errors[0]?.message || 'Client update is invalid.'
      );
    }
    try {
      const result = await updateApiClient(req.params.id, parsed.data, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'CLIENT_UPDATE_FAILED', 'Could not update API client.');
    }
  }
);

// API Keys
smsGatewayAdminRouter.post(
  '/api-keys',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    const parsed = createApiKeySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        parsed.error.errors[0]?.message || 'API key details are invalid.'
      );
    }
    try {
      const result = await createProducerApiKey({
        ...parsed.data,
        adminId: req.admin?.id
      });
      return res.status(201).json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'API_KEY_CREATE_FAILED',
        'Could not create API key.'
      );
    }
  }
);

smsGatewayAdminRouter.get(
  '/api-keys',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const result = await listProducerApiKeys();
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'API_KEY_LIST_FAILED',
        'Could not load API keys.'
      );
    }
  }
);

smsGatewayAdminRouter.post(
  '/api-keys/:id/revoke',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const result = await revokeProducerApiKey(req.params.id, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'API_KEY_REVOKE_FAILED',
        'Could not revoke API key.'
      );
    }
  }
);

// Webhooks & Delivery History
smsGatewayAdminRouter.get(
  '/webhooks',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : undefined;
      const result = await listWebhookConfigs(clientId);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'WEBHOOK_LIST_FAILED', 'Could not load webhooks.');
    }
  }
);

smsGatewayAdminRouter.post(
  '/webhooks',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    const parsed = createWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        parsed.error.errors[0]?.message || 'Webhook configuration is invalid.'
      );
    }
    try {
      const result = await createWebhookConfig({ ...parsed.data, adminId: req.admin?.id });
      return res.status(201).json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'WEBHOOK_CREATE_FAILED', 'Could not create webhook.');
    }
  }
);

smsGatewayAdminRouter.patch(
  '/webhooks/:id',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    const parsed = updateWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        parsed.error.errors[0]?.message || 'Webhook update is invalid.'
      );
    }
    try {
      const result = await updateWebhookConfig(req.params.id, parsed.data, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'WEBHOOK_UPDATE_FAILED', 'Could not update webhook.');
    }
  }
);

smsGatewayAdminRouter.delete(
  '/webhooks/:id',
  requireRole(['OWNER']),
  async (req: Request, res: Response) => {
    try {
      const result = await deleteWebhookConfig(req.params.id, undefined, req.admin?.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'WEBHOOK_DELETE_FAILED', 'Could not delete webhook.');
    }
  }
);

smsGatewayAdminRouter.get(
  '/webhooks/deliveries',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const result = await listWebhookDeliveries(limit);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'WEBHOOK_DELIVERIES_FAILED',
        'Could not load webhook deliveries.'
      );
    }
  }
);

// Audit logs & safe system config
smsGatewayAdminRouter.get(
  '/audit-logs',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 100;
      const action = typeof req.query.action === 'string' && req.query.action ? req.query.action : undefined;
      const result = await listAuditLogsForAdmin(limit, action);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'AUDIT_FETCH_FAILED', 'Could not load audit logs.');
    }
  }
);

smsGatewayAdminRouter.get(
  '/system-config',
  requireRole(['OWNER', 'SUPPORT']),
  async (req: Request, res: Response) => {
    try {
      const config = await getSystemHealthSummary();
      return res.json({ config });
    } catch (err) {
      return handleGatewayError(req, res, err, 'CONFIG_FETCH_FAILED', 'Could not load system status.');
    }
  }
);
