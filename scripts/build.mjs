import { build, context } from 'esbuild';
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
const html = join(root, 'web/index.html');
const logo = join(root, 'logo.svg');
const dev = process.argv.includes('--watch');
const production = !dev && process.env.NODE_ENV !== 'development';
const host = '127.0.0.1';
const port = 1420;

const options = {
  absWorkingDir: root,
  entryPoints: ['web/main.tsx'],
  outfile: 'dist/app.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome120', 'safari16'],
  minify: production,
  sourcemap: !production,
  define: { 'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development') },
  logLevel: 'info',
};

/** Copies the shell into `dist`, wired to esbuild's reload stream while watching. */
async function writeHtml() {
  await copyFile(logo, join(out, 'logo.svg'));
  if (!dev) {
    await copyFile(html, join(out, 'index.html'));
    return;
  }
  const reload = `<script>new EventSource('/esbuild').addEventListener('change', () => location.reload());</script>`;
  const source = await readFile(html, 'utf8');
  await writeFile(join(out, 'index.html'), source.replace('</body>', `  ${reload}\n  </body>`));
}

function tailwind(...args) {
  // `--watch` quits the moment stdin reaches EOF, so hand it a pipe we never close.
  const stdin = args.includes('--watch') ? 'pipe' : 'ignore';
  return spawn(join(root, 'node_modules/.bin/tailwindcss'), ['-i', 'web/styles.css', '-o', 'dist/styles.css', ...args], {
    cwd: root,
    stdio: [stdin, 'inherit', 'inherit'],
  });
}

function run(child) {
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`tailwindcss exited with ${code}`))));
  });
}

await mkdir(out, { recursive: true });

if (!dev) {
  await build(options);
  await writeHtml();
} else {
  await writeHtml();
  // Tauri can open the window before an async watcher's first pass lands, so build the CSS once up front.
  await run(tailwind());
  const styles = tailwind('--watch');

  const ctx = await context(options);
  await ctx.watch();
  await ctx.serve({ host, port, servedir: out });
  watch(html, () => void writeHtml());
  console.log(`dev server on http://${host}:${port}`);

  process.on('exit', () => styles.kill());
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      styles.kill();
      void ctx.dispose().then(() => process.exit(0));
    });
  }
}
