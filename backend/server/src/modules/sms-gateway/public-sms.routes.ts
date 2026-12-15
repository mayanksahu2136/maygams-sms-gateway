import { Router, Response } from 'express';
import {
  GatewayRequest,
  handleGatewayError,
  producerLimiter,
  requireApiKey,
  sendGatewayError
} from './sms-gateway.routes.js';
import {
  IDEMPOTENCY_KEY_REGEX,
  createWebhookSchema,
  publicSmsSendSchema
} from './sms-gateway.validation.js';
import {
  createSmsJob,
  getSmsJobForProducer,
  listPublicDevicesForClient,
  listSmsJobsForProducer,
  toPublicSmsStatus
} from './sms-gateway.service.js';
import {
  createWebhookConfig,
  deleteWebhookConfig,
  listWebhookConfigs
} from './sms-gateway.admin.service.js';

export const publicSmsRouter = Router();

/**
 * POST /api/v1/sms/send
 * Authorization: Bearer <MAYGAM_API_KEY> (also supports X-API-Key)
 */
publicSmsRouter.post(
  '/sms/send',
  requireApiKey('sms:write'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    const headerIdem = req.headers['idempotency-key'];
    const rawHeaderIdem = Array.isArray(headerIdem) ? headerIdem[0] : headerIdem;
    if (rawHeaderIdem !== undefined && !IDEMPOTENCY_KEY_REGEX.test(rawHeaderIdem.trim())) {
      return sendGatewayError(
        res,
        400,
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key header format is invalid.'
      );
    }

    const parsed = publicSmsSendSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstErr = parsed.error.errors[0];
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        firstErr?.message || 'SMS request payload is invalid.',
        parsed.error.errors.map((e) => ({ field: e.path.join('.'), message: e.message }))
      );
    }

    const bodyIdem = parsed.data.idempotencyKey;
    if (rawHeaderIdem && bodyIdem && rawHeaderIdem.trim() !== bodyIdem.trim()) {
      return sendGatewayError(
        res,
        400,
        'INVALID_IDEMPOTENCY_KEY',
        'Idempotency-Key header does not match body idempotencyKey.'
      );
    }

    try {
      const apiKey = req.smsApiKey!;
      const messageText = parsed.data.message || parsed.data.body || '';
      const result = await createSmsJob({
        apiKeyId: apiKey.id,
        clientId: apiKey.clientId,
        to: parsed.data.to,
        body: messageText,
        purpose: parsed.data.purpose,
        sender: parsed.data.sender,
        ttlSeconds: parsed.data.ttlSeconds,
        idempotencyKey: rawHeaderIdem?.trim() || bodyIdem,
        targetDeviceId: parsed.data.targetDeviceId,
        callbackUrl: parsed.data.webhookUrl,
        enforceQuotas: {
          dailyQuota: apiKey.dailyQuota ?? apiKey.client?.dailyQuota ?? null,
          monthlyQuota: apiKey.monthlyQuota ?? apiKey.client?.monthlyQuota ?? null
        }
      });

      const job = result.job;
      return res.status(result.idempotent ? 200 : 201).json({
        success: true,
        job_id: job.jobId,
        status: toPublicSmsStatus(job.status),
        idempotent: result.idempotent,
        segment_count: job.segmentCount,
        to_masked: job.toMasked,
        expires_at: job.expiresAt,
        created_at: job.createdAt,
        ...(parsed.data.sender
          ? {
              sender_note:
                'Recorded as metadata only; carrier SIMs use the device phone number as the actual originator.'
            }
          : {})
      });
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'SMS_SEND_FAILED',
        'SMS request could not be queued.'
      );
    }
  }
);

/**
 * GET /api/v1/sms/status/:jobId
 */
