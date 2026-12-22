// Deterministic capture of the running dev server (npm run dev must be up).
//   node scripts/capture.mjs shots  [--w 1280 --h 720] [--rarity legendary]
//   node scripts/capture.mjs video  [--w 1280 --h 720] [--rarity legendary]
//   node scripts/capture.mjs voice  [--w 1280 --h 720] [--rarity legendary] [--card 19]
// --rhythm steady|chain|stubborn|hush picks how the seals behave (default steady); --calm asks for less motion;
// --after (video) goes on past the result: the card and the gift fly to their places, then the collection.
// Frames land in screenshots/<mode>/ (--out renames it); video mode also encodes screenshots/proof.mp4
// (or <out>.mp4) with the game's own sound, replayed and recorded in a second pass; voice mode
// screenshots/voice.mp4 with the witch's recorded lines laid under the picture where she said them.
import { chromium } from 'playwright-core';
import { mkdirSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const args = process.argv.slice(2);
const mode = args[0] || 'shots';
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const W = Number(opt('w', 1280));
const H = Number(opt('h', 720));
const rarity = opt('rarity', 'legendary');
const forceCard = opt('card', null);
const rhythm = opt('rhythm', 'steady');
const url = opt('url', 'http://localhost:5173/');
const outDir = path.resolve('screenshots', opt('out', mode));

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].find((p) => existsSync(p));

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const calm = args.includes('--calm'); // as on a device that asks for less motion
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: Number(opt('dpr', 1)), reducedMotion: calm ? 'reduce' : 'no-preference' });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

await page.goto(`${url}?capture=1&turns=9&reset=1`, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
await page.waitForTimeout(800); // textures decode
const gl = await page.evaluate(() => window.__gl);
console.log('renderer:', gl);
if (/swiftshader|llvmpipe|lavapipe/i.test(gl)) console.warn('WARNING: software renderer');
await page.evaluate((r) => { window.__game.state.forceRarity = r; }, rarity);
await page.evaluate((id) => { window.__game.forceRhythm = id; }, rhythm);
if (forceCard !== null) await page.evaluate((c) => { window.__game.state.forceCard = c; }, Number(forceCard));

let frame = 0;
let t0 = 0;
let voiceLog = [];
const step = (n = 1) => page.evaluate((k) => window.__step(k), n);
const shot = async (name) => {
  const f = path.join(outDir, name ?? `frame_${String(frame).padStart(4, '0')}.jpg`);
  await page.screenshot(name ? { path: f } : { path: f, type: 'jpeg', quality: 95 });
  frame++;
  return f;
};
/** Advance `sec` seconds; in video mode grab every frame, otherwise just step. */
const recording = mode === 'video' || mode === 'witch' || mode === 'voice';
const run = async (sec, every = recording) => {
  const n = Math.round(sec * 30);
  for (let i = 0; i < n; i++) {
    await step(1);
    if (every) await shot();
  }
};
const phase = () => page.evaluate(() => window.__game.phase);
const waitPhase = async (p, maxSec = 20) => {
  for (let i = 0; i < maxSec * 30; i++) {
    if ((await phase()) === p) return;
    await step(1);
    if (recording) await shot();
  }
  throw new Error(`timeout waiting for phase ${p}, at ${await phase()}`);
};

/** Hold the seals down one after another like a player would; `each(k)` runs as seal k gives way. */
const holdSeals = async (each = async () => {}) => {
  let broken = 0, was = 'seals';
  await waitPhase('seals');
  for (let i = 0; i < 20 * 30 && broken < 3; i++) {
    await page.evaluate(() => window.__game.press());
    await step(1);
    if (recording) await shot();
    const now = await phase();
    if (was === 'seals' && now === 'busy') await each(++broken);
    was = now;
  }
  await page.evaluate(() => window.__game.release());
};

/** Frames are stepped, not played, so nothing sounds while capturing: note what the game asks for and when. */
const logSounds = () => page.evaluate(() => {
  const a = window.__game.audio;
  const log = (window.__sounds = []);
  const note = (name, args) => log.push({ t: window.__time(), name, args });
  let depth = 0, holds = 0;
  for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(Object.getPrototypeOf(a)))) {
    if (typeof d.value !== 'function' || ['constructor', 'init', 'prepare', 'ok', 'setMuted', 'voiceDuck'].includes(name)) continue;
    a[name] = (...args) => {
      if (!depth) note(name, args);
      if (name === 'charge') {
        const id = holds++;
        return { set: (k) => note('charge.set', [id, k]), end: () => note('charge.end', [id]) };
      }
      depth++;
      try {
        return d.value.apply(a, args);
      } finally {
        depth--;
      }
    };
  }
});

