import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ensurePrismaEnv, serverRoot } from './prisma-env.mjs';

const args = process.argv.slice(2);
const schemaOnlyCommands = new Set(['generate', 'validate', 'format']);
const allowBuildPlaceholder = args.length > 0 && schemaOnlyCommands.has(args[0]);

ensurePrismaEnv({ allowBuildPlaceholder });

const prismaEntry = path.join(serverRoot, 'node_modules', 'prisma', 'build', 'index.js');

try {
  execFileSync(process.execPath, [prismaEntry, ...args], {
    cwd: serverRoot,
    env: process.env,
    stdio: 'inherit'
  });
} catch (err) {
  process.exit(typeof err?.status === 'number' ? err.status : 1);
}
