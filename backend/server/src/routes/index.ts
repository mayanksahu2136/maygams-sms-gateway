import { Router, Request, Response } from 'express';
import { env } from '../config/env.js';
import { smsGatewayRouter } from '../modules/sms-gateway/sms-gateway.routes.js';
import { publicSmsRouter } from '../modules/sms-gateway/public-sms.routes.js';
import { smsGatewayAdminRouter } from '../modules/sms-gateway/sms-gateway.admin.routes.js';
import { getSmsGatewayEncryptionKey } from '../modules/sms-gateway/sms-gateway.crypto.js';
import { requireAdmin } from '../middlewares/auth.middleware.js';
import { adminAuthRouter } from './auth.routes.js';
import { docsRouter } from './docs.routes.js';
import { sendSuccess } from '../utils/response.js';
import { checkDatabaseHealth, db } from '../services/db.service.js';

export const apiRouter = Router();

export function handleHealthCheck(_req: Request, res: Response) {
  sendSuccess(res, {
    status: 'healthy',
    service: 'maygam-sms-gateway',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    postgresConnected: db.isPostgres,
    dbMode: db.isPostgres ? 'postgres' : 'memory'
  });
}

export async function handleReadinessCheck(_req: Request, res: Response) {
  let encryptionConfigured = false;
  try {
    getSmsGatewayEncryptionKey();
    encryptionConfigured = true;
  } catch {
    encryptionConfigured = false;
  }

  const dbOk = db.isPostgres
    ? await checkDatabaseHealth(3000)
    : env.ALLOW_MEMORY_DB && env.NODE_ENV !== 'production';

  const ready = dbOk && encryptionConfigured;
  const payload = {
    status: ready ? 'ready' : 'not_ready',
    service: 'maygam-sms-gateway',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    checks: {
      database: dbOk ? 'ok' : 'unavailable',
      encryption: encryptionConfigured ? 'ok' : 'misconfigured'
    }
  };

  if (!ready) {
    res.status(503).json({ success: false, data: payload });
    return;
  }
  sendSuccess(res, payload);
}

apiRouter.get('/health', handleHealthCheck);
apiRouter.get('/ready', handleReadinessCheck);

apiRouter.use('/sms-gateway', smsGatewayRouter);
apiRouter.use('/auth', adminAuthRouter);
apiRouter.use('/admin/sms-gateway', requireAdmin, smsGatewayAdminRouter);
apiRouter.use('/docs', docsRouter);

// Public Client REST API (/api/v1/sms/*, /api/v1/devices, /api/v1/webhooks)
apiRouter.use('/', publicSmsRouter);