/** Play the noted sounds and lines at their times in a live page and record what comes out. */
const recordSound = async (sounds, lines, from, dur, file) => {
  const live = await browser.newPage();
  await live.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode) connect.call(this, (window.__tap ??= to.context.createMediaStreamDestination()));
      return connect.call(this, to, ...rest);
    };
  });
  await live.goto(`${url}?turns=9&reset=1`);
  await live.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const b64 = await live.evaluate(async ([sounds, lines, from, dur]) => {
    const a = window.__game.audio, v = window.__voice;
    const text = new Map([...v.byText].map(([t, e]) => [e.id, t]));
    await v.warm([...new Set(lines.map((l) => text.get(l.id)))]);
    await a.init();
    const rec = new MediaRecorder(window.__tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const holds = [];
    const play = ({ name, args }) => {
      if (name === 'charge') holds.push(a.charge());
      else if (name.startsWith('charge.')) holds[args[0]][name.slice(7)](args[1]);
      else a[name](...args);
    };
    await new Promise((ok) => { rec.onstart = ok; rec.start(); });
    for (const s of sounds) setTimeout(() => play(s), (s.t - from) * 1000);
    for (const l of lines) setTimeout(() => v.play(text.get(l.id)), (l.t - from) * 1000);
    await new Promise((ok) => setTimeout(ok, dur * 1000));
    await new Promise((ok) => { rec.onstop = ok; rec.stop(); });
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }, [sounds, lines, from, dur]);
  writeFileSync(file, Buffer.from(b64, 'base64'));
  await live.close();
};

if (mode === 'shots') {
  await run(1.8);
  await shot('01_intro.png');
  await page.click('[data-el=enter]');
  await run(1.6);
  await shot('02_doors.png');
  await waitPhase('idle');
  await run(0.4);
  await shot('03_idle.png');
  await page.evaluate(() => window.__game.hoverIndex(6));
  await run(0.5);
  await shot('04_hover.png');
  await page.evaluate(() => window.__game.pickIndex(6));
  await run(1.1);
  await shot('05_approach.png');
  await waitPhase('seals');
  await run(0.3);
  await shot('06_seals.png');
  await holdSeals(async (k) => {
    await run(0.3);
    await shot(`07_seal${k}.png`);
  });
  await run(1.0);
  await shot('08_tremble.png');
  await run(0.6);
  await shot('09_flip.png');
  await waitPhase('result');
  await run(2.5);
  await shot('10_result.png');
  await run(30); // her reading types out along with her voice
  await shot('10b_result_full.png');
  await page.evaluate(() => document.querySelector('[data-next]').click());
  await run(1.0);
  await shot('11_reshuffle.png');
  await waitPhase('idle');
  await run(0.3);
  await shot('12_idle2.png');
} else if (mode === 'witch') {
  // ~20 s of the witch acting: welcome, shuffle, idle life, eyes on the cards, a poke, a reveal
  await run(0.4);
  await page.click('[data-el=enter]');
  await waitPhase('idle');
  await run(2.6);
  await page.evaluate(() => window.__game.hoverIndex(2));
  await run(0.9);
  await page.evaluate(() => window.__game.hoverIndex(8));
  await run(0.9);
  await page.evaluate(() => window.__game.hoverIndex(null));
  await run(0.3);
  await page.evaluate(() => window.__game.pokeWitch());
  await run(2.0);
  await page.evaluate(() => window.__game.pickIndex(5));
  await waitPhase('seals');
  await run(0.5);
  await holdSeals();
  await waitPhase('result');
  await run(1.5);
} else if (mode === 'voice') {
  // ~35 s: her welcome, a poke, picking, the seals, and the first part of a card reading
  t0 = await page.evaluate(() => window.__time());
  await run(0.5);
  await page.click('[data-el=enter]');
  await waitPhase('idle');
  await run(1.2);
  await page.evaluate(() => window.__game.pokeWitch());
  await run(3.2);
  await page.evaluate(() => window.__game.pickIndex(6));
  await waitPhase('seals');
  await run(1.6);
  await holdSeals();
  await waitPhase('result');
  await run(14);
  voiceLog = await page.evaluate(() => window.__voice.log);
} else {
  // ~20 s proof video: intro → enter → deal → pick → seals → flip → gift → result;
  // with --after, on to "Bốc tiếp" (card and gift fly to their places) and the collection
  await logSounds();
  t0 = (await page.evaluate(() => window.__time())) + 1 / 30; // each frame is grabbed after its step
  await run(1.5);
  await page.click('[data-el=enter]');
  await waitPhase('idle');
  await page.evaluate(() => window.__game.hoverIndex(3));
  await run(0.4);
  await page.evaluate(() => window.__game.hoverIndex(6));
  await run(0.5);
  await page.evaluate(() => window.__game.pickIndex(6));
  await waitPhase('seals');
  await run(0.5);
  await holdSeals();
  await waitPhase('result');
  await run(args.includes('--after') ? 1.8 : 3.2);
  if (args.includes('--after')) {
    await page.click('[data-next]');
    await waitPhase('idle');
    await run(0.3);
    await page.click('[data-el=colBtn]');
    await page.waitForFunction(() => document.querySelector('.c-item.got')); // its picture is drawn off the clock
    await run(1.7);
    await page.click('[data-card]');
    await run(1.2);
  }
  const heard = await page.evaluate(() => [window.__sounds, window.__voice.log]);
  await recordSound(...heard, t0, frame / 30, path.join(outDir, 'sound.webm'));
}

