import { Router, Request, Response, NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../../config/env.js';
import { getClientIp } from '../../middlewares/rateLimiter.middleware.js';
import {
  SmsGatewayError,
  isDatabaseUnavailableError,
  sanitizeErrorForLog
} from './sms-gateway.crypto.js';
import {
  JOB_ID_REGEX,
  IDEMPOTENCY_KEY_REGEX,
  createSmsJobSchema,
  directConnectInitSchema,
  directConnectSessionSecretSchema,
  heartbeatSchema,
  jobResultSchema,
  pairDeviceSchema
} from './sms-gateway.validation.js';
import {
  AuthenticatedApiKey,
  AuthenticatedDevice,
  authenticateDeviceToken,
  authenticateProducerApiKey,
  cancelDirectConnectSession,
  cancelSmsJobForProducer,
  claimNextJob,
  completeDirectConnectSession,
  createDirectConnectSession,
  createSmsJob,
  enqueueSmsOtp,
  getSmsJobForProducer,
  listSmsJobsForProducer,
  pairDevice,
  recordDeviceHeartbeat,
  reportJobResult,
  revokeDevice
} from './sms-gateway.service.js';
import { encryptSmsBody } from './sms-gateway.crypto.js';

export const smsGatewayRouter = Router();

export type GatewayRequest = Request & {
  smsDevice?: AuthenticatedDevice;
  smsApiKey?: AuthenticatedApiKey;
};

export function sendGatewayError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown
) {
  return res.status(status).json({
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {})
    }
  });
}

export function handleGatewayError(
  req: Request,
  res: Response,
  err: unknown,
  fallbackCode: string,
  fallbackMessage: string
) {
  if (err instanceof SmsGatewayError) {
    return sendGatewayError(res, err.status, err.code, err.message, err.details);
  }
  const requestId = (req as any).id;
  if (isDatabaseUnavailableError(err)) {
    console.error('[SMS Gateway DB Unavailable]', {
      requestId,
      path: req.originalUrl,
      ...sanitizeErrorForLog(err)
    });
    res.setHeader('Retry-After', '5');
    return sendGatewayError(
      res,
      503,
      'DATABASE_UNAVAILABLE',
      'Service temporarily unavailable. Please retry shortly.'
    );
  }
  console.error('[SMS Gateway Error]', {
    requestId,
    path: req.originalUrl,
    ...sanitizeErrorForLog(err)
  });
  return sendGatewayError(res, 500, fallbackCode, fallbackMessage);
}

export function createGatewayLimiter(opts: {
  windowMs: number;
  limit: number | ((req: Request) => number);
  keyGenerator: (req: Request) => string;
}) {
  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    keyGenerator: opts.keyGenerator,
    skip: (req) => env.NODE_ENV === 'test' && !req.headers['x-test-rate-limit'],
    handler: (_req, res) => {
      if (!res.getHeader('Retry-After')) {
        res.setHeader('Retry-After', String(Math.ceil(opts.windowMs / 1000)));
      }
      sendGatewayError(
        res,
        429,
        'RATE_LIMIT_EXCEEDED',
        'Too many requests. Please retry after waiting.'
      );
    }
  });
}

const pairingLimiter = createGatewayLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  keyGenerator: (req) => `pair:${getClientIp(req)}`
});

const directConnectPollLimiter = createGatewayLimiter({
  windowMs: 60 * 1000,
  limit: 40,
  keyGenerator: (req) => `dc_poll:${getClientIp(req)}:${req.params.sessionId || ''}`
});

const heartbeatLimiter = createGatewayLimiter({
  windowMs: 60 * 1000,
  limit: 60,
  keyGenerator: (req) =>
    (req as GatewayRequest).smsDevice
      ? `dev_hb:${(req as GatewayRequest).smsDevice!.id}`
      : `ip:${getClientIp(req)}`
});

const pollLimiter = createGatewayLimiter({
  windowMs: 60 * 1000,
  limit: 120,
  keyGenerator: (req) =>
    (req as GatewayRequest).smsDevice
      ? `dev_poll:${(req as GatewayRequest).smsDevice!.id}`
      : `ip:${getClientIp(req)}`
});

const resultLimiter = createGatewayLimiter({
  windowMs: 60 * 1000,
  limit: 240,
  keyGenerator: (req) =>
    (req as GatewayRequest).smsDevice
      ? `dev_res:${(req as GatewayRequest).smsDevice!.id}`
      : `ip:${getClientIp(req)}`
});

