// Bot guard: keeps crawlers, scrapers, HTTP tools, headless browsers and AI agents (Claude, ChatGPT,
// Perplexity, ...) away from the game, its files and its API. Runs before everything else: mounted by
// Vite in dev (only with BOT_GUARD=on, so the Playwright capture scripts keep working) and by
// server/index.mjs in production (on unless BOT_GUARD=off).
//
// 1. At the door: known bots, AI crawlers and agents, HTTP libraries and headless browsers (by
//    User-Agent), and requests signed as an agent (Web Bot Auth `Signature-Agent`) get 403.
// 2. Challenge: a browser without a pass gets a small page that looks for automation (webdriver,
//    Playwright/Puppeteer/Selenium traces, a DevTools-protocol client such as an AI browser agent,
//    headless hints) and solves a short proof of work. Passing sets a signed HttpOnly cookie for 12
//    hours; without it every file and /api/ call answers 403, so tools that don't run JS get nothing.
//    Framed in another site (a Zalo Mini App) a phone may refuse that cookie. The pass then goes in
//    the address instead, /~<pass>/, which every relative URL of the game carries along.
// 3. In game, src/core/guard.ts drops synthetic and "teleport" clicks and re-checks for automation;
//    a flagged session is reported to /__guard/flag, which voids the pass and holds that browser off
//    for a while.
// robots.txt stays readable by everyone, so well-behaved crawlers learn they are not welcome.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { clientIp, trustProxy } from './net.mjs';

const COOKIE = 'tg_pass';
const PROBE = 'tg_try'; // set with the challenge: does this browser give cookies back?
const PASS_MS = 12 * 3600000;
const PATH_PASS_MS = 7 * 86400000; // longer, so that the files cached under that address stay useful
const RENEW_MS = 6 * 3600000; // a page load renews a pass with less than this left
const CHALLENGE_MS = 10 * 60000;
const FLAG_MS = 15 * 60000;
const DIFFICULTY = 15; // leading zero bits: ~33k hashes, well under a second on a phone
const ROBOTS = 'noindex, nofollow, noarchive, nosnippet, noimageindex, noai, noimageai';

