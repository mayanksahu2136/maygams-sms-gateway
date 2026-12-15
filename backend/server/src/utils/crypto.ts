import crypto from 'crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AdminUserPayload } from '../types/index.js';

/**
 * Password hashing via Argon2id.
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4
  });
}

/**
 * Verify password against Argon2id hash.
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/**
 * Sign JWT for Maygam Gateway Administrator.
 */
export function signAdminToken(payload: AdminUserPayload): string {
  return jwt.sign(
    {
      id: payload.id,
      email: payload.email,
      name: payload.name,
      adminRole: payload.role || 'OWNER',
      tokenType: 'ADMIN',
      role: 'ADMIN'
    },
    env.JWT_SECRET,
    {
      expiresIn: '7d'
    }
  );
}

/**
 * Verify JWT for Maygam Gateway Administrator.
 */
export function verifyAdminToken(token: string): AdminUserPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET) as any;
  if (decoded.role !== 'ADMIN' && decoded.tokenType !== 'ADMIN') {
    throw new Error('Invalid token audience');
  }
  return {
    id: decoded.id,
    email: decoded.email,
    name: decoded.name,
    role: decoded.adminRole || (decoded.role !== 'ADMIN' ? decoded.role : 'OWNER')
  };
}

/**
 * Secure SHA-256 hash for tokens stored in DB.
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Generate secure random hex string.
 */
export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}