export const producerLimiter = createGatewayLimiter({
  windowMs: 60 * 1000,
  limit: (req) => (req as GatewayRequest).smsApiKey?.rateLimitPerMin ?? 60,
  keyGenerator: (req) =>
    (req as GatewayRequest).smsApiKey
      ? `apikey:${(req as GatewayRequest).smsApiKey!.id}`
      : `ip:${getClientIp(req)}`
});

function authenticateDevice(req: GatewayRequest, res: Response, next: NextFunction): void {
  void (async () => {
    try {
      req.smsDevice = await authenticateDeviceToken(req.headers.authorization);
      next();
    } catch (err) {
      handleGatewayError(req, res, err, 'AUTH_FAILED', 'Device authentication failed.');
    }
  })();
}

export function requireApiKey(
  scope: 'sms:write' | 'sms:read' | 'devices:read' | 'webhooks:write'
) {
  return (req: GatewayRequest, res: Response, next: NextFunction): void => {
    void (async () => {
      try {
        req.smsApiKey = await authenticateProducerApiKey(req.headers, scope);
        next();
      } catch (err) {
        handleGatewayError(req, res, err, 'API_KEY_AUTH_FAILED', 'API key validation failed.');
      }
    })();
  };
}

// ---------------------------------------------------------------------------
// Android Direct Connect Pairing Session API (Two-step device authorization)
// ---------------------------------------------------------------------------

smsGatewayRouter.post('/pairing-sessions', pairingLimiter, async (req: Request, res: Response) => {
  const parsed = directConnectInitSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendGatewayError(res, 400, 'INVALID_BODY', 'Direct Connect request details are invalid.');
  }
  try {
    const result = await createDirectConnectSession(parsed.data);
    return res.status(201).json(result);
  } catch (err) {
    return handleGatewayError(
      req,
      res,
      err,
      'PAIRING_INIT_FAILED',
      'Direct Connect session could not be started.'
    );
  }
});

smsGatewayRouter.post(
  '/pairing-sessions/:sessionId/complete',
  directConnectPollLimiter,
  async (req: Request, res: Response) => {
    if (!JOB_ID_REGEX.test(req.params.sessionId)) {
      return sendGatewayError(res, 400, 'INVALID_SESSION_ID', 'Session ID is invalid.');
    }
    const parsed = directConnectSessionSecretSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(res, 400, 'INVALID_BODY', 'sessionSecret is required.');
    }
    try {
      const result = await completeDirectConnectSession(
        req.params.sessionId,
        parsed.data.sessionSecret
      );
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'PAIRING_COMPLETE_FAILED',
        'Could not complete pairing session.'
      );
    }
  }
);

smsGatewayRouter.post(
  '/pairing-sessions/:sessionId/cancel',
  async (req: Request, res: Response) => {
    if (!JOB_ID_REGEX.test(req.params.sessionId)) {
      return sendGatewayError(res, 400, 'INVALID_SESSION_ID', 'Session ID is invalid.');
    }
    const parsed = directConnectSessionSecretSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(res, 400, 'INVALID_BODY', 'sessionSecret is required.');
    }
    try {
      const result = await cancelDirectConnectSession(
        req.params.sessionId,
        parsed.data.sessionSecret
      );
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'PAIRING_CANCEL_FAILED',
        'Could not cancel pairing session.'
      );
    }
  }
);

// ---------------------------------------------------------------------------
// Android Device API (Matches android/maygam-sms-gateway/API_CONTRACT.md)
// ---------------------------------------------------------------------------

smsGatewayRouter.post('/devices/pair', pairingLimiter, async (req: Request, res: Response) => {
  const parsed = pairDeviceSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendGatewayError(res, 400, 'INVALID_BODY', 'Pairing details are invalid.');
  }
  try {
    const result = await pairDevice(parsed.data);
    return res.json(result);
  } catch (err) {
    return handleGatewayError(
      req,
      res,
      err,
      'PAIRING_FAILED',
      'Device pairing could not be completed.'
    );
  }
});

smsGatewayRouter.post(
  '/devices/heartbeat',
  authenticateDevice,
  heartbeatLimiter,
  async (req: GatewayRequest, res: Response) => {
    const parsed = heartbeatSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(res, 400, 'INVALID_BODY', 'Heartbeat details are invalid.');
    }
    try {
      const result = await recordDeviceHeartbeat(req.smsDevice!.id, parsed.data);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'HEARTBEAT_FAILED',
        'Heartbeat could not be recorded.'
      );
    }
  }
);