/** User-Agents turned away at the door, with the reason logged. */
const BAD_UA = [
  ['ai', /GPTBot|ChatGPT|OAI-SearchBot|OpenAI|Claude|Anthropic|Perplexity|Gemini|Google-Extended|Google-CloudVertexBot|GoogleOther|Bytespider|CCBot|cohere|Diffbot|YouBot|Amazonbot|meta-external|FacebookBot|facebookexternalhit|DuckAssist|MistralAI|DeepSeek|AI2Bot|Timpibot|ImagesiftBot|PetalBot|omgili|img2dataset|Firecrawl|iaskspider|PanguBot|Novellum|Brightbot|Crawlspace|Andibot|LinerBot|bigsur\.ai|Webzio|Kangaroo Bot/i],
  ['bot', /(?<!cu)bot\b|crawl|spider|slurp|scrap|archiv|fetcher|lighthouse|pagespeed|gtmetrix|PTST\/|pingdom|uptime|WhatsApp\/|Dalvik\//i],
  ['tool', /python|java\/|Go-http-client|okhttp|axios|node-fetch|undici|HttpClient|libcurl|curl\/|Wget|PowerShell|Postman|insomnia|httpie|aiohttp|httpx|libwww|lwp-|Scrapy|httrack|Nutch|Jakarta|Deno\/|Bun\//i],
  ['automation', /Headless|PhantomJS|Selenium|WebDriver|Puppeteer|Playwright|Cypress|SlimerJS|HtmlUnit|Splash\//i],
];
const SIGNALS_HARD = /^(webdriver|g:[\w$]+|chromedriver|attr:\w+|headless|cdp)$/;

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const sameSig = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Why a request is not from a person's browser, judged by its headers alone; null if it may be. */
export function badRequest(req) {
  const h = req.headers;
  const ua = String(h['user-agent'] ?? '');
  if (h['signature-agent'] || h['signature-input']) return 'signed-agent';
  if (h.from) return 'bot'; // crawlers give a contact address; browsers never send From
  if (!/^Mozilla\/5\.0 \(/.test(ua) && !/^Opera\//.test(ua)) return ua ? 'not-a-browser' : 'no-user-agent';
  const hints = `${ua} ${h['sec-ch-ua'] ?? ''}`;
  for (const [reason, re] of BAD_UA) if (re.test(hints)) return reason;
  return null;
}

/**
 * @param {{ enabled?: boolean, key?: Buffer | string, log?: (msg: string) => void }} [opts]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<boolean>}
 *   true when the guard answered the request itself (blocked, challenged or a /__guard/ call).
 */
export function createBotGuard(opts = {}) {
  const enabled = opts.enabled ?? true;
  const key = opts.key ?? randomBytes(32);
  const log = opts.log ?? ((m) => console.log(m));

  const mac = (s) => createHmac('sha256', key).update(s).digest('base64url');
  const fingerprint = (req) => mac(`ua:${req.headers['user-agent'] ?? ''}`).slice(0, 16);

  // In memory: a restart forgets revoked passes and holds, which only lasts minutes anyway.
  const revoked = new Map(); // pass id → until
  const held = new Map(); // ip|fingerprint → until (flagged in game)
  const used = new Map(); // challenge → until (one pass per solved challenge)
  const hits = new Map(); // rate limits
  const said = new Map(); // log throttle
  const prune = (m, now) => { for (const [k, t] of m) if (t < now) m.delete(k); };
  setInterval(() => {
    const now = Date.now();
    for (const m of [revoked, held, used, said]) prune(m, now);
    hits.clear();
  }, 10 * 60000).unref();

  const tooMany = (k, max) => {
    const n = (hits.get(k) ?? 0) + 1;
    hits.set(k, n);
    return n > max;
  };
  const note = (what, req, detail = '') => {
    const ip = clientIp(req);
    const k = `${what}|${ip}`;
    if ((said.get(k) ?? 0) > Date.now()) return;
    said.set(k, Date.now() + 60000);
    log(`[guard] ${what} · ${ip} · ${detail || String(req.headers['user-agent'] ?? '-').slice(0, 90)}`);
  };

  // ---------------------------------------------------------------- the pass: a cookie, or in the address
  function checkPass(req, text) {
    const m = /^(\d+)\.([\w-]+)\.([\w-]+)$/.exec(text ?? '');
    if (!m) return null;
    const [, exp, id, sig] = m;
    if (Number(exp) < Date.now() || revoked.has(id)) return null;
    if (!sameSig(sig, mac(`${exp}.${id}.${fingerprint(req)}`))) return null;
    return { exp: Number(exp), id };
  }
  const readCookie = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([^;\\s]*)`).exec(req.headers.cookie ?? '')?.[1];
  const readPass = (req, inPath) => {
    const p = checkPass(req, inPath);
    return p ? { ...p, inPath: true } : checkPass(req, readCookie(req, COOKIE));
  };
  function newPass(req, ms) {
    const exp = Date.now() + ms;
    const id = b64(randomBytes(9));
    return `${exp}.${id}.${mac(`${exp}.${id}.${fingerprint(req)}`)}`;
  }
  const setPass = (req, res) => res.setHeader('Set-Cookie', cookie(req, COOKIE, newPass(req, PASS_MS), PASS_MS / 1000));
  // None + Partitioned lets a browser keep the cookie inside a frame, for that one site around it. The
  // pass opens the game and nothing else (the admin signs in with a token), so Lax protects nothing here.
  const cookie = (req, name, value, maxAge) => {
    const https = req.socket.encrypted || (trustProxy && req.headers['x-forwarded-proto'] === 'https');
    return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; ${https ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax'}`;
  };

  // ---------------------------------------------------------------- answers
  function deny(res, status, json, message) {
    res.statusCode = status;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', ROBOTS);
    if (json) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: message, guard: true }));
    } else {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(`${status} ${message}\n`);
    }
    return true;
  }
  function send(res, status, data) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data));
    return true;
  }
  async function body(req) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      if ((size += c.length) > 4096) return null;
      chunks.push(c);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch {
      return null;
    }
  }

  function challenge(req, res) {
    const c = b64(randomBytes(16));
    const t = Date.now();
    const token = { c, t, d: DIFFICULTY, s: mac(`${c}.${t}.${DIFFICULTY}.${fingerprint(req)}`) };
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', ROBOTS);
    res.setHeader('Set-Cookie', cookie(req, PROBE, '1', CHALLENGE_MS / 1000));
    res.end(CHALLENGE_PAGE.replace('__TOKEN__', JSON.stringify(token)));
    return true;
  }

  async function verify(req, res) {
    const ip = clientIp(req);
    if (tooMany(`verify:${ip}`, 60)) return send(res, 429, { ok: false, reason: 'rate' });
    const b = await body(req);
    const fp = fingerprint(req);
    const fail = (reason) => {
      note(`chặn ${reason}`, req);
      return send(res, 403, { ok: false, reason });
    };
    if (!b || typeof b.c !== 'string' || !Number.isInteger(b.t) || !Number.isInteger(b.n) || b.d !== DIFFICULTY) return fail('bad-answer');
    if (!sameSig(String(b.s), mac(`${b.c}.${b.t}.${b.d}.${fp}`)) || Date.now() - b.t > CHALLENGE_MS || used.has(b.c)) return fail('stale-challenge');
    const head = createHash('sha256').update(`${b.c}:${b.n}`).digest().readUInt32BE(0);
    if (head >>> (32 - DIFFICULTY) !== 0) return fail('no-work');
    used.set(b.c, b.t + CHALLENGE_MS);
    const signals = Array.isArray(b.signals) ? b.signals.map(String).slice(0, 40) : [];
    const hard = signals.filter((s) => SIGNALS_HARD.test(s));
    const soft = signals.filter((s) => !SIGNALS_HARD.test(s));
    if (hard.length) return fail(`automation:${hard.join(',')}`);
    if (soft.length >= 2) return fail(`automation:${soft.join(',')}`);
    if ((held.get(`${ip}|${fp}`) ?? 0) > Date.now()) return fail('held');
    if (b.path === true || readCookie(req, PROBE) !== '1') return send(res, 200, { ok: true, pass: newPass(req, PATH_PASS_MS) });
    setPass(req, res);
    return send(res, 200, { ok: true });
  }

  async function flag(req, res, inPath) {
    const pass = readPass(req, inPath);
    if (!pass) return send(res, 200, { ok: true });
    const b = (await body(req)) ?? {};
    revoked.set(pass.id, pass.exp);
    held.set(`${clientIp(req)}|${fingerprint(req)}`, Date.now() + FLAG_MS);
    note('khóa phiên', req, `${String(b.reason ?? '?').slice(0, 40)} · ${String(req.headers['user-agent'] ?? '-').slice(0, 70)}`);
    res.setHeader('Set-Cookie', cookie(req, COOKIE, '', 0));
    return send(res, 200, { ok: true });
  }

  // ---------------------------------------------------------------- the gate
  return async function guard(req, res) {
    // A pass in the address comes off here: the rest of the server sees the plain one.
    const [, inPath, rest] = /^\/~([^/?]*)(.*)$/s.exec(req.url ?? '') ?? [];
    if (inPath !== undefined) {
      req.url = rest.startsWith('/') ? rest : `/${rest}`;
      res.setHeader('Referrer-Policy', 'same-origin');
    }
    const url = new URL(req.url ?? '/', 'http://x');
    const p = url.pathname;
    try {
      if (p.endsWith('/__guard/status')) return send(res, 200, { enabled });
      if (!enabled || p === '/robots.txt') return false;

      // The host's own health check reaches the server directly, so it has no X-Forwarded-For; every
      // visitor comes through the proxy and has one. It gets a bare "ok", never the game.
      if (process.env.TRUST_PROXY === '1' && !req.headers['x-forwarded-for'] && p === '/' && (req.method === 'GET' || req.method === 'HEAD')) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end('ok\n');
        return true;
      }
      const bad = badRequest(req);
      if (bad) {
        note(`chặn ${bad}`, req);
        return deny(res, 403, p.includes('/api/'), 'Không cho phép truy cập tự động (bot, công cụ, AI).');
      }
      if (req.method === 'POST' && p.endsWith('/__guard/verify')) return await verify(req, res);
      if (req.method === 'POST' && p.endsWith('/__guard/flag')) return await flag(req, res, inPath);

      const pass = readPass(req, inPath);
      const page = (req.method === 'GET' || req.method === 'HEAD') && !p.includes('/api/')
        && (req.headers['sec-fetch-dest'] === 'document' || String(req.headers.accept ?? '').includes('text/html'));
      const ending = pass && page && pass.exp - Date.now() < RENEW_MS;
      if (pass && !(ending && pass.inPath)) { // an address can't be renewed in place: solve a new one
        if (ending) setPass(req, res);
        res.setHeader('X-Robots-Tag', ROBOTS);
        return false;
      }
      if (page) {
        if (tooMany(`challenge:${clientIp(req)}`, 120)) return deny(res, 429, false, 'Quá nhiều yêu cầu, thử lại sau ít phút.');
        return challenge(req, res);
      }
      return deny(res, 403, p.includes('/api/'), 'Phiên truy cập đã hết hạn, hãy tải lại trang.');
    } catch (e) {
      log(`[guard] ${e?.stack || e}`);
      return deny(res, 500, true, 'Máy chủ gặp lỗi.');
    }
  };
}

