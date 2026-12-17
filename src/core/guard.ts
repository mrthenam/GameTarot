// In-game half of the bot guard (server/botguard.mjs). The server already turned bots, tools and
// automated browsers away at the door; this watches the session itself:
// - synthetic input (element.click(), dispatchEvent from injected scripts) never reaches the game;
// - a mouse click that lands with no hand movement before it (the cursor jumps straight onto the
//   target, the way AI agents and automation tools click) is dropped; a hand that moved there is fine;
// - every few seconds it re-checks for a driven browser (navigator.webdriver, a DevTools-protocol
//   client listening to the console, as AI browser agents and Playwright are).
// Three dropped clicks or one driven-browser sign end the session: the game locks and the server
// voids this browser's pass. Touch and pen input are left alone.

const BASE = import.meta.env.BASE_URL;
/** Pixels between two pointer samples that counts as a jump rather than a hand moving. */
const JUMP = 30;
const STRIKES = 3;
const INPUT = [
  'pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'mousedown', 'mouseup', 'mousemove',
  'click', 'dblclick', 'contextmenu', 'keydown', 'keyup', 'touchstart', 'touchmove', 'touchend', 'wheel',
] as const;
const PRESS = new Set(['pointerup', 'mousedown', 'mouseup', 'click', 'dblclick']);

/** Is the guard on? The server says so; with no server (static hosting) it runs in release builds. */
export async function guardEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}__guard/status`, { cache: 'no-store' });
    if (res.ok) return !!((await res.json()) as { enabled?: boolean }).enabled;
  } catch {
    /* no guard on this server */
  }
  return import.meta.env.PROD;
}

/** Signs that a program drives this browser, or null. Same checks as the challenge page. */
function driven(): string | null {
  if (navigator.webdriver) return 'webdriver';
  // A DevTools-protocol client serializes console arguments, which formats the error's stack.
  const E = Error as unknown as { prepareStackTrace?: (e: Error, st: unknown[]) => unknown };
  const prev = E.prepareStackTrace;
  let hit = false;
  try {
    E.prepareStackTrace = (e, st) => {
      hit = true;
      return prev ? prev(e, st) : String(e);
    };
    console.debug(new Error('guard'));
  } finally {
    E.prepareStackTrace = prev;
  }
  return hit ? 'cdp' : null;
}

export function installGuard(onLock: () => void) {
  let locked = false;
  let strikes = 0;
  let dropping = false; // the rest of a dropped press (up, click) is dropped too
  let seen = false; // any mouse movement yet
  let lastX = 0;
  let lastY = 0;
  let samples: number[] = []; // times of recent mouse samples
  let jumped = true; // the cursor reached its spot in one jump
  let overlay: HTMLElement | null = null;

  const lock = (reason: string) => {
    if (locked) return;
    locked = true;
    window.clearInterval(timer);
    overlay = document.createElement('div');
    overlay.setAttribute('role', 'alertdialog');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px 16px;'
      + 'background:rgba(7,4,13,.94);color:#e8dcc0;text-align:center;font:15px/1.55 "Be Vietnam Pro",system-ui,sans-serif';
    overlay.innerHTML = `<div style="max-width:30em">
      <div style="font-size:40px;color:#c77">☾</div>
      <h2 style="margin:8px 0 6px;font:600 22px/1.3 'Cormorant Garamond',Georgia,serif;color:#f3d28a">Phiên chơi đã dừng</h2>
      <p style="margin:0 0 18px;color:#b9a9cf">Hệ thống phát hiện thao tác tự động (bot, công cụ hoặc AI điều khiển trình duyệt). Nếu bạn là người chơi, hãy tắt công cụ đó (kể cả DevTools), chờ ít phút rồi tải lại trang.</p>
      <button class="btn primary" data-reload>Tải lại trang</button>
    </div>`;
    overlay.querySelector('[data-reload]')!.addEventListener('click', () => location.reload());
    document.body.append(overlay);
    void fetch(`${BASE}__guard/flag`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
      keepalive: true,
    }).catch(() => {});
    onLock();
  };
  const strike = (reason: string) => {
    if (++strikes >= STRIKES) lock(reason);
  };
  const drop = (e: Event) => {
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };

  const track = (e: PointerEvent) => {
    const t = e.timeStamp;
    const step = Math.hypot(e.clientX - lastX, e.clientY - lastY);
    // a real mouse that stays put sends nothing; a "move" onto the same spot is a script re-aiming
    if (seen && step < 1) return;
    samples = samples.filter((s) => t - s < 300);
    // a hand gets somewhere in small steps; a script puts the cursor there in one
    jumped = samples.length < 2 && (!seen || step > JUMP);
    samples.push(t);
    seen = true;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  /** Should this mouse press be dropped? */
  const jumpClick = (e: PointerEvent) => {
    if (!seen) {
      strike('no-movement'); // the cursor may rest on the page since it loaded: let it through
      return false;
    }
    if (!jumped && Math.hypot(e.clientX - lastX, e.clientY - lastY) <= 2) return false;
    strike('jump-click');
    return true;
  };

  const watch = (e: Event) => {
    if (locked) {
      if (!overlay?.contains(e.target as Node)) drop(e);
      return;
    }
    if (!e.isTrusted) {
      drop(e);
      if (e.type === 'pointerdown' || e.type === 'click' || e.type === 'keydown') strike('synthetic');
      return;
    }
    const mouse = e instanceof PointerEvent && e.pointerType === 'mouse';
    if (e.type === 'pointermove') {
      if (mouse) track(e);
      return;
    }
    if (e.type === 'pointerdown' || e.type === 'keydown') dropping = mouse && jumpClick(e as PointerEvent);
    if (dropping && (e.type === 'pointerdown' || PRESS.has(e.type))) drop(e);
  };
  for (const type of INPUT) {
    const passive = type.startsWith('touch') || type === 'wheel';
    window.addEventListener(type, watch, { capture: true, passive });
  }

  const check = () => {
    const why = driven();
    if (why) lock(why);
  };
  const timer = window.setInterval(check, 2500);
  check();
}