console.log(`frames: ${frame} → ${outDir}`);
if (errors.length) console.log('console errors/warnings:\n' + errors.slice(0, 20).join('\n'));
await browser.close();

if (mode === 'witch') {
  // full frame with a close-up of the witch inset at the bottom right
  const mp4 = path.resolve('screenshots', 'witch.mp4');
  const cx = Math.round(W * 0.39), cy = Math.round(H * 0.05), cw = Math.round(W * 0.22);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(outDir, 'frame_%04d.jpg'),
    '-filter_complex', `[0:v]split[a][b];[b]crop=${cw}:${cw}:${cx}:${cy},scale=400:400,pad=406:406:3:3:color=0xE9C26A[z];[a]scale=1280:720[m];[m][z]overlay=W-w-16:H-h-16`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', mp4], { stdio: 'inherit' });
  console.log('video:', mp4);
}
if (mode === 'voice') {
  // picture + each recorded line at the game-clock time she started it (frame 0 = t0)
  const mp4 = path.resolve('screenshots', 'voice.mp4');
  const firstFrameT = t0 + 1 / 30; // each frame is grabbed after its step
  const lines = voiceLog.map((l) => ({ ...l, ms: Math.max(0, Math.round((l.t - firstFrameT) * 1000)) }));
  console.log('voice lines:', lines.map((l) => `${l.id}@${(l.ms / 1000).toFixed(1)}s`).join(' '));
  const inputs = lines.flatMap((l) => ['-i', path.resolve('public', 'voice', `${l.id}.mp3`)]);
  // a line cut off by the next one stops where the next begins
  const parts = lines.map((l, i) => {
    const next = lines[i + 1];
    const cut = next ? `,atrim=0:${((next.ms - l.ms) / 1000).toFixed(3)}` : '';
    return `[${i + 1}:a]aresample=48000${cut},adelay=${l.ms}|${l.ms}[a${i}]`;
  });
  const mix = `${parts.join(';')};${lines.map((_, i) => `[a${i}]`).join('')}amix=inputs=${lines.length}:normalize=0[aout]`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(outDir, 'frame_%04d.jpg'), ...inputs,
    '-filter_complex', `[0:v]scale=1280:-2[v];${mix}`, '-map', '[v]', '-map', '[aout]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20',
    '-c:a', 'aac', '-b:a', '128k', '-shortest', mp4], { stdio: 'inherit' });
  console.log('video:', mp4);
}
if (mode === 'video') {
  const mp4 = path.resolve('screenshots', `${opt('out', 'proof')}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(outDir, 'frame_%04d.jpg'), '-i', path.join(outDir, 'sound.webm'),
    '-vf', W > H ? 'scale=1280:-2' : 'scale=-2:1280', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-shortest', mp4], { stdio: 'inherit' });
  console.log('video:', mp4);
}