// The challenge page: plain JS, no external files (everything else sits behind the pass).
// h0() is the first 32-bit word of SHA-256 for a one-block ASCII message, enough for the proof of work.
const CHALLENGE_PAGE = `<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="robots" content="${ROBOTS}" />
<meta name="theme-color" content="#07040d" />
<title>Tarot Ánh Trăng</title>
<style>
  html, body { margin: 0; height: 100%; background: #07040d; color: #e8dcc0; font: 16px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { min-height: 100%; display: grid; place-items: center; text-align: center; padding: 24px 16px; box-sizing: border-box; }
  .moon { font-size: 44px; color: #f3d28a; animation: glow 1.6s ease-in-out infinite alternate; }
  h1 { margin: 10px 0 6px; font: 600 22px/1.3 Georgia, "Times New Roman", serif; color: #f3d28a; letter-spacing: .02em; }
  p { margin: 0 auto; max-width: 30em; color: #b9a9cf; font-size: 15px; }
  .no .moon { animation: none; color: #c77; }
  @keyframes glow { from { opacity: .45; } to { opacity: 1; } }
</style>
</head>
<body>
<main><div>
  <div class="moon">☾</div>
  <h1 id="t">Đang mở cánh cửa…</h1>
  <p id="m">Chờ một chút, vũ trụ đang kiểm tra lối vào.</p>
  <noscript><p>Hãy bật JavaScript để vào phòng.</p></noscript>
</div></main>
<script>
(function () {
  var C = __TOKEN__;
  var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  var W = new Int32Array(64);
  function h0(s) {
    var i, n = s.length, a, b;
    for (i = 0; i < 16; i++) W[i] = 0;
    for (i = 0; i < n; i++) W[i >> 2] |= s.charCodeAt(i) << (24 - (i & 3) * 8);
    W[n >> 2] |= 0x80 << (24 - (n & 3) * 8);
    W[15] = n * 8;
    for (i = 16; i < 64; i++) {
      a = W[i - 15]; b = W[i - 2];
      W[i] = (W[i - 16] + (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + W[i - 7] + (((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10))) | 0;
    }
    var A = 0x6a09e667, B = 0xbb67ae85 | 0, Cc = 0x3c6ef372, D = 0xa54ff53a | 0, E = 0x510e527f, F = 0x9b05688c | 0, G = 0x1f83d9ab, H = 0x5be0cd19, t1, t2;
    for (i = 0; i < 64; i++) {
      t1 = (H + (((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7))) + ((E & F) ^ (~E & G)) + K[i] + W[i]) | 0;
      t2 = ((((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10))) + ((A & B) ^ (A & Cc) ^ (B & Cc))) | 0;
      H = G; G = F; F = E; E = (D + t1) | 0; D = Cc; Cc = B; B = A; A = (t1 + t2) | 0;
    }
    return (A + 0x6a09e667) >>> 0;
  }

  // A DevTools-protocol client (Playwright, Puppeteer, AI browser agents) serializes console
  // arguments, which formats the error's stack; a plain page never does.
  function driven() {
    var hit = false, prev = Error.prepareStackTrace;
    try {
      Error.prepareStackTrace = function (e, st) { hit = true; return prev ? prev(e, st) : String(e); };
      console.debug(new Error('guard'));
    } catch (e) {} finally { Error.prepareStackTrace = prev; }
    return hit;
  }
  function signals() {
    var out = [], k, i;
    try { if (navigator.webdriver) out.push('webdriver'); } catch (e) {}
    var names = ['__playwright__binding__', '__pwInitScripts', '__playwright_evaluation_script__', '__puppeteer_evaluation_script__', '_phantom', 'callPhantom', '__nightmare', 'domAutomation', 'domAutomationController', '_selenium', 'callSelenium', '_Selenium_IDE_Recorder', '__webdriver_evaluate', '__selenium_evaluate', '__webdriver_script_function', '__webdriver_script_func', '__webdriver_script_fn', '__fxdriver_evaluate', '__driver_unwrapped', '__webdriver_unwrapped', '__driver_evaluate', '__selenium_unwrapped', '__fxdriver_unwrapped', '_WEBDRIVER_ELEM_CACHE', '__lastWatirAlert', 'Cypress', '__cypress'];
    for (i = 0; i < names.length; i++) if (names[i] in window) out.push('g:' + names[i]);
    try { for (k in document) if (/^\\$?cdc_|^\\$wdc_/.test(k)) { out.push('chromedriver'); break; } } catch (e) {}
    var attrs = ['webdriver', 'selenium', 'driver'];
    for (i = 0; i < attrs.length; i++) if (document.documentElement.getAttribute(attrs[i]) !== null) out.push('attr:' + attrs[i]);
    var brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
    for (i = 0; i < brands.length; i++) if (/Headless/i.test(brands[i].brand)) out.push('headless');
    if (/Headless/i.test(navigator.userAgent)) out.push('headless');
    if (driven()) out.push('cdp');
    // weaker hints: two of them together mean an automated browser
    if (!window.outerWidth && !window.outerHeight) out.push('no-window');
    if (!navigator.languages || !navigator.languages.length) out.push('no-languages');
    if (!screen.width || !screen.height) out.push('no-screen');
    try {
      var gl = document.createElement('canvas').getContext('webgl');
      var dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg && /SwiftShader|llvmpipe|softpipe|Mesa OffScreen/i.test(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))) out.push('soft-gl');
    } catch (e) {}
    return out;
  }

  function stop(title, text) {
    document.body.className = 'no';
    document.getElementById('t').textContent = title;
    document.getElementById('m').textContent = text;
  }
  // Where the pass goes when this browser gives no cookie back: in front of the address asked for. It is
  // kept, so that the next visit has the same address, finds its files in the cache and skips the work.
  function store(kind, key, value) {
    try {
      var s = window[kind];
      if (value === undefined) return s.getItem(key);
      if (value === null) s.removeItem(key); else s.setItem(key, value);
    } catch (e) {}
    return null;
  }
  function enter(pass) {
    location.replace('/~' + pass + (location.pathname.replace(/^\\/~[^\\/]*/, '') || '/') + location.search + location.hash);
  }
  var kept = store('localStorage', 'tg_pass');
  if (kept) {
    if (parseInt(kept, 10) - Date.now() > ${RENEW_MS} && location.pathname.indexOf('/~' + kept) !== 0) return enter(kept);
    store('localStorage', 'tg_pass', null);
  }
  // Back here moments after a cookie was set: it did not stick. Never go round in circles.
  var lost = Date.now() - store('sessionStorage', 'tg_try') < 30000;

  var found = signals();
  var n = 0, shift = 32 - C.d;
  function work() {
    var end = Date.now() + 40;
    while (Date.now() < end) {
      for (var j = 0; j < 400; j++, n++) if ((h0(C.c + ':' + n) >>> shift) === 0) return send();
    }
    setTimeout(work, 0);
  }
  function send() {
    var x = new XMLHttpRequest();
    x.open('POST', '__guard/verify');
    x.setRequestHeader('Content-Type', 'application/json');
    x.onload = function () {
      if (x.status === 200) {
        var pass = '';
        try { pass = JSON.parse(x.responseText).pass; } catch (e) {}
        if (pass) {
          store('localStorage', 'tg_pass', pass);
          return enter(pass);
        }
        store('sessionStorage', 'tg_try', String(Date.now()));
        return location.replace(location.href);
      }
      if (x.status === 429) return stop('Quá nhiều lượt thử', 'Hãy thử lại sau ít phút.');
      stop('Không thể vào phòng', 'Trang này chỉ dành cho người chơi trên trình duyệt thật. Hệ thống phát hiện trình duyệt đang bị điều khiển tự động (bot, công cụ hoặc AI). Nếu bạn là người chơi, hãy tắt công cụ đó (kể cả DevTools) rồi tải lại trang.');
    };
    x.onerror = function () { stop('Mất kết nối', 'Kiểm tra mạng rồi tải lại trang.'); };
    x.send(JSON.stringify({ c: C.c, t: C.t, d: C.d, s: C.s, n: n, signals: found, path: lost }));
  }
  setTimeout(work, 30);
})();
</script>
</body>
</html>
`;
