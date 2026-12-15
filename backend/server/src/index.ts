import { app } from './app.js';
import { env } from './config/env.js';
import { initDatabase, prisma } from './services/db.service.js';
import {
  startSmsGatewaySweeper,
  stopSmsGatewaySweeper,
  sweepSmsJobs,
  waitForPendingWebhooks
} from './modules/sms-gateway/sms-gateway.service.js';

async function startServer() {
  console.log('--- Initializing Maygam SMS Gateway Backend ---');

  const isPostgres = await initDatabase();

  if (env.NODE_ENV === 'development' && !isPostgres && process.env.ALLOW_MEMORY_START !== 'true') {
    console.error(
      `\n\x1b[31m================================================================================\n` +
        `[DEV DATABASE ERROR] PostgreSQL is not running!\n` +
        `  SMS Gateway jobs require PostgreSQL persistence.\n` +
        `================================================================================\x1b[0m\n`
    );
    process.exit(1);
  }

  if (isPostgres) {
    // Immediately reconcile any leases or job expiries that elapsed while a Free instance slept
    void sweepSmsJobs().catch((err) => {
      console.error('[SMS Gateway Startup Sweep Error]', err?.message || 'Sweep failed');
    });
  }

  startSmsGatewaySweeper();

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`[Server] Maygam SMS Gateway API listening on port ${env.PORT} (mode=${env.NODE_ENV})`);
    console.log(`[Server] Health: /api/v1/health | Readiness: /api/v1/ready | Docs: /api/v1/docs`);
  });

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);

    stopSmsGatewaySweeper();

    const forceTimer = setTimeout(() => {
      console.error('[Server] Forced shutdown after 10s timeout.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(async () => {
      try {
        await Promise.race([
          waitForPendingWebhooks(),
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
        await prisma.$disconnect();
      } catch {
        // Ignore disconnect errors on shutdown
      }
      clearTimeout(forceTimer);
      console.log('[Server] Shutdown complete.');
      process.exit(0);
    });

    if (typeof (server as any).closeIdleConnections === 'function') {
      (server as any).closeIdleConnections();
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[Fatal Error starting server]:', err?.message || 'Unknown startup error');
  process.exit(1);
});
