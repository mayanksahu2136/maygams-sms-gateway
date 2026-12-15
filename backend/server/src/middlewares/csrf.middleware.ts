import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { sendError } from '../utils/response.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function getAllowedOrigins(req: Request): Set<string> {
  const configuredOrigins = [env.CLIENT_URL || '', env.CORS_ALLOWED_ORIGINS || '']
    .join(',')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  // Integrated Web Admin Panel served on the same host
  const host = req.get('host');
  const proto = req.protocol || (env.NODE_ENV === 'production' ? 'https' : 'http');
  const sameOrigin = host ? `${proto}://${host}`.replace(/\/+$/, '') : '';
  const sameOriginHttps = host ? `https://${host}`.replace(/\/+$/, '') : '';

  const devDefaults =
    env.NODE_ENV === 'production'
      ? []
      : [
          'http://localhost:3000',
          'http://127.0.0.1:3000',
          'http://localhost:4000',
          'http://127.0.0.1:4000',
          'http://localhost:5173',
          'http://127.0.0.1:5173'
        ];

  return new Set(
    [...configuredOrigins, sameOrigin, sameOriginHttps, ...devDefaults].filter(Boolean)
  );
}

/**
 * CSRF Protection Middleware
 * Protects cookie-authenticated Admin Panel sessions against cross-site request forgery.
 * Machine-to-machine SMS Gateway & Public API routes authenticate via Bearer tokens,
 * X-API-Key, or short-lived pairing secrets instead of browser cookies.
 */
export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  if (
    req.path.startsWith('/api/v1/sms-gateway/') ||
    req.path.startsWith('/api/v1/sms/') ||
    req.path === '/api/v1/webhooks' ||
    req.path.startsWith('/api/v1/webhooks/')
  ) {
    return next();
  }

  const hasCookieSession = Boolean(req.cookies?.admin_token);
  if (
    !hasCookieSession &&
    (req.headers['x-api-key'] ||
      (env.ALLOW_BEARER_AUTH && req.headers.authorization?.startsWith('Bearer ')))
  ) {
    return next();
  }

  if (env.ALLOW_BEARER_AUTH && req.headers.authorization?.startsWith('Bearer ')) {
    return next();
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;

  let requestOrigin = origin;
  if (!requestOrigin && referer) {
    try {
      const url = new URL(referer);
      requestOrigin = url.origin;
    } catch {
      // Ignore malformed referer
    }
  }

  if (requestOrigin) {
    const normOrigin = requestOrigin.replace(/\/+$/, '');
    const allowedOrigins = getAllowedOrigins(req);
    if (allowedOrigins.has(normOrigin)) {
      return next();
    }
    sendError(
      res,
      'CSRF_FORBIDDEN',
      `Cross-Origin request blocked. Origin '${requestOrigin}' is not authorized.`,
      403
    );
    return;
  }

  if (hasCookieSession) {
    const customHeader = req.headers['x-requested-with'] || req.headers['x-csrf-token'];
    if (!customHeader && env.NODE_ENV === 'production') {
      sendError(
        res,
        'CSRF_REQUIRED',
        'State-changing cookie-authenticated requests require an Origin or X-Requested-With header.',
        403
      );
      return;
    }
  }

  next();
}
