import { Request, Response, NextFunction } from 'express';
import { verifyAdminToken } from '../utils/crypto.js';
import { env } from '../config/env.js';
import { sendError } from '../utils/response.js';
import { AdminUserPayload } from '../types/index.js';

declare global {
  namespace Express {
    interface Request {
      admin?: AdminUserPayload;
    }
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const bearerToken =
    env.ALLOW_BEARER_AUTH || env.NODE_ENV === 'test'
      ? req.headers.authorization?.replace(/^Bearer\s+/i, '')
      : undefined;
  const token = req.cookies?.admin_token || bearerToken;

  if (!token) {
    sendError(res, 'UNAUTHORIZED', 'Admin authentication required', 401);
    return;
  }

  try {
    const payload = verifyAdminToken(token);
    req.admin = payload;
    next();
  } catch {
    sendError(res, 'INVALID_TOKEN', 'Admin session expired or invalid', 401);
  }
}

export function requireRole(allowedRoles: ('OWNER' | 'SALES' | 'SUPPORT')[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.admin) {
      sendError(res, 'UNAUTHORIZED', 'Admin authentication required', 401);
      return;
    }
    if (!allowedRoles.includes(req.admin.role as any)) {
      sendError(
        res,
        'FORBIDDEN',
        `Access denied. Role '${req.admin.role}' does not have sufficient permissions.`,
        403
      );
      return;
    }
    next();
  };
}

export const requireOwner = requireRole(['OWNER']);