smsGatewayRouter.get(
  '/jobs/next',
  authenticateDevice,
  pollLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const result = await claimNextJob(req.smsDevice!);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'JOB_CLAIM_FAILED',
        'No job could be claimed right now.'
      );
    }
  }
);

smsGatewayRouter.post(
  '/jobs/:jobId/result',
  authenticateDevice,
  resultLimiter,
  async (req: GatewayRequest, res: Response) => {
    if (!JOB_ID_REGEX.test(req.params.jobId)) {
      return sendGatewayError(res, 400, 'INVALID_JOB_ID', 'Job ID is invalid.');
    }
    const parsed = jobResultSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendGatewayError(res, 400, 'INVALID_RESULT', 'Job result is invalid.');
    }
    try {
      const result = await reportJobResult(req.smsDevice!.id, req.params.jobId, parsed.data);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'RESULT_FAILED',
        'Job result could not be saved.'
      );
    }
  }
);

smsGatewayRouter.post(
  '/devices/revoke',
  authenticateDevice,
  async (req: GatewayRequest, res: Response) => {
    try {
      const result = await revokeDevice(req.smsDevice!.id, { actorType: 'DEVICE' });
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'REVOKE_FAILED',
        'Device revocation could not be completed.'
      );
    }
  }
);

// ---------------------------------------------------------------------------
// Internal / Legacy Producer API (/api/v1/sms-gateway/jobs*)
// ---------------------------------------------------------------------------

smsGatewayRouter.post(
  '/jobs',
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

    const parsed = createSmsJobSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstErr = parsed.error.errors[0];
      return sendGatewayError(
        res,
        400,
        'INVALID_BODY',
        firstErr?.message || 'SMS job payload is invalid.',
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
      const result = await createSmsJob({
        apiKeyId: apiKey.id,
        clientId: apiKey.clientId,
        to: parsed.data.to,
        body: parsed.data.body,
        purpose: parsed.data.purpose,
        sender: parsed.data.sender,
        ttlSeconds: parsed.data.ttlSeconds,
        expiresAt: parsed.data.expiresAt,
        idempotencyKey: rawHeaderIdem?.trim() || bodyIdem,
        maxAttempts: parsed.data.maxAttempts,
        targetDeviceId: parsed.data.targetDeviceId,
        callbackUrl: parsed.data.callbackUrl,
        enforceQuotas: {
          dailyQuota: apiKey.dailyQuota ?? apiKey.client?.dailyQuota ?? null,
          monthlyQuota: apiKey.monthlyQuota ?? apiKey.client?.monthlyQuota ?? null
        }
      });
      return res.status(result.idempotent ? 200 : 201).json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'JOB_CREATE_FAILED',
        'SMS job could not be created.'
      );
    }
  }
);

smsGatewayRouter.get(
  '/jobs',
  requireApiKey('sms:read'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : 30;
      const offset = req.query.offset ? Number(req.query.offset) : 0;
      const result = await listSmsJobsForProducer(req.smsApiKey!.id, {
        clientId: req.smsApiKey!.clientId,
        status,
        limit: Number.isFinite(limit) ? limit : 30,
        offset: Number.isFinite(offset) ? offset : 0
      });
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'JOB_LIST_FAILED', 'Could not list SMS jobs.');
    }
  }
);

smsGatewayRouter.get(
  '/jobs/:jobId',
  requireApiKey('sms:read'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const result = await getSmsJobForProducer(
        req.params.jobId,
        req.smsApiKey!.id,
        req.smsApiKey!.clientId
      );
      return res.json(result);
    } catch (err) {
      return handleGatewayError(
        req,
        res,
        err,
        'JOB_FETCH_FAILED',
        'Could not load SMS job status.'
      );
    }
  }
);

smsGatewayRouter.post(
  '/jobs/:jobId/cancel',
  requireApiKey('sms:write'),
  producerLimiter,
  async (req: GatewayRequest, res: Response) => {
    try {
      const result = await cancelSmsJobForProducer(req.params.jobId, req.smsApiKey!.id);
      return res.json(result);
    } catch (err) {
      return handleGatewayError(req, res, err, 'JOB_CANCEL_FAILED', 'Could not cancel SMS job.');
    }
  }
);

export { enqueueSmsOtp, encryptSmsBody as encryptSmsGatewayBody };
