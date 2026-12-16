import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ensurePrismaEnv, serverRoot } from './prisma-env.mjs';

ensurePrismaEnv({ allowBuildPlaceholder: false });

const prismaEntry = path.join(serverRoot, 'node_modules', 'prisma', 'build', 'index.js');
const maxAttempts = 4;

for (let attempt = 1; attempt <= maxAttempts; attempt++) {
  try {
    console.log(`[Startup Migrate] Running prisma migrate deploy (attempt ${attempt}/${maxAttempts})...`);
    execFileSync(process.execPath, [prismaEntry, 'migrate', 'deploy'], {
      cwd: serverRoot,
      env: process.env,
      stdio: 'inherit'
    });
    console.log('[Startup Migrate] Migrations applied successfully.');
    process.exit(0);
  } catch (err) {
    if (attempt >= maxAttempts) {
      console.error(
        '[Startup Migrate] Database migration failed after retries:',
        err instanceof Error ? err.message : String(err)
      );
      process.exit(1);
    }
    const waitMs = attempt * 3000;
    console.warn(`[Startup Migrate] Database temporarily unavailable on cold start; retrying in ${waitMs}ms...`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}