publicSmsRouter.get(
  '/sms/status/:jobId',
  requireApiKey('sms:read'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const result = await getSmsJobForProducer(
        req.params.jobId,
        req.smsApiKey!.id,
        req.smsApiKey!.clientId
      );
      const j = result.job;
      return res.json({
        success: true,
        job_id: j.jobId,
        status: toPublicSmsStatus(j.status),
        internal_status: j.status,
        to_masked: j.toMasked,
        segment_count: j.segmentCount,
        attempts: j.attempts,
        device_id: j.deviceId,
        reason: j.reason,
        created_at: j.createdAt,
        sent_to_modem_at: j.sentToModemAt,
        delivered_at: j.deliveredAt,
        completed_at: j.completedAt,
        events: j.events
      });
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'SMS_STATUS_FAILED',
        'Could not retrieve SMS status.'
      );
    }
  }
);

/**
 * GET /api/v1/sms/history
 */
publicSmsRouter.get(
  '/sms/history',
  requireApiKey('sms:read'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const page = Math.max(1, Number(req.query.page || 1) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25) || 25));
      const offset = (page - 1) * limit;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;

      const data = await listSmsJobsForProducer(req.smsApiKey!.id, {
        clientId: req.smsApiKey!.clientId,
        status,
        limit,
        offset
      });

      return res.json({
        success: true,
        items: data.jobs.map((j) => ({
          job_id: j.jobId,
          status: toPublicSmsStatus(j.status),
          to_masked: j.toMasked,
          purpose: j.purpose,
          segment_count: j.segmentCount,
          attempts: j.attempts,
          device_id: j.deviceId,
          reason: j.reason,
          created_at: j.createdAt,
          delivered_at: j.deliveredAt
        })),
        pagination: {
          page,
          limit,
          total: data.total,
          totalPages: Math.max(1, Math.ceil(data.total / limit))
        }
      });
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'SMS_HISTORY_FAILED',
        'Could not load SMS history.'
      );
    }
  }
);

/**
 * GET /api/v1/devices
 */
publicSmsRouter.get(
  '/devices',
  requireApiKey('devices:read'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const result = await listPublicDevicesForClient();
      return res.json({
        success: true,
        devices: result.devices
      });
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'DEVICES_FETCH_FAILED',
        'Could not list gateway devices.'
      );
    }
  }
);

/**
 * POST /api/v1/webhooks
 */
publicSmsRouter.post(
  '/webhooks',
  requireApiKey('webhooks:write'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    const parsed = createWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstErr = parsed.error.errors[0];
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        firstErr?.message || 'Webhook configuration is invalid.'
      );
    }
    try {
      const result = await createWebhookConfig({
        name: parsed.data.name,
        url: parsed.data.url,
        clientId: req.smsApiKey!.clientId ?? parsed.data.clientId,
        secret: parsed.data.secret,
        events: parsed.data.events,
        isActive: parsed.data.isActive
      });
      return res.status(201).json({
        success: true,
        webhook: result.webhook
      });
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'WEBHOOK_CREATE_FAILED',
        'Webhook could not be registered.'
      );
    }
  }
);

/**
 * GET /api/v1/webhooks
 */
publicSmsRouter.get(
  '/webhooks',
  requireApiKey('sms:read'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      if (!req.smsApiKey!.clientId) {
        return res.json({ success: true, webhooks: [] });
      }
      const result = await listWebhookConfigs(req.smsApiKey!.clientId);
      return res.json({ success: true, webhooks: result.webhooks });
    } catch (err) {
      return handleGatewayError(req, res, err, 'WEBHOOK_LIST_FAILED', 'Could not list webhooks.');
    }
  }
);

/**
 * DELETE /api/v1/webhooks/:id
 */
publicSmsRouter.delete(
  '/webhooks/:id',
  requireApiKey('webhooks:write'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const clientId = req.smsApiKey!.clientId;
      if (!clientId) {
        return sendGatewayError(
          res,
          403,
          'CLIENT_REQUIRED',
          'API key must belong to an API client to manage client webhooks.'
        );
      }
      await deleteWebhookConfig(req.params.id, clientId);
      return res.json({ success: true, ok: true });
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'WEBHOOK_DELETE_FAILED',
        'Webhook could not be deleted.'
      );
    }
  }
);
