// DOM overlay: HUD, witch speech bubble, hints, result panel, wallet & collection.
import { clock, ease } from '../core/time';
import { TAROT } from '../data/tarot';
import { RARITY, type GameConfig, type Milestone } from '../game/config';
import type { DrawResult, GameState, WalletItem } from '../game/state';
import type { AudioEngine } from '../audio/audio';
import { cardBackUrl, cardFaceUrl } from '../scene/cards';
import { buzz, calm } from '../core/feel';
import { CURVE, growFrom, play, rise, sheen } from './motion';

const iconModules = import.meta.glob('../assets/icons/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export function iconUrl(name: string): string {
  return iconModules[`../assets/icons/${name}.webp`] ?? iconModules['../assets/icons/giftbox.webp'];
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtDate = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
export const fmtCountdown = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const SVG = {
  bag: '<svg viewBox="0 0 24 24"><path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  cards: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="10" height="15" rx="1.5" transform="rotate(-8 8.5 12.5)"/><rect x="10" y="4" width="10" height="15" rx="1.5" transform="rotate(8 15 11.5)"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="m17 9 5 6m0-6-5 6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  // two pictures in one: the tick draws itself over the copy sign once the code is copied
  copy: '<svg viewBox="0 0 24 24"><g class="ic-copy"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></g><path class="ic-ok" pathLength="1" d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
};

/** The places in the HUD that things leave from and come home to. */
export type Pocket = 'turns' | 'wallet' | 'col';

export class UI {

  private cfg: GameConfig;
  private state: GameState;
  private audio: AudioEngine;
  private el: Record<string, HTMLElement> = {};
  private bubbleToken = 0;
  private hintText = '';
  /** Where her speech bubble goes on phones: above the hint line, or under the HUD during a reveal. */
  bubbleTop = false;
  private bubbleW = 0; // measured when the text changes: reading it every frame forces a layout
  private bubbleAt = '';
  private toastTimer = 0;
  /** The overlay on its way out, and the gifts the player has already seen in the bag. */
  private leaving: Animation[] | null = null;
  private seen: WeakSet<WalletItem>;
  /** Card faces shown in the collection already: only new ones turn over. */
  private faces = new Map<number, string>();
  private colScroll = 0;
  /** What the sheet shows. It scrolls inside the sheet, so the close button stays put. */
  private page: HTMLElement | null = null;
  /** The card won since the collection was last open. */
  private newCard: number | null = null;

  constructor(root: HTMLElement, cfg: GameConfig, state: GameState, audio: AudioEngine) {

    this.cfg = cfg;
    this.state = state;
    this.audio = audio;
    this.seen = new WeakSet(state.data.wallet);
    root.innerHTML = `
      <div class="intro" data-el="intro">
        <div class="intro-inner">
          <div class="intro-moon">☾</div>
          ${cfg.shopName ? `<div class="intro-shop">${esc(cfg.shopName)}</div>` : ''}
          <h1>${esc(cfg.gameTitle)}</h1>
          <p>${esc(cfg.subtitle)}</p>
          <button class="btn primary big" data-el="enter">Bước vào phòng</button>
          <div class="intro-turns" data-el="introTurns"></div>
        </div>
      </div>
      <header class="hud" data-el="hud">
        <div class="hud-left">
          <div class="turns">
            <span class="cap">Lượt bốc</span>
            <div class="orbs" data-el="orbs"></div>
          </div>
          <div class="pity" data-el="pity" title="Khi đầy, lá tiếp theo chắc chắn từ Hiếm trở lên">
            <span class="cap">Năng lượng vũ trụ</span>
            <div class="bar"><i data-el="pityFill"></i></div>
          </div>
        </div>
        <div class="hud-right">
          <button class="icon-btn" data-el="walletBtn" aria-label="Túi quà">${SVG.bag}<b data-el="walletBadge"></b></button>
          <button class="icon-btn" data-el="colBtn" aria-label="Bộ sưu tập">${SVG.cards}<b class="always" data-el="colBadge"></b></button>
          <button class="icon-btn" data-el="soundBtn" aria-label="Âm thanh">${SVG.sound}</button>
        </div>
      </header>
      <div class="bubble" data-el="bubble"><span data-el="bubbleText"></span></div>
      <div class="hint" data-el="hint"></div>
      <aside class="result" data-el="result"></aside>
      <div class="modal" data-el="modal"><div class="sheet" data-el="sheet"><button class="icon-btn close" data-close aria-label="Đóng">${SVG.close}</button></div></div>
      <div class="toast" data-el="toast"></div>
    `;
    root.querySelectorAll<HTMLElement>('[data-el]').forEach((e) => (this.el[e.dataset.el!] = e));
    this.el.walletBtn.addEventListener('click', () => { this.audio.click(); this.openWallet(); });
    this.el.colBtn.addEventListener('click', () => { this.audio.click(); this.openCollection(); });
    this.el.soundBtn.addEventListener('click', () => {
      this.audio.setMuted(!this.audio.muted);
      this.el.soundBtn.innerHTML = this.audio.muted ? SVG.mute : SVG.sound;
    });
    this.el.modal.addEventListener('click', (e) => { if (e.target === this.el.modal) this.closeModal(); });
    this.el.sheet.querySelector('[data-close]')!.addEventListener('click', () => this.closeModal());
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeModal(); });
    window.addEventListener('resize', () => (this.bubbleW = 0));
    this.refreshCounters();
  }

  // ------------------------------------------------------------ intro
  /** `tap`: the button was pressed (sound may start now); `go`: the room is ready and the door opens. */
  onEnter(tap: () => void, go: () => void) {
    this.el.enter.addEventListener('click', () => {
      tap();
      this.wantsIn = true;
      if (this.roomIn) go();
      else this.setRoomProgress(this.roomP);
    });
    this.enterNow = go;
  }
  private wantsIn = false;
  private roomIn = false;
  private roomP = 0;
  private enterNow = () => {};

  /**
   * The room's pictures are still coming (0..1). A player who taps early sees how far along they are,
   * and the door opens by itself once the room is there: never into an empty one.
   */
  setRoomProgress(p: number) {
    this.roomP = p;
    if (this.roomIn) return;
    const b = this.el.enter;
    b.style.setProperty('--p', `${Math.round(p * 100)}%`);
    b.classList.toggle('loading', this.wantsIn);
    b.textContent = this.wantsIn ? `Đang thắp nến… ${Math.round(p * 100)}%` : 'Bước vào phòng';
  }
  roomReady() {
    this.roomIn = true;
    this.el.enter.classList.remove('loading');
    this.el.enter.textContent = 'Bước vào phòng';
    if (this.wantsIn) this.enterNow();
  }

  /** Lay out and paint the result panel once behind the boot screen, so its first real showing doesn't stall. */
  async warmResult() {
    const p = this.el.result;
    p.innerHTML = `<div class="r-head"><span class="r-rarity">✦ Hiếm</span><span class="r-new">Lá mới · 1/22</span></div>
      <div class="r-title"><span class="r-num">XVII</span><h2 class="r-name">Ngôi Sao</h2><span class="r-en">The Star</span></div>
      <div class="r-keys"><span>Hy vọng</span></div><p class="r-msg"><span class="lit">${esc(TAROT[17].message)}</span></p>
      <div class="gift"><div class="g-row"><div class="g-text"><div class="g-cap">Quà của bạn</div><div class="g-name">Ưu đãi</div>
      <div class="g-desc">Nhận tại quầy</div></div></div><button class="v-code" tabindex="-1"><span>TAROT</span>${SVG.copy}</button></div>
      <div class="r-actions"><button class="btn primary" tabindex="-1">Bốc tiếp</button><button class="btn ghost" tabindex="-1">Túi quà</button></div>`;
    p.classList.add('on');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    p.classList.remove('on');
    p.innerHTML = '';
  }
  setIntroTurns(n: number) {
    this.el.introTurns.textContent = n > 0 ? `Hôm nay bạn có ${n} lượt bốc bài` : 'Bạn đã dùng hết lượt hôm nay';
  }
  /** The boot screen lifts: the moon rises, the words follow and moonlight passes over the name once. */
  introIn() {
    const q = (s: string) => this.el.intro.querySelector<HTMLElement>(s);
    const h1 = q('h1')!;
    rise(q('.intro-moon'), 0, 0.95, 34);
    rise(h1, 0.08, 0.75, 16);
    rise(q('.intro-shop'), 0.2, 0.6);
    rise(q('p'), 0.26, 0.6);
    rise(this.el.enter, 0.12, 0.5, 12);
    rise(this.el.introTurns, 0.36, 0.5);
    if (calm) return;
    // The moonlight is a pale copy of the name on top of it, its letters lighting up and fading in turn:
    // only opacity changes. (Moving a gradient through the letters cost a 120 ms stall at its first frame.)
    // Each letter is put exactly where the real one stands, however the name is spaced or wrapped.
    const name = h1.firstChild as Text;
    name.data = name.data.normalize('NFC');
    const box = h1.getBoundingClientRect();
    const at = document.createRange();
    const pale = document.createElement('span');
    pale.className = 'moonlit';
    pale.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < name.data.length; i++) {
      if (!name.data[i].trim()) continue;
      at.setStart(name, i);
      at.setEnd(name, i + 1);
      const r = at.getBoundingClientRect();
      const l = document.createElement('span');
      l.textContent = name.data[i];
      l.style.cssText = `left: ${r.left - box.left}px; top: ${r.top - box.top}px; line-height: ${r.height}px`;
      pale.append(l);
    }
    h1.append(pale);
    const last = [...pale.children]
      .map((l, i) => play(l, [{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { dur: 0.62, delay: 0.5 + i * 0.05, ease: 'ease-in-out' }))
      .pop();
    if (last) last.onfinish = () => pale.remove();
    window.addEventListener('resize', () => pale.remove(), { once: true });
  }

  /**
   * The door opens and takes the words with it: each leaf carries away its half of them. Returns what
   * to call as the door turns (0..1), so the two stay together.
   */
  partIntro(): (k: number, angle: number) => void {
    const e = this.el.intro;
    e.style.pointerEvents = 'none';
    const halves: HTMLElement[] = [];
    const split = () => {
      const inner = e.querySelector<HTMLElement>('.intro-inner')!;
      const moon = getComputedStyle(inner.querySelector('.intro-moon')!).transform;
      for (const side of ['left', 'right']) {
        const h = inner.cloneNode(true) as HTMLElement;
        h.classList.add('half', side);
        h.setAttribute('aria-hidden', 'true');
        const m = h.querySelector<HTMLElement>('.intro-moon')!;
        m.style.animation = 'none'; // it stops floating where it is
        m.style.transform = moon;
        halves.push(h);
      }
      inner.replaceWith(...halves);
    };
    return (k, angle) => {
      if (!k || e.style.display === 'none') return;
      if (!calm && !halves.length) split(); // only once it moves: at rest the cut would show as a hairline
      const gone = Math.min(1, k / 0.42);
      e.style.opacity = String(1 - gone * gone);
      halves.forEach((h, i) => (h.style.transform = `rotateY(${i ? -angle : angle}rad)`));
      if (gone < 1) return;
      e.style.display = 'none';
      e.replaceChildren();
    };
  }
  showHud() {
    this.el.hud.classList.add('on');
  }

  // ------------------------------------------------------------ counters
  setTurns(n: number, pop = false) {
    const max = Math.max(this.cfg.turnsPerDay, n);
    const lamps = max <= 6 ? max : 0;
    const orbs = this.el.orbs;
    let num = orbs.querySelector<HTMLElement>('.num');
    if (!num || orbs.children.length !== lamps + 1) {
      orbs.innerHTML = `${Array.from({ length: lamps }, (_, i) => `<i class="${i < n ? 'full' : ''}"></i>`).join('')}<span class="num">${n}</span>`;
    } else {
      // the same lamps: the ones that change go out or light up (style.css)
      orbs.querySelectorAll('i').forEach((o, i) => o.classList.toggle('full', i < n));
      const was = Number(num.textContent);
      num.textContent = String(n);
      if (was !== n) rise(num, 0, 0.3, n < was ? -9 : 9);
    }
    if (pop) {
      orbs.classList.remove('pop');
      void orbs.offsetWidth;
      orbs.classList.add('pop');
    }
  }
  /** `pockets`: also the bag and the collection; a prize still on the table is counted when it lands there. */
  refreshCounters(pockets = true) {
    const s = this.state;
    const max = s.pityMax;
    this.el.pity.style.display = max > 0 ? '' : 'none';
    this.el.pityFill.style.transform = `scaleX(${max > 0 ? Math.min(1, s.pity / max) : 0})`;
    this.el.pity.classList.toggle('ready', s.pityReady);
    if (!pockets) return;
    this.count('wallet');
    this.count('col');
  }

  private count(which: 'wallet' | 'col') {
    if (which === 'col') {
      this.el.colBadge.textContent = `${this.state.collectedCount}/22`;
      const ready = this.state.rewardReady; // enough cards for a gift: it waits in the bag
      this.el.walletBtn.classList.toggle('reward', ready);
      this.el.walletBtn.setAttribute('aria-label', ready ? 'Túi quà, có phần thưởng chờ nhận' : 'Túi quà');
    } else this.el.walletBadge.textContent = String(this.state.data.wallet.length || '');
  }

  /** Where a pocket is on the screen: camera coordinates (-1..1) and its height in px. */
  spot(which: Pocket): { x: number; y: number; px: number } {
    const lamps = this.el.orbs.querySelectorAll('i');
    const el = which === 'wallet' ? this.el.walletBtn : which === 'col' ? this.el.colBtn : lamps[[...lamps].filter((o) => o.matches('.full')).length] ?? this.el.orbs;
    const r = el.getBoundingClientRect();
    return { x: ((r.left + r.width / 2) / window.innerWidth) * 2 - 1, y: 1 - ((r.top + r.height / 2) / window.innerHeight) * 2, px: r.height };
  }

  /** The card or the gift has landed in its pocket: the button catches it and its count goes up. */
  receive(which: 'wallet' | 'col', color: string) {
    const btn = which === 'wallet' ? this.el.walletBtn : this.el.colBtn;
    const badge = which === 'wallet' ? this.el.walletBadge : this.el.colBadge;
    const was = badge.textContent;
    this.count(which); // the other one may still be on its way
    const ring = document.createElement('i');
    ring.className = 'ring';
    ring.style.setProperty('--tier', color);
    btn.append(ring);
    play(ring, [{ opacity: 1, scale: '.85' }, { opacity: 0, scale: '1.9' }], { dur: 0.6 }).onfinish = () => ring.remove();
    play(btn, [{ scale: '1' }, { scale: '1.16', offset: 0.3 }, { scale: '1' }], { dur: 0.45 });
    if (!was && badge.textContent) play(badge, [{ opacity: 0, scale: '.3' }, { opacity: 1, offset: 0.25 }, { opacity: 1, scale: '1' }], { dur: 0.4 });
    else if (badge.textContent !== was) play(badge, [{ scale: '1.5' }, { scale: '1' }], { dur: 0.4 }); // never out of sight
  }

  // ------------------------------------------------------------ witch bubble
  /** Typewriter speech bubble near the witch; driven by the game clock. */
  /** Type `text` into her speech bubble (over `typeSec`, e.g. the length of the recorded line), then keep it up `hold` s. */
  async say(text: string, hold = 3.2, typeSec?: number) {
    const token = ++this.bubbleToken;
    const b = this.el.bubble, t = this.el.bubbleText;
    b.classList.add('on');
    t.textContent = '';
    const chars = [...text];
    await clock.tween(typeSec ?? Math.min(2.2, chars.length * 0.03), (_, raw) => {
      if (token !== this.bubbleToken) return;
      const now = chars.slice(0, Math.ceil(raw * chars.length)).join('');
      if (now === t.textContent) return;
      t.textContent = now;
      this.bubbleW = 0;
    }, ease.linear);
    await clock.wait(hold);
    if (token === this.bubbleToken) b.classList.remove('on');
  }
  hush() {
    this.bubbleToken++;
    this.el.bubble.classList.remove('on');
  }
  placeBubble(x: number, y: number) {
    const b = this.el.bubble;
    if (!b.classList.contains('on')) return;
    const w = window.innerWidth;
    const narrow = w < 700;
    this.bubbleW ||= b.offsetWidth || 280;
    let left = narrow ? (w - this.bubbleW) / 2 : x + 70;
    left = Math.round(Math.max(12, Math.min(w - this.bubbleW - 12, left)));
    // phones: above the hint line, clear of the fan; during a reveal the card is there, so over her head
    const top = !narrow ? `${Math.round(Math.max(70, y - 60))}px` : this.bubbleTop ? '76px' : '';
    const at = `${left}|${top}|${narrow}`;
    if (at === this.bubbleAt) return;
    this.bubbleAt = at;
    b.style.left = `${left}px`;
    b.style.top = top;
    b.style.bottom = top ? '' : '96px';
    b.classList.toggle('narrow', narrow);
  }

  // ------------------------------------------------------------ hint line
  hint(text: string | null, urgent = false) {
    const h = this.el.hint;
    if (!text) {
      h.classList.remove('on');
      this.hintText = '';
      return;
    }
    if (text !== this.hintText) {
      // new words come up into the line; a countdown ticking over just ticks
      const said = (t: string) => t.replace(/[\d:]+/g, '#');
      const fresh = h.classList.contains('on') && said(text) !== said(this.hintText);
      h.innerHTML = `<span>${text}</span>`;
      if (fresh) rise(h.firstElementChild, 0, 0.24, 8);
    }
    this.hintText = text;
    h.classList.add('on');
    h.classList.toggle('urgent', urgent);
  }

  toast(msg: string) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), 1800);
  }

  /** Copy the code on a button and say so on the button itself. */
  private copy(btn: HTMLElement) {
    const code = btn.dataset.copy!;
    const done = () => {
      btn.classList.add('copied');
      this.toast('Đã sao chép mã quà');
      window.setTimeout(() => btn.classList.remove('copied'), 1600);
    };
    navigator.clipboard?.writeText(code).then(done, () => this.toast(code));
  }

  // ------------------------------------------------------------ result
  /**
   * The reading and the gift; resolves when the player draws again. `speech` is when her recorded
   * reading starts and how long it runs (s from now): the whole reading is on the panel at once and
   * each word lights up as she says it, so nothing scrolls and the gift stays in view.
   */
  showResult(r: DrawResult, turnsLeft: number, speech?: { delay: number; dur: number } | null): Promise<void> {
    const rar = RARITY[r.prize.rarity];
    const card = r.card;
    const p = this.el.result;
    p.style.setProperty('--tier', rar.color);
    p.className = `result tier-${r.prize.rarity}`;
    const item = r.item;
    if (r.newCard) this.newCard = card.id;
    const words = card.message.split(' ');
    const code = item.code
      ? `<button class="v-code" data-copy="${esc(item.code)}" aria-label="Sao chép mã ${esc(item.code)}">
           <span>${esc(item.code)}</span>${SVG.copy}
         </button>
         <div class="v-meta">${item.expires ? `Hạn dùng ${fmtDate(item.expires)} · ` : ''}${esc(this.cfg.redeemNote)}</div>`
      : '';
    const extra = r.prize.extraTurns > 0 ? `<div class="extra">+${r.prize.extraTurns} lượt bốc đã được cộng</div>` : '';
    const goal = r.newCard && this.state.milestones.find((m) => m.cards === this.state.collectedCount && this.state.progress(m) === 'ready');
    const next = turnsLeft > 0 ? `Bốc tiếp <span>· còn ${turnsLeft} lượt</span>` : 'Quay lại căn phòng';
    p.innerHTML = `
      <div class="r-head">
        <span class="r-rarity">✦ ${rar.label}</span>
        ${r.newCard ? `<span class="r-new">Lá mới · ${this.state.collectedCount}/22</span>` : ''}
      </div>
      <div class="r-title">
        <span class="r-num">${card.numeral}</span>
        <h2 class="r-name">${esc(card.nameVi)}</h2>
        <span class="r-en">${esc(card.nameEn)}</span>
      </div>
      <div class="r-keys">${card.keywords.map((k) => `<span>${esc(k)}</span>`).join('')}</div>
      <p class="r-msg" data-msg>${words.map((w) => `<span>${esc(w)}</span>`).join(' ')}</p>
      <div class="gift">
        <div class="g-row">
          <img src="${iconUrl(r.prize.icon)}" alt="">
          <div class="g-text">
            <div class="g-cap">Quà của bạn</div>
            <div class="g-name">${esc(r.prize.name)}</div>
            <div class="g-desc">${esc(r.prize.desc)}</div>
          </div>
        </div>
        ${extra}${code}
      </div>
      ${goal ? `<button class="r-goal" data-wallet><img src="${iconUrl(goal.icon)}" alt=""><span><b>Bạn đã đủ ${goal.cards} lá bài!</b> Mở Túi quà để nhận ${esc(goal.name)}.</span></button>` : ''}
      <div class="r-actions">
        <button class="btn primary" data-next>${next}</button>
        ${item.code || goal ? `<button class="btn ghost${goal ? ' reward' : ''}" data-wallet>Túi quà</button>` : ''}
      </div>`;
    p.querySelector<HTMLElement>('[data-copy]')?.addEventListener('click', (e) => this.copy(e.currentTarget as HTMLElement));
    p.querySelectorAll<HTMLElement>('[data-wallet]').forEach((b) => b.addEventListener('click', () => this.openWallet(b)));
    p.classList.add('on');
    p.scrollTop = 0;
    const portrait = window.innerWidth < window.innerHeight;
    void clock.tween(0.6, (k) => {
      p.style.opacity = String(k);
      if (!calm) p.style.transform = portrait ? `translateY(${(1 - k) * 40}px)` : `translateX(${(1 - k) * 40}px)`;
    }, ease.outCubic);
    this.unfold(p, rar.tier, item.code);

    // Light the words up with her voice, paced by their length; without a recording, at reading pace.
    const spans = [...p.querySelectorAll<HTMLElement>('[data-msg] span')];
    const ends: number[] = [];
    let acc = 0;
    for (const w of words) ends.push((acc += w.length + 1) / (card.message.length + 1));
    let lit = 0;
    let reading = true;
    const sec = speech ? speech.dur * 0.96 : card.message.length * 0.045;
    void clock.tween(sec, (_, raw) => {
      if (!reading) return;
      while (lit < spans.length && ends[lit] - 1 / words.length <= raw) spans[lit++].classList.add('lit');
    }, ease.linear, speech ? speech.delay : 0.3).then(() => spans.forEach((s) => s.classList.add('lit')));
    return new Promise((resolve) => {
      p.querySelector<HTMLElement>('[data-next]')!.addEventListener('click', () => {
        this.audio.click();
        reading = false;
        resolve();
      }, { once: true });
    });
  }

  /**
   * The panel's parts, in the order they matter, ending with the gift: its box opens from the middle
   * like the door and the curtains did, and the code is written out. The buttons are there from the start.
   */
  private unfold(p: HTMLElement, tier: number, code: string | null) {
    const q = (s: string) => p.querySelector<HTMLElement>(s);
    [...q('.r-head')!.children].forEach((c, i) => play(c, [{ opacity: 0, scale: '.8' }, { opacity: 1, scale: '1' }], { dur: 0.36, delay: 0.1 + i * 0.1 }));
    rise(q('.r-title'), 0.14, 0.46, 12);
    rise(q('.r-keys'), 0.22);
    rise(q('.r-msg'), 0.28);
    const gift = q('.gift')!;
    const box = 0.36;
    play(gift, [{ opacity: 0, transform: 'scaleX(.02)' }, { opacity: 1, offset: 0.2 }, { opacity: 1, transform: 'none' }], { dur: 0.6, delay: box, pseudo: '::before' });
    play(gift.querySelector('img')!, [{ opacity: 0, scale: '.4', rotate: '-16deg' }, { opacity: 1, scale: '1', rotate: '0deg' }], { dur: 0.5, delay: box + 0.2 }); // the box has opened past it
    rise(q('.g-text'), box + 0.16);
    rise(q('.extra'), box + 0.24);
    if (code) {
      play(q('.v-code')!, [{ opacity: 0 }, { opacity: 1 }], { dur: 0.24, delay: box + 0.2, ease: 'linear' });
      play(q('.v-code span')!, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }], { dur: 0.42, delay: box + 0.3, ease: `steps(${code.length})` });
      rise(q('.v-meta'), box + 0.42, 0.36, 6);
    }
    if (tier) sheen(gift, box + 0.55);
    const goal = q('.r-goal');
    if (!goal) return;
    rise(goal, box + 0.5, 0.5, 14);
    sheen(goal, box + 0.9);
  }

  /** Top of the result panel in px when it sits under the card (portrait), else null. */
  resultTop(): number | null {
    const p = this.el.result;
    return p.classList.contains('on') && window.innerWidth < window.innerHeight ? p.offsetTop : null;
  }

  async hideResult() {
    const p = this.el.result;
    const portrait = window.innerWidth < window.innerHeight;
    await clock.tween(0.35, (k) => {
      p.style.opacity = String(1 - k);
      if (!calm) p.style.transform = portrait ? `translateY(${k * 60}px)` : `translateX(${k * 60}px)`;
    }, ease.inCubic);
    p.classList.remove('on');
  }

  // ------------------------------------------------------------ modals
  /** `from`: the button it opens from (none: the sheet is open already and only its contents change). */
  /**
   * `from`: the button that opens the sheet, which grows out of it. Without it the sheet is open already and
   * changes to other contents at the same size, the old ones fading behind the new.
   */
  private openModal(html: string, from?: HTMLElement) {
    const { modal, sheet } = this.el;
    if (this.leaving) this.shutModal();
    sheet.style.minHeight = from ? '' : `${sheet.offsetHeight}px`;
    const old = this.page;
    const page = (this.page = document.createElement('div'));
    page.className = 'page';
    page.innerHTML = html;
    sheet.querySelectorAll('.old, .fly').forEach((p) => p.remove());
    if (from) old?.remove();
    else if (old) {
      old.classList.add('old');
      play(old, [{ opacity: 1 }, { opacity: 0 }], { dur: 0.14, ease: 'linear', hold: true }).onfinish = () => old.remove();
    }
    sheet.append(page);
    modal.classList.add('on');
    if (from) {
      const b = from.getBoundingClientRect(), s = sheet.getBoundingClientRect();
      sheet.style.transformOrigin = `${b.left + b.width / 2 - s.left}px ${b.top + b.height / 2 - s.top}px`;
      play(modal, [{ opacity: 0 }, { opacity: 1 }], { dur: 0.18, ease: 'linear' });
      play(sheet, [{ scale: '.86' }, { scale: '1' }], { dur: 0.36 });
    }
    return page;
  }

  closeModal() {
    const { modal, sheet } = this.el;
    if (this.leaving || !modal.classList.contains('on')) return;
    modal.classList.add('leaving'); // the game underneath can be played again right away
    this.leaving = [
      play(modal, [{ opacity: 1 }, { opacity: 0 }], { dur: 0.16, ease: 'linear', hold: true }),
      play(sheet, [{ scale: '1' }, { scale: '.92' }], { dur: 0.16, ease: CURVE.in, hold: true }),
    ];
    this.leaving[0].onfinish = () => this.shutModal();
  }

  private shutModal() {
    this.el.modal.classList.remove('on', 'leaving');
    this.leaving?.forEach((a) => a.cancel());
    this.leaving = null;
  }

  /** The gifts for collecting 7, 14 and all 22 cards, and how far the player is. Empty when none are on offer. */
  private quest(): string {
    const { state } = this;
    const have = state.collectedCount;
    const list = state.milestones.map((m) => ({ m, at: state.progress(m) }));
    if (!list.length) return '';
    const ready = list.filter((x) => x.at === 'ready');
    const next = list.find((x) => x.at === 'far')?.m;
    const lead = ready.length ? `Bạn đã sưu tầm đủ ${ready[ready.length - 1].m.cards} lá. ${ready.length > 1 ? `Có ${ready.length} phần thưởng` : 'Phần thưởng'} đang chờ bạn!`
      : next ? `Sưu tầm thêm ${next.cards - have} lá khác nhau để nhận <b>${esc(next.name)}</b>.`
      : list.some((x) => x.at === 'out') ? 'Phần thưởng sưu tầm đã phát hết. Cảm ơn bạn đã đồng hành!' : 'Bạn đã nhận trọn quà sưu tầm!';
    const note = (m: Milestone, at: string) => at === 'got' ? 'Đã nhận, mã ở bên dưới' : at === 'ready' ? 'Đã đủ lá, nhận quà ngay'
      : at === 'out' ? 'Đã phát hết' : `Còn ${m.cards - have} lá nữa${m.left === null ? '' : `, <span>kho còn ${m.left.toLocaleString('vi-VN')} phần</span>`}`;
    return `<section class="quest">
      <div class="q-head"><h3>Quà sưu tầm</h3><span><b>${have}</b>/22 lá</span></div>
      <p class="sub">${lead}</p>
      <ol>${list.map(({ m, at }) => `<li class="${at}" style="--tier:${RARITY[m.rarity].color}; --p:${Math.min(1, have / m.cards)}">
        <span class="q-ring"><img src="${iconUrl(m.icon)}" alt="">${at === 'got' ? SVG.tick : ''}</span>
        <div class="q-main"><span class="q-cap">${m.cards === 22 ? 'Trọn bộ 22 lá' : `Đủ ${m.cards} lá`}</span><b>${esc(m.name)}</b><span class="q-note">${note(m, at)}</span></div>
        ${at === 'ready' ? `<button class="btn primary" data-claim="${m.cards}">Nhận quà</button>` : ''}
      </li>`).join('')}</ol></section>`;
  }

  private bindQuest(page: HTMLElement) {
    page.querySelectorAll<HTMLButtonElement>('[data-claim]').forEach((b) => b.addEventListener('click', () => void this.claim(b)));
  }

  /** The rings fill up to where the player is; a gift that waits catches the light. */
  private questIn(page: HTMLElement) {
    page.querySelectorAll<HTMLElement>('.quest li').forEach((li, i) => {
      rise(li, 0.06 + i * 0.05, 0.36, 14);
      const ring = li.querySelector<HTMLElement>('.q-ring')!;
      if (!calm) play(ring, [{ '--p': 0 }, { '--p': li.style.getPropertyValue('--p') }], { dur: 0.9, delay: 0.2 + i * 0.12 });
      if (li.matches('.ready')) sheen(li, 0.9);
    });
  }

  private async claim(btn: HTMLButtonElement) {
    const m = this.state.milestones.find((x) => x.cards === Number(btn.dataset.claim));
    if (!m || btn.disabled) return;
    const page = this.page;
    btn.disabled = true;
    btn.textContent = 'Đang mở quà…';
    try {
      await this.state.claim(m);
    } catch (e) {
      // a fetch that never got through throws a TypeError with an English message
      this.toast(e instanceof TypeError ? 'Chưa kết nối được, bạn thử lại nhé' : (e as Error).message);
      await this.state.sync(); // it may have just run out
      if (this.page === page) this.renewQuest(page!);
      return;
    }
    this.audio.gift();
    buzz(30);
    this.refreshCounters();
    if (this.page !== page || this.leaving) return;
    this.openWallet(null);
    this.toast('Quà đã vào Túi quà của bạn');
  }

  /** The same part again with the latest numbers, where it stands. */
  private renewQuest(page: HTMLElement) {
    const old = page.querySelector('.quest');
    const html = this.quest();
    if (old) old.outerHTML = html;
    else page.querySelector('h2')!.insertAdjacentHTML('afterend', html);
    this.bindQuest(page);
  }

  /** `from`: the button it opens from; null: it is open already and a gift has just come in. */
  openWallet(from: HTMLElement | null = this.el.walletBtn) {
    const items = this.state.data.wallet;
    const now = Date.now();
    const list = items.length
      ? items.map((it: WalletItem) => {
          const rar = RARITY[it.rarity];
          const expired = it.expires !== null && it.expires < now;
          return `<li style="--tier:${rar.color}" class="${expired ? 'expired' : ''}">
            <img src="${iconUrl(it.icon)}" alt="">
            <div class="w-main">
              <div class="w-name">${esc(it.name)} <em>${rar.label}</em></div>
              <div class="w-desc">${esc(it.desc)}</div>
              <div class="w-meta">${it.cardId === null ? `Quà sưu tầm ${it.milestone} lá` : `Lá ${esc(TAROT[it.cardId].nameVi)}`} · ${fmtDate(it.at)}${it.expires ? ` · HSD&nbsp;${fmtDate(it.expires)}` : ''}${expired ? ' · Đã hết hạn' : ''}</div>
            </div>
            <button class="w-code" data-copy="${esc(it.code ?? '')}">${esc(it.code ?? '')}</button>
          </li>`;
        }).join('')
      : '<p class="empty">Chưa có mã quà nào. Hãy bốc bài để nhận quà từ vũ trụ!</p>';
    const quest = this.quest();
    const page = this.openModal(`<h2>Túi quà của bạn</h2>${quest}${quest ? '<h3>Mã quà của bạn</h3>' : ''}${items.length || !quest ? `<p class="sub">${esc(this.cfg.redeemNote)}</p>` : ''}<ul class="wallet">${list}</ul>`, from ?? undefined);
    this.bindQuest(page);
    if (from) {
      this.questIn(page);
      // the server may have given some away since: only a difference is redrawn
      void this.state.sync().then((ok) => {
        if (ok && this.page === page && this.quest() !== quest) this.renewQuest(page);
      });
    }
    page.querySelectorAll<HTMLElement>('[data-copy]').forEach((b) => b.addEventListener('click', () => this.copy(b)));
    page.querySelectorAll<HTMLElement>('.wallet li').forEach((li, i) => {
      const fresh = !this.seen.has(items[i]);
      if (i < 8 && (from || fresh)) rise(li, 0.12 + i * 0.04, 0.36, 14);
      // light runs over what came in since the bag was last open
      if (fresh) sheen(li, 0.4 + Math.min(i, 8) * 0.08);
      if (fresh && !from) window.setTimeout(() => li.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }), calm ? 0 : 260);
      this.seen.add(items[i]);
    });
  }

  /**
   * Cards whose face has not been shown yet turn over, one after another, as they come into view. A face is
   * only drawn when its turn comes: drawing a whole collection at once held the game up on a phone.
   */
  private fillFaces(fresh: number | null = null) {
    const page = this.page!;
    const opened = clock.time;
    const queue: HTMLImageElement[] = [];
    let turned = 0;
    let busy = false;
    const work = async () => {
      if (busy) return;
      busy = true;
      while (queue.length && this.page === page) {
        const img = queue.shift()!;
        const id = Number(img.dataset.face);
        const url = await cardFaceUrl(id).catch(() => null);
        if (!url) continue; // it did not load: this one stays face down, the others go on
        this.faces.set(id, url);
        const face = new Image();
        face.src = url;
        await face.decode().catch(() => {});
        this.turnOver(img, url, Math.max(0, (id === fresh ? 0.75 : 0.4 + turned++ * 0.07) - (clock.time - opened)));
      }
      busy = false;
    };
    const watch = new IntersectionObserver((seen) => {
      for (const e of seen) {
        if (!e.isIntersecting) continue;
        watch.unobserve(e.target);
        queue.push(e.target as HTMLImageElement);
      }
      void work();
    }, { root: page });
    page.querySelectorAll('img[data-face]').forEach((i) => watch.observe(i));
  }

  private turnOver(img: HTMLImageElement, url: string, delay: number) {
    const at = (a: number) => ({ transform: `perspective(420px) rotateY(${a}deg)` });
    const away = play(img, [at(0), at(90)], { dur: 0.13, delay, ease: CURVE.in, hold: true });
    away.onfinish = () => {
      img.src = url;
      away.cancel();
      play(img, [{ ...at(-90), opacity: 0.4 }, { ...at(0), opacity: 1 }], { dur: 0.32 });
    };
  }

  /** `back`: returning from a card that was shown large, which shrinks into its place in the grid. */
  openCollection(back?: { id: number; img: HTMLElement }) {
    const col = this.state.data.collection;
    const grid = TAROT.map((c) => {
      const n = col[c.id] || 0;
      const face = this.faces.get(c.id);
      return n
        ? `<button class="c-item got" data-card="${c.id}"><img ${face ? '' : `data-face="${c.id}"`} src="${face ?? cardBackUrl}" alt=""><span class="c-name">${esc(c.nameVi)}</span>${n > 1 ? `<b>×${n}</b>` : ''}</button>`
        : `<div class="c-item"><img src="${cardBackUrl}" alt="" loading="lazy"><span class="c-name">${c.numeral} · ???</span></div>`;
    }).join('');
    const was = back?.img.getBoundingClientRect();
    const have = this.state.collectedCount;
    const next = this.state.milestones.find((m) => this.state.progress(m) === 'far');
    const goal = this.state.rewardReady ? 'Phần thưởng sưu tầm đang chờ bạn trong Túi quà!'
      : next ? `Thêm ${next.cards - have} lá nữa để nhận <b>${esc(next.name)}</b>.` : have < 22 ? 'Bốc bài mỗi ngày để hoàn thành bộ bài!' : 'Bạn đã có trọn bộ bài!';
    const page = this.openModal(`<h2>Bộ sưu tập Ẩn Chính</h2><p class="sub">Đã thu thập ${have}/22 lá. ${goal}</p><div class="collection">${grid}</div>`, back ? undefined : this.el.colBtn);
    if (back) {
      page.scrollTop = this.colScroll;
      play(page, [{ opacity: 0 }, { opacity: 1 }], { dur: 0.2, ease: 'linear' });
      if (!calm) this.flyHome(back.img, was!, page.querySelector(`[data-card="${back.id}"] img`)!);
    } else {
      // dealt out left to right, row by row
      page.querySelectorAll('.c-item').forEach((c, i) => play(c, [{ opacity: 0, translate: '-10px 22px', rotate: '-5deg' }, { opacity: 1, translate: '0 0', rotate: '0deg' }], { dur: 0.5, delay: 0.06 + Math.min(i, 12) * 0.035 }));
      // a card won since last time may lie below the edge: bring it into view, where it turns over
      const won = this.newCard === null ? null : page.querySelector<HTMLElement>(`[data-card="${this.newCard}"]`);
      const show = () => {
        const top = won!.offsetTop - page.scrollTop;
        if (top >= 0 && top + won!.offsetHeight <= page.clientHeight) return;
        page.scrollTo({ top: won!.offsetTop - (page.clientHeight - won!.offsetHeight) / 2, behavior: calm ? 'auto' : 'smooth' });
      };
      if (won && calm) show(); // there from the start: nothing jumps
      else if (won) window.setTimeout(show, 260);
    }
    this.fillFaces(this.newCard);
    this.newCard = null;
    page.querySelectorAll<HTMLElement>('[data-card]').forEach((b) => b.addEventListener('click', () => this.openCard(Number(b.dataset.card), b.querySelector('img')!)));
  }

  /** The large picture itself goes back to its place in the grid, over the page that fades in behind it. */
  private flyHome(img: HTMLElement, from: DOMRect, place: HTMLElement) {
    const { sheet } = this.el;
    const p = place.getBoundingClientRect(), s = sheet.getBoundingClientRect();
    const gap = img.cloneNode() as HTMLElement; // the words under it stay where they are while they fade
    gap.style.visibility = 'hidden';
    img.replaceWith(gap);
    img.className = 'fly';
    img.style.cssText = `left: ${p.left - s.left - sheet.clientLeft}px; top: ${p.top - s.top - sheet.clientTop}px; width: ${p.width}px; height: ${p.height}px`;
    sheet.append(img);
    place.style.visibility = 'hidden';
    growFrom(img, from, 0.36).onfinish = () => {
      place.style.visibility = '';
      img.remove();
    };
  }

  /** One card of the collection, large: the very picture that was tapped comes forward. */
  private openCard(id: number, thumb: HTMLImageElement) {
    const c = TAROT[id];
    const from = thumb.getBoundingClientRect();
    const face = this.faces.get(id);
    this.colScroll = this.page!.scrollTop;
    if (!calm) thumb.style.visibility = 'hidden'; // it is the picture that comes forward
    const page = this.openModal(`<div class="detail"><img ${face ? '' : `data-face="${id}"`} src="${face ?? cardBackUrl}" alt=""><div><div class="r-num">${c.numeral}</div><h2>${esc(c.nameVi)}</h2><div class="r-en">${esc(c.nameEn)}</div><div class="r-keys">${c.keywords.map((k) => `<span>${esc(k)}</span>`).join('')}</div><p class="r-msg">${esc(c.message)}</p><button class="btn ghost" data-back>← Bộ sưu tập</button></div></div>`);
    page.classList.add('large');
    const img = page.querySelector<HTMLElement>('.detail img')!;
    growFrom(img, from);
    [...page.querySelector('.detail > div')!.children].forEach((e, i) => rise(e, 0.2 + i * 0.035, 0.36)); // once the picture is past them
    this.fillFaces();
    page.querySelector('[data-back]')!.addEventListener('click', () => this.openCollection({ id, img }));
  }
}
