import { Router } from 'express';
import { authController, adminLoginSchema } from '../controllers/auth.controller.js';
import { requireAdmin } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validation.middleware.js';
import { authLimiter } from '../middlewares/rateLimiter.middleware.js';

export const adminAuthRouter = Router();

adminAuthRouter.post(
  '/admin/login',
  authLimiter,
  validate({ body: adminLoginSchema }),
  authController.adminLogin
);
adminAuthRouter.get('/admin/me', requireAdmin, authController.adminMe);
adminAuthRouter.post('/admin/change-password', requireAdmin, authController.adminChangePassword);
adminAuthRouter.post('/admin/logout', requireAdmin, authController.adminLogout);
