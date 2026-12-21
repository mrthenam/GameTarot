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
import { initCardAssets, frontTexture } from './scene/cards';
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
  await Promise.all([
    document.fonts.load('700 44px "Cormorant Garamond"', 'ĐỊNH MỆNH'),
    document.fonts.load('italic 500 24px "Cormorant Garamond"', 'The Fool'),
    document.fonts.load('600 20px "Cormorant Garamond"', 'Ả'),
  ]).catch(() => {});
  await initCardAssets();

  const stage = new Stage(canvas, capture);
  const audio = new AudioEngine();
  const voice = new Voice(audio, capture);
  void voice.load().then(() => voice.preload(LINES.welcome[0]));
  const deck = new Deck(stage, audio);
  const ui = new UI(document.getElementById('ui')!, cfg, state, audio);
  const game = new Game(stage, deck, ui, audio, voice, state, cfg);
  if (guarded) {
    installGuard(() => {
      stage.renderer.setAnimationLoop(null);
      voice.stop();
      audio.setMuted(true);
    });
  }
  game.bindInput(canvas);
  ui.setIntroTurns(state.turns);
  ui.onEnter(() => void game.enter());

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

  if (capture) {
    window.__time = () => clock.time;
    // Fixed 1/30 s steps driven by the capture script.
    window.__step = async (n = 1) => {
      for (let i = 0; i < n; i++) {
        tick(1 / 30);
        await new Promise((r) => setTimeout(r, 0)); // let tween continuations run
      }
    };
    tick(1 / 30);
  } else {
    let last = performance.now();
    // Weaker phones: when frames keep running long, render fewer pixels so the game stays smooth.
    let frameAvg = 1 / 60;
    let checkIn = 3;
    stage.renderer.setAnimationLoop((now) => {
      const raw = (now - last) / 1000;
      const dt = Math.min(0.05, raw);
      last = now;
      tick(dt);
      if (raw < 0.25) frameAvg += (raw - frameAvg) * 0.05; // a tab coming back from the background doesn't count
      if ((checkIn -= dt) <= 0) {
        checkIn = 2;
        const pr = stage.renderer.getPixelRatio();
        if (frameAvg > 1 / 40 && pr > 1) stage.setPixelRatio(Math.max(1, pr - 0.25));
      }
    });
  }
  // Handles for the capture scripts only: in a release build they would let a script play the game.
  if (import.meta.env.DEV) {
    window.__game = game;
    window.__voice = voice;
  }

  // Warm the card faces in the background so reveals never wait.
  window.setTimeout(() => {
    for (let i = 0; i < 22; i++) void frontTexture(i);
  }, 1500);
  window.__ready = true;
  const loader = document.getElementById('boot');
  loader?.classList.add('done');
  window.setTimeout(() => loader?.remove(), 700);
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
