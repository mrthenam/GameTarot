// Production server: the built game (dist/) plus the prize API on one port.
//   npm run build && npm start        → http://localhost:8787 (game) and /admin.html (admin)
// Env: PORT (default 8787), ADMIN_USER and ADMIN_PASSWORD (optional; otherwise "admin" with a password
// generated on first run; a new value replaces the account's),
// DATA_DIR (where tarot.db lives; defaults to the Railway volume if attached, else server/data),
// BOT_GUARD=off to let bots in (see botguard.mjs), TRUST_PROXY=1 behind a proxy other than Railway.
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createApi } from './api.mjs';
import { createBotGuard } from './botguard.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(ROOT, '..', 'dist');
const PORT = Number(process.env.PORT) || 8787;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
};

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('Chưa có bản build. Chạy "npm run build" trước.');
  process.exit(1);
}

// Scripts, styles and data shrink to about a quarter. Each file is squeezed once, on first request.
const SQUEEZE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);
const squeezed = new Map();
function squeeze(file, accept) {
  const how = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (!how) return null;
  const key = `${how}:${file}`;
  if (!squeezed.has(key)) {
    const raw = readFileSync(file);
    squeezed.set(key, how === 'br' ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }) : gzipSync(raw, { level: 8 }));
  }
  return { how, body: squeezed.get(key) };
}

const api = createApi();
const guard = createBotGuard({ enabled: process.env.BOT_GUARD !== 'off', key: api.guardKey });

createServer(async (req, res) => {
  if (await guard(req, res)) return;
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.includes('/api/')) return void api(req, res);
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  if (rel === '/admin') rel = '/admin.html';
  const file = path.resolve(DIST, `.${rel}`);
  if (!file.startsWith(DIST + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.statusCode = 404;
    return void res.end('Not found');
  }
  res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
  // hashed assets never change; voice clips are fetched with ?v=<length> (a new take gets a new URL);
  // pages, config and the voice manifest always revalidate
  const voiceClip = rel.startsWith('/voice/') && rel.endsWith('.mp3');
  res.setHeader('Cache-Control', rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : voiceClip ? 'public, max-age=2592000' : 'no-cache');
  if (SQUEEZE.has(path.extname(file).toLowerCase())) {
    res.setHeader('Vary', 'Accept-Encoding');
    const s = squeeze(file, String(req.headers['accept-encoding'] ?? ''));
    if (s) {
      res.setHeader('Content-Encoding', s.how);
      res.setHeader('Content-Length', s.body.length);
      return void res.end(req.method === 'HEAD' ? undefined : s.body);
    }
  }
  createReadStream(file).pipe(res);
}).listen(PORT, () => {
  console.log(`Tarot Ánh Trăng: http://localhost:${PORT}  ·  admin: http://localhost:${PORT}/admin.html`);
  if (process.env.BOT_GUARD === 'off') console.log('Chặn bot: TẮT (BOT_GUARD=off)');
});
