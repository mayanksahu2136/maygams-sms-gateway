import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
import { apiRouter, handleHealthCheck, handleReadinessCheck } from './routes/index.js';
import { docsRouter, openApiSpec } from './routes/docs.routes.js';
import { standardLimiter } from './middlewares/rateLimiter.middleware.js';
import { csrfProtection } from './middlewares/csrf.middleware.js';
import { sendError } from './utils/response.js';
import {
  isDatabaseUnavailableError,
  sanitizeErrorForLog
} from './modules/sms-gateway/sms-gateway.crypto.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'res.headers["set-cookie"]'
    ],
    censor: '[REDACTED]'
  }
});

function parseTrustProxy(raw: string): number | boolean | string {
  const trimmed = (raw || '').trim().toLowerCase();
  if (trimmed === 'true') return true;
  if (trimmed === 'false' || trimmed === '') return false;
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  return raw;
}

const REQUEST_ID_REGEX = /^[A-Za-z0-9_.:-]{1,128}$/;

const httpLogger = pinoHttp({
  logger,
  autoLogging: env.NODE_ENV !== 'test',
  genReqId: (req) => (req as any).id || crypto.randomUUID(),
  customProps: (req) => ({ requestId: (req as any).id })
});

export const app = express();

app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

app.use((req: Request, res: Response, next: NextFunction) => {
  const incoming = req.headers['x-request-id'];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  const reqId =
    candidate && REQUEST_ID_REGEX.test(candidate.trim()) ? candidate.trim() : crypto.randomUUID();
  (req as any).id = reqId;
  res.setHeader('X-Request-Id', reqId);
  next();
});

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false
  })
);

app.use(compression());
app.use(httpLogger);

const configuredOrigins = [env.CLIENT_URL || '', env.CORS_ALLOWED_ORIGINS || '']
  .join(',')
  .split(',')
  .map((u) => u.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const defaultOrigins =
  env.NODE_ENV === 'production'
    ? []
    : ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5173', 'http://127.0.0.1:5173'];

const allowedOrigins = Array.from(new Set([...configuredOrigins, ...defaultOrigins]));

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-API-Key',
      'Idempotency-Key',
      'X-Request-Id',
      'X-Requested-With',
      'X-CSRF-Token'
    ],
    exposedHeaders: ['Retry-After', 'X-Request-Id']
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use(csrfProtection);

app.get('/health', handleHealthCheck);
app.get('/healthz', handleHealthCheck);
app.get('/ready', handleReadinessCheck);
app.get('/readyz', handleReadinessCheck);

app.use('/api/', (req: Request, res: Response, next: NextFunction) => {
  if (
    req.path.startsWith('/v1/sms-gateway') ||
    req.path.startsWith('/v1/sms/') ||
    req.path === '/v1/devices' ||
    req.path === '/v1/webhooks' ||
    req.path.startsWith('/v1/webhooks/') ||
    req.path === '/v1/health' ||
    req.path === '/v1/ready'
  ) {
    return next();
  }
  return standardLimiter(req, res, next);
});

app.get('/api/docs.json', (_req: Request, res: Response) => {
  res.json(openApiSpec);
});
app.get('/api/v1/docs.json', (_req: Request, res: Response) => {
  res.json(openApiSpec);
});

app.use('/api/docs', docsRouter);
app.use('/api/v1', apiRouter);

app.use('/api/*', (_req: Request, res: Response) => {
  sendError(res, 'NOT_FOUND', 'The requested API route was not found on this server', 404);
});

// Serve integrated Web Admin Panel SPA if built assets exist
const adminPublicDir = path.resolve(process.cwd(), 'public', 'admin');
const adminFallbackDir = path.resolve(process.cwd(), 'backend', 'server', 'public', 'admin');
const resolvedAdminDir = fs.existsSync(adminPublicDir)
  ? adminPublicDir
  : fs.existsSync(adminFallbackDir)
    ? adminFallbackDir
    : null;

if (resolvedAdminDir) {
  app.use(express.static(resolvedAdminDir));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (
      req.path.startsWith('/api') ||
      req.path === '/health' ||
      req.path === '/healthz' ||
      req.path === '/ready' ||
      req.path === '/readyz'
    ) {
      return next();
    }
    return res.sendFile(path.join(resolvedAdminDir, 'index.html'));
  });
}

app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
    if (
      req.path.startsWith('/api/v1/sms-gateway') ||
      req.path.startsWith('/api/v1/sms') ||
      req.path.startsWith('/api/v1/webhooks')
    ) {
      res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' } });
      return;
    }
    sendError(res, 'INVALID_JSON', 'Malformed JSON request body', 400);
    return;
  }

  const requestId = (req as any).id;
  if (isDatabaseUnavailableError(err)) {
    console.error('[Global DB Unavailable]', {
      requestId,
      path: req.originalUrl,
      ...sanitizeErrorForLog(err)
    });
    res.setHeader('Retry-After', '5');
    sendError(
      res,
      'DATABASE_UNAVAILABLE',
      'Service temporarily unavailable. Please retry shortly.',
      503
    );
    return;
  }

  console.error('[Global Server Error]', {
    requestId,
    path: req.originalUrl,
    ...sanitizeErrorForLog(err)
  });

  const message =
    env.NODE_ENV === 'production'
      ? 'An unexpected server error occurred'
      : sanitizeErrorForLog(err).message;
  sendError(res, 'INTERNAL_SERVER_ERROR', message, 500);
});
