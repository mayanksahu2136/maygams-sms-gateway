import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/utils/crypto.js';
import { env } from '../src/config/env.js';

const prisma = new PrismaClient();

export async function seedDatabase() {
  console.log('--- Starting Maygam SMS Gateway Database Seeding ---');

  try {
    await prisma.$connect();
    console.log('[Prisma] Connected to database.');

    const existingAdmin = await prisma.adminUser.findUnique({
      where: { email: env.ADMIN_EMAIL }
    });
    if (!existingAdmin) {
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
      console.log(`[Seed] Owner Admin created (${env.ADMIN_EMAIL}) with mustChangePassword=true.`);
    } else {
      console.log(
        `[Seed] Admin user (${env.ADMIN_EMAIL}) already exists. Existing credentials preserved.`
      );
    }

    console.log('--- Maygam SMS Gateway Database Seeding Completed ---');
  } catch (error) {
    console.error('[Seed Error]:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

seedDatabase();
