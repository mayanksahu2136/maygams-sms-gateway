import { PrismaClient } from '@prisma/client';
import { env, redactDatabaseUrl } from '../config/env.js';
import { hashPassword } from '../utils/crypto.js';

export const prisma = new PrismaClient();

let isPostgresConnected = false;

class MemoryStore {
  adminUsers: any[] = [];
  auditLogs: any[] = [];

  async init() {
    const passwordHash = await hashPassword(env.ADMIN_INITIAL_PASSWORD);
    this.adminUsers = [
      {
        id: 'admin-master-1',
        email: env.ADMIN_EMAIL,
        passwordHash,
        name: 'Maygam SMS Gateway Administrator',
        role: 'OWNER',
        totpSecret: null,
        totpEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        mustChangePassword: true,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    ];
    this.auditLogs = [];
  }
}

export const memoryStore = new MemoryStore();

export async function initDatabase(): Promise<boolean> {
  await memoryStore.init();

  const forceMemory =
    process.env.FORCE_MEMORY_DB === 'true' &&
    (env.NODE_ENV === 'development' || env.NODE_ENV === 'test');
  if (forceMemory) {
    isPostgresConnected = false;
    return false;
  }

  const maxConnectAttempts = env.NODE_ENV === 'test' ? 1 : 5;
  let lastError: any = null;

  for (let attempt = 1; attempt <= maxConnectAttempts; attempt++) {
    try {
      await prisma.$connect();
      await prisma.$queryRaw`SELECT 1`;
      isPostgresConnected = true;
      console.log('[Database] Connected successfully to PostgreSQL via Prisma.');

      const shouldSeedInitialAdmin =
        env.NODE_ENV !== 'production' || Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim());
      if (shouldSeedInitialAdmin) {
        const adminCount = await prisma.adminUser.count();
        if (adminCount === 0) {
          const passwordHash = await hashPassword(env.ADMIN_INITIAL_PASSWORD);
          await prisma.adminUser.create({
            data: {
              email: env.ADMIN_EMAIL,
              passwordHash,
              name: 'Maygam SMS Gateway Administrator',
              role: 'OWNER',
              mustChangePassword: true
            }
          });
          console.log(
            `[Database Seed] Default Admin created (${env.ADMIN_EMAIL}) with mustChangePassword: true.`
          );
        }
      }

      return true;
    } catch (err: any) {
      lastError = err;
      if (attempt < maxConnectAttempts) {
        const delayMs = attempt * 2000;
        console.warn(
          `[Database] Connection attempt ${attempt}/${maxConnectAttempts} failed during startup; retrying in ${delayMs}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  {
    const err = lastError;
    isPostgresConnected = false;
    const canUseMemory =
      env.ALLOW_MEMORY_DB && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test');
    const safeDbUrl = redactDatabaseUrl(env.DATABASE_URL);

    if (canUseMemory) {
      console.warn(
        `\n\x1b[33m================================================================================\n` +
          `[WARNING] MEMORY DATABASE MODE IS ACTIVE (${safeDbUrl})\n` +
          `================================================================================\x1b[0m\n`
      );
      return false;
    }

    console.error(
      `\n\x1b[31m================================================================================\n` +
        `[FATAL DATABASE ERROR] Failed to connect to PostgreSQL at ${safeDbUrl}!\n` +
        `  Error: ${err?.message || err}\n` +
        `  Terminating process with exit code 1.\n` +
        `================================================================================\x1b[0m\n`
    );
    process.exit(1);
  }
}

export async function checkDatabaseHealth(timeoutMs = 3000): Promise<boolean> {
  if (!isPostgresConnected) return false;
  let timer: NodeJS.Timeout | null = null;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('DB health check timeout')), timeoutMs);
      })
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const db = {
  get isPostgres() {
    return isPostgresConnected;
  },

  adminUsers: {
    async findByEmail(email: string) {
      if (isPostgresConnected) {
        return prisma.adminUser.findUnique({ where: { email } });
      }
      return (
        memoryStore.adminUsers.find((u) => u.email.toLowerCase() === email.toLowerCase()) || null
      );
    },
    async findById(id: string) {
      if (isPostgresConnected) {
        return prisma.adminUser.findUnique({ where: { id } });
      }
      return memoryStore.adminUsers.find((u) => u.id === id) || null;
    },
    async findMany() {
      if (isPostgresConnected) {
        return prisma.adminUser.findMany({
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            totpEnabled: true,
            lastLoginAt: true,
            createdAt: true
          },
          orderBy: { createdAt: 'asc' }
        });
      }
      return memoryStore.adminUsers.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        totpEnabled: u.totpEnabled,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt
      }));
    },
    async update(id: string, data: any) {
      if (isPostgresConnected) {
        return prisma.adminUser.update({ where: { id }, data });
      }
      const idx = memoryStore.adminUsers.findIndex((u) => u.id === id);
      if (idx === -1) throw new Error('Admin not found');
      memoryStore.adminUsers[idx] = {
        ...memoryStore.adminUsers[idx],
        ...data,
        updatedAt: new Date()
      };
      return memoryStore.adminUsers[idx];
    },
    async recordLoginAttempt(id: string, success: boolean) {
      if (success) {
        if (isPostgresConnected) {
          return prisma.adminUser.update({
            where: { id },
            data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() }
          });
        }
        const admin = memoryStore.adminUsers.find((u) => u.id === id);
        if (admin) {
          admin.failedLoginAttempts = 0;
          admin.lockedUntil = null;
          admin.lastLoginAt = new Date();
        }
        return admin;
      }
      if (isPostgresConnected) {
        const admin = await prisma.adminUser.findUnique({ where: { id } });
        const failed = (admin?.failedLoginAttempts || 0) + 1;
        const lockedUntil = failed >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
        return prisma.adminUser.update({
          where: { id },
          data: { failedLoginAttempts: failed, lockedUntil }
        });
      }
      const admin = memoryStore.adminUsers.find((u) => u.id === id);
      if (admin) {
        admin.failedLoginAttempts = (admin.failedLoginAttempts || 0) + 1;
        if (admin.failedLoginAttempts >= 5) {
          admin.lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
        }
      }
      return admin;
    }
  },

  auditLogs: {
    async log(data: {
      adminId?: string;
      action: string;
      entity: string;
      entityId?: string;
      details?: any;
      ipAddress?: string;
      userAgent?: string;
    }) {
      if (isPostgresConnected) {
        try {
          return await prisma.auditLog.create({
            data: {
              adminId: data.adminId || null,
              action: data.action,
              entity: data.entity,
              entityId: data.entityId || null,
              details: data.details || null,
              ipAddress: data.ipAddress || null,
              userAgent: data.userAgent || null
            }
          });
        } catch {
          // Non-blocking audit write
        }
      }
      memoryStore.auditLogs.push({
        id: `log-${Date.now()}`,
        ...data,
        createdAt: new Date()
      });
    },
    async findMany(limit = 100, actionFilter?: string) {
      if (isPostgresConnected) {
        return prisma.auditLog.findMany({
          take: limit,
          ...(actionFilter ? { where: { action: actionFilter } } : {}),
          orderBy: { createdAt: 'desc' },
          include: { admin: { select: { id: true, name: true, email: true } } }
        });
      }
      return memoryStore.auditLogs
        .filter((l) => !actionFilter || l.action === actionFilter)
        .slice(-limit)
        .reverse()
        .map((log) => ({
          ...log,
          admin: log.adminId ? memoryStore.adminUsers.find((a) => a.id === log.adminId) : null
        }));
    }
  }
};
