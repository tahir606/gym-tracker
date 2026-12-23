// Deploys with the files from public/ packed into the Worker itself, for machines where Cloudflare's separate
// static asset upload is not possible. The app behaves the same as after ./deploy.sh, and the access key is never touched.
// Usage: node scripts/deploy-embedded.mjs [--build-only]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

process.chdir(join(import.meta.dirname, '..'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const OUT = '.wrangler/embedded';
const CFG = 'wrangler.deploy.jsonc';
const buildOnly = process.argv.includes('--build-only');
const wrangler = (args, opt) => execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', ...opt });

const files = {};
for (const f of readdirSync('public')) {
  const type = TYPES[extname(f)];
  if (!type) throw new Error(`No content type set for public/${f}`);
  const data = readFileSync(join('public', f));
  files[f === 'index.html' ? '/' : '/' + f] = { type, etag: `"${createHash('sha256').update(data).digest('hex').slice(0, 32)}"`, data: data.toString('base64') };
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'worker.js'), `import app from '../../src/index.js';
const FILES = ${JSON.stringify(files)};
const bytes = (f) => (f.bytes ||= Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)));
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (url.pathname === '/index.html') return new Response(null, { status: 307, headers: { Location: '/' + url.search } });
      const f = Object.hasOwn(FILES, url.pathname) && FILES[url.pathname];
      if (f) {
        const headers = { 'Content-Type': f.type, ETag: f.etag, 'Cache-Control': 'public, max-age=0, must-revalidate' };
        const seen = (request.headers.get('If-None-Match') || '').split(',').map((t) => t.trim().replace(/^W\\//, ''));
        if (seen.includes(f.etag)) return new Response(null, { status: 304, headers });
        return new Response(request.method === 'HEAD' ? null : bytes(f), { headers });
      }
    }
    return app.fetch(request, env, ctx);
  },
};
`);

let id = '00000000-0000-0000-0000-000000000000';
if (!buildOnly) {
  const db = JSON.parse(wrangler(['d1', 'list', '--json'], { stdio: ['ignore', 'pipe', 'inherit'] })).find((d) => d.name === 'gym-db');
  if (!db) throw new Error('No gym-db database found. Run ./deploy.sh for the first deploy.');
  id = db.uuid;
}
const cfg = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
delete cfg.assets;
cfg.main = `${OUT}/worker.js`;
cfg.d1_databases[0].database_id = id;
writeFileSync(CFG, JSON.stringify(cfg, null, 2));

if (!buildOnly) {
  wrangler(['d1', 'migrations', 'apply', 'gym-db', '--remote', '--config', CFG], { stdio: 'inherit' });
  wrangler(['deploy', '--config', CFG], { stdio: 'inherit' });
}
