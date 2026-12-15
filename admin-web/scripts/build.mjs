import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.resolve(rootDir, '../backend/server/public/admin');
const assetsDir = path.join(outDir, 'assets');

console.log('1. Running TypeScript check in admin-web...');
const tscEntry = path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc');
execFileSync(process.execPath, [tscEntry, '--noEmit'], { cwd: rootDir, stdio: 'inherit' });

let builtWithVite = false;
try {
  console.log('2. Attempting Vite production build...');
  const viteEntry = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
  execFileSync(process.execPath, [viteEntry, 'build'], { cwd: rootDir, stdio: 'inherit' });
  builtWithVite = true;
} catch (err) {
  console.warn(
    'Vite native Rollup plugin unavailable in this environment (falling back to esbuild production bundler):',
    err instanceof Error ? err.message : String(err)
  );
}

if (!builtWithVite) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const result = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'main.tsx')],
    bundle: true,
    minify: true,
    sourcemap: false,
    format: 'esm',
    target: ['es2020'],
    outdir: assetsDir,
    entryNames: 'index-[hash]',
    assetNames: '[name]-[hash]',
    metafile: true,
    define: {
      'process.env.NODE_ENV': '"production"'
    }
  });

  const outputs = Object.keys(result.metafile.outputs).map((p) => path.basename(p));
  const jsFile = outputs.find((f) => f.endsWith('.js'));
  const cssFile = outputs.find((f) => f.endsWith('.css'));
  if (!jsFile) {
    throw new Error('esbuild did not produce a JS bundle');
  }

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Maygam SMS Gateway — Admin Console</title>
    ${cssFile ? `<link rel="stylesheet" href="/assets/${cssFile}" />` : ''}
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/${jsFile}"></script>
  </body>
</html>
`;
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
  console.log(`Built Maygam Admin SPA into ${outDir} (assets/${jsFile}${cssFile ? `, assets/${cssFile}` : ''})`);
}
