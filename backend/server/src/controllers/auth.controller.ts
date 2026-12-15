import { Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../services/db.service.js';
import { verifyPassword, hashPassword, signAdminToken } from '../utils/crypto.js';
import { sendSuccess, sendError } from '../utils/response.js';
import { env } from '../config/env.js';

export const adminLoginSchema = z.object({
  email: z.string().email('Valid email address required'),
  password: z.string().min(1, 'Password is required'),
  totpCode: z.string().optional()
});

export const adminChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters long')
});

export const authController = {
  /**
   * Gateway Admin Login (Argon2id + 5-attempt / 15-minute brute-force lockout + audit log)
   */
  async adminLogin(req: Request, res: Response): Promise<void> {
    try {
      const parsed = adminLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 'VALIDATION_ERROR', 'Invalid email or password', 400);
        return;
      }

      const { email, password } = parsed.data;
      const admin = await db.adminUsers.findByEmail(email.toLowerCase().trim());

      if (!admin) {
        sendError(res, 'INVALID_CREDENTIALS', 'Invalid email or password', 401);
        return;
      }

      if (admin.lockedUntil && new Date(admin.lockedUntil) > new Date()) {
        const remainingMinutes = Math.ceil(
          (new Date(admin.lockedUntil).getTime() - Date.now()) / (60 * 1000)
        );
        sendError(
          res,
          'ACCOUNT_LOCKED',
          `Account is temporarily locked due to multiple failed attempts. Try again in ${remainingMinutes} minutes.`,
          429
        );
        return;
      }

      const isValid = await verifyPassword(password, admin.passwordHash);
      if (!isValid) {
        await db.adminUsers.recordLoginAttempt(admin.id, false);
        sendError(res, 'INVALID_CREDENTIALS', 'Invalid email or password', 401);
        return;
      }

      await db.adminUsers.recordLoginAttempt(admin.id, true);

      const token = signAdminToken({
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role
      });

      res.cookie('admin_token', token, {
        httpOnly: true,
        secure: env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });

      await db.auditLogs.log({
        adminId: admin.id,
        action: 'ADMIN_LOGIN_SUCCESS',
        entity: 'AdminUser',
        entityId: admin.id,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      });

      sendSuccess(res, {
        user: {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          role: admin.role,
          mustChangePassword: Boolean(admin.mustChangePassword)
        }
      });
    } catch (err: any) {
      sendError(res, 'AUTH_ERROR', err?.message || 'Authentication error', 500);
    }
  },

  /**
   * Gateway Admin: Get Current Profile
   */
  async adminMe(req: Request, res: Response): Promise<void> {
    if (!req.admin) {
      sendError(res, 'UNAUTHORIZED', 'Not authenticated', 401);
      return;
    }

    const user = await db.adminUsers.findById(req.admin.id);
    if (!user) {
      sendError(res, 'NOT_FOUND', 'Admin user not found', 404);
      return;
    }

    const profile = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      mustChangePassword: Boolean(user.mustChangePassword),
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt
    };

    sendSuccess(res, { user: profile, admin: profile });
  },

  /**
   * Gateway Admin: Change Password
   */
  async adminChangePassword(req: Request, res: Response): Promise<void> {
    try {
      if (!req.admin) {
        sendError(res, 'UNAUTHORIZED', 'Admin authentication required', 401);
        return;
      }

      const parsed = adminChangePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          'VALIDATION_ERROR',
          parsed.error.errors[0]?.message || 'Invalid password payload',
          400
        );
        return;
      }

      const { currentPassword, newPassword } = parsed.data;
      const admin = await db.adminUsers.findById(req.admin.id);
      if (!admin) {
        sendError(res, 'NOT_FOUND', 'Admin user not found', 404);
        return;
      }

      const isValid = await verifyPassword(currentPassword, admin.passwordHash);
      if (!isValid) {
        sendError(res, 'INVALID_CREDENTIALS', 'Current password is incorrect', 400);
        return;
      }

      const newPasswordHash = await hashPassword(newPassword);
      await db.adminUsers.update(admin.id, {
        passwordHash: newPasswordHash,
        mustChangePassword: false
      });

      await db.auditLogs.log({
        adminId: admin.id,
        action: 'ADMIN_PASSWORD_CHANGED',
        entity: 'AdminUser',
        entityId: admin.id,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']
      });

      sendSuccess(res, { message: 'Password updated successfully' });
    } catch (err: any) {
      sendError(res, 'PASSWORD_CHANGE_ERROR', err?.message || 'Password update failed', 500);
    }
  },

  /**
   * Gateway Admin: Logout
   */
  async adminLogout(_req: Request, res: Response): Promise<void> {
    res.clearCookie('admin_token');
    sendSuccess(res, { message: 'Signed out successfully' });
  }
};

export const adminLogin = authController.adminLogin;
export const adminMe = authController.adminMe;
export const adminLogout = authController.adminLogout;
