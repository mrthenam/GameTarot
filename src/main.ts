import '@fontsource/cormorant-garamond/500-italic.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/600-italic.css';
import '@fontsource/cormorant-garamond/700.css';
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import './style.css';
import { clock } from './core/time';
import { guardEnabled, installGuard } from './core/guard';
import { loadConfig, NoServerError } from './game/config';
import { GameState } from './game/state';
import { Stage } from './scene/stage';
import { Deck } from './scene/deck';
import { initCardAssets, warmFace } from './scene/cards';
import { groupReady, progress, startRoom } from './core/assets';
import { TAROT } from './data/tarot';
import { AudioEngine } from './audio/audio';
import { Voice } from './audio/voice';
import { LINES } from './data/lines';
import { UI } from './ui/ui';
import { Game } from './game/game';

declare global {
  interface Window {
    __ready?: boolean;
    __step?: (n?: number) => Promise<void>;
    __game?: Game;
    __voice?: Voice;
    __time?: () => number;
    __gl?: string;
  }
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const capture = import.meta.env.DEV && params.has('capture');
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  const [cfg, guarded] = await Promise.all([loadConfig(), guardEnabled()]);
  document.title = cfg.gameTitle;
  const state = new GameState(cfg);
  const fonts = loadFonts(cfg.gameTitle, cfg.shopName, cfg.subtitle);
  initCardAssets();

  const stage = new Stage(canvas, capture);
  const audio = new AudioEngine();
  const voice = new Voice(audio, capture);
  const deck = new Deck(stage, audio);
  const ui = new UI(document.getElementById('ui')!, cfg, state, audio);
  void state.synced.then(() => ui.refreshCounters());
  const game = new Game(stage, deck, ui, audio, voice, state, cfg);
  let stopped = false;
  if (guarded) {
    installGuard(() => {
      stopped = true;
      stage.renderer.setAnimationLoop(null);
      voice.stop();
      audio.setMuted(true);
    });
  }
  game.bindInput(canvas);
  ui.setIntroTurns(state.turns);
  ui.onEnter(() => void audio.init(), () => void game.enter());

  const resize = () => {
    stage.resize();
    if (game.phase !== 'intro' && game.phase !== 'entering') stage.settleCamera();
  };
  window.addEventListener('resize', resize);
  resize();

  const gl = stage.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  window.__gl = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown';

  const tick = (dt: number) => {
    clock.update(dt);
    deck.update(dt, clock.time);
    stage.update(dt, clock.time);
    stage.render();
  };

  let startLoop = () => {};
  let stepPage = () => {};
  if (capture) {
    window.__time = () => clock.time;
    // Fixed 1/30 s steps driven by the capture script; the page's own animations keep the same time.
    const at = new WeakMap<Animation, number>();
    stepPage = () => {
      for (const a of document.getAnimations()) {
        const t = at.has(a) ? at.get(a)! + 1000 / 30 : 0;
        at.set(a, t);
        if (t === 0) a.pause();
        if (t >= Number(a.effect!.getComputedTiming().endTime)) a.finish();
        else a.currentTime = t;
      }
    };
    window.__step = async (n = 1) => {
      for (let i = 0; i < n; i++) {
        tick(1 / 30);
        stepPage();
        await new Promise((r) => setTimeout(r, 0)); // let tween continuations run
      }
    };
    tick(1 / 30);
  } else {
    let last = performance.now();
    // Weaker phones: when frames keep running long, render fewer pixels so the game stays smooth.
    let frames = 0, slow = 0, spent = 0;
    let before = 0; // mean frame time just before the last drop, while its effect is being judged
    let settled = false;
    const judge = () => {
      const pr = stage.renderer.getPixelRatio();
      const mean = spent / frames;
      if (before && mean > before * 0.93) {
        // no faster with fewer pixels: something else holds it back (a battery saver capping it at
        // 30 fps, say), so take the sharper picture back and leave it
        stage.setPixelRatio(pr + 0.5);
        settled = true;
      }
      before = 0;
      // steadily slow, not a hiccup: at least two frames in five missed a 50 fps pace
      if (!settled && slow > frames * 0.4 && pr > 1) {
        before = mean;
        stage.setPixelRatio(Math.max(1, pr - 0.5));
      }
    };
    startLoop = () => stage.renderer.setAnimationLoop((now) => {
      const raw = (now - last) / 1000;
      const dt = Math.min(0.05, raw);
      last = now;
      tick(dt);
      // one-off stalls (loading, a tab coming back) say nothing about how fast this phone draws
      if (!window.__ready || raw > 0.1) return;
      frames++;
      spent += raw;
      if (raw > 0.022) slow++;
      if (spent > 2.5) {
        judge();
        frames = slow = spent = 0;
      }
    });
  }
  // Handles for the capture scripts only: in a release build they would let a script play the game.
  if (import.meta.env.DEV) {
    window.__game = game;
    window.__voice = voice;
  }

  // ---- the door: everything on it is here, compiled and uploaded before the boot screen lifts
  await Promise.all([fonts, groupReady('door')]);
  startRoom();
  audio.prepare();
  await stage.prewarm(async () => {});
  stage.warmTexture(warmFace());
  for (const t of game.clueTextures) stage.warmTexture(t);
  stage.rehearse();
  await ui.warmResult();
  tick(1 / 60);
  if (!stopped) startLoop();
  const loader = document.getElementById('boot');
  loader?.classList.add('done');
  ui.introIn();
  stepPage(); // when capturing, hold it at its first frame
  window.setTimeout(() => loader?.remove(), 700);

  // ---- the room: the player may tap already, but the door only opens onto a finished room
  const lines = voice.load().then(() => voice.warm([LINES.welcome[0]]));
  const meter = window.setInterval(() => ui.setRoomProgress(progress('room')), 120);
  await groupReady('room');
  await stage.prewarm(nextFrame);
  await game.readyNextCard();
  window.clearInterval(meter);
  ui.roomReady();
  window.__ready = true;
  void lines.then(() => voice.warm(Object.values(LINES).flat(2).filter(Boolean)));
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * The fonts of the first screen and the card faces. Fonts come in pieces by alphabet, so ask with the
 * very words that will show: otherwise Vietnamese letters fall back to another font on a slow line.
 */
async function loadFonts(title: string, shop: string, subtitle: string) {
  const serif = '"Cormorant Garamond"';
  const sans = '"Be Vietnam Pro"';
  const names = TAROT.map((c) => c.nameVi.toUpperCase()).join('');
  const all = Promise.all([
    document.fonts.load(`700 44px ${serif}`, title + names),
    document.fonts.load(`600 20px ${serif}`, shop.toUpperCase() + 'Ả'),
    document.fonts.load(`italic 500 24px ${serif}`, `${subtitle}The Fool`),
    document.fonts.load(`600 18px ${sans}`, 'Bước vào phòng'),
    document.fonts.load(`400 14px ${sans}`, 'Hôm nay bạn có lượt bốc bài'),
  ]);
  await Promise.race([all.then(() => {}, () => {}), new Promise<void>((r) => setTimeout(r, 6000))]);
}

boot().catch((e) => {
  console.error(e);
  const loader = document.getElementById('boot');
  if (e instanceof NoServerError && loader) {
    loader.innerHTML = `<div class="boot-moon">☾</div>
      <div class="boot-text boot-down">Chưa kết nối được kho quà.<br>Bạn kiểm tra mạng rồi thử lại nhé, lượt bốc vẫn còn nguyên.</div>
      <button class="btn primary" type="button">Thử lại</button>`;
    loader.querySelector('button')!.addEventListener('click', () => location.reload());
    return;
  }
  loader?.remove();
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#fff;position:fixed;inset:20px;white-space:pre-wrap">${String(e?.stack || e)}</pre>`);
});
