// Player progress: daily turns, pity meter, card collection and won gifts (localStorage).

import { LUCKY_CARDS, TAROT, type TarotCard } from '../data/tarot';
import { RARITY, toMilestones, toPrize, type GameConfig, type Milestone, type Prize } from './config';

export interface WalletItem {
  code: string | null;
  prizeId: string;
  name: string;
  desc: string;
  icon: string;
  rarity: Prize['rarity'];
  /** The card it came with; null for a gift for collecting cards. */
  cardId: number | null;
  /** 7, 14 or 22: the gift for having that many different cards. */
  milestone?: number;
  at: number;
  expires: number | null;
}

/** Of a gift for collecting cards: in the bag, waiting to be taken, none left, or more cards to go. */
export type Progress = 'got' | 'ready' | 'out' | 'far';

interface SaveData {
  v: 1;
  /** Anonymous id the prize server keys this player by (pity streak, draw log). */
  player: string;
  day: string;
  turns: number;
  pity: number;
  draws: number;
  collection: Record<string, number>;
  wallet: WalletItem[];
}

export interface DrawResult {
  card: (typeof TAROT)[number];
  prize: Prize;
  item: WalletItem;
  newCard: boolean;
  pityTriggered: boolean;
}

const KEY = 'tarot-room-save-v1';

/** Random id; crypto.randomUUID needs a secure context, getRandomValues works on plain http too. */
function newPlayerId(): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return `p-${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
}

interface ServerDraw {
  prize: Record<string, unknown> & { id: string };
  code: string | null;
  expires: number | null;
  at: number;
  pityTriggered: boolean;
  streak: number;
  card?: number;
  nextCard?: number;
}
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function weighted<T>(items: T[], weight: (t: T) => number): T {
  const total = items.reduce((s, t) => s + weight(t), 0);
  let r = Math.random() * total;
  for (const t of items) {
    r -= weight(t);
    if (r <= 0) return t;
  }
  return items[items.length - 1];
}

export class GameState {
  data: SaveData;
  /** Dev/capture only: force the next draws' rarity. */
  forceRarity: Prize['rarity'] | null = null;
  /** Dev/capture only: force the next draws' card (0..21). */
  forceCard: number | null = null;
  private cfg: GameConfig;
  private listeners = new Set<() => void>();

  /**
   * The card the next draw will show, chosen ahead so its picture can be ready before the player
   * picks. It says nothing about the prize; a big win swaps it for a "lucky" one.
   */
  nextCard: TarotCard;

  /** The gifts for collecting cards, and the ones this player has taken already. */
  milestones: Milestone[];
  private claimed = new Set<number>();
  /** The server has answered: what it says counts, not a code left on this phone. */
  private told = false;
  /** The first sync() is over, whether it worked or not. */
  synced: Promise<unknown> = Promise.resolve();
  /** Changes with every draw, so that an answer from before it is not taken for the latest. */
  private dealt = 0;

  constructor(cfg: GameConfig) {
    this.cfg = cfg;
    this.milestones = cfg.milestones;
    this.data = this.load();
    this.nextCard = this.chooseCard();
    // Test helpers, only in `npm run dev` (stripped from the production build).
    if (import.meta.env.DEV) {
      const params = new URLSearchParams(location.search);
      if (params.has('turns')) this.data.turns = Math.max(0, parseInt(params.get('turns') || '0', 10) || 0);
    }
    this.refreshDay();
    this.save();
    this.synced = this.sync();
  }

  /** Ask the prize server for something. `wait`: give up after so many ms. */
  private async post<T>(path: string, body: Record<string, unknown>, wait = 0): Promise<T> {
    const stop = new AbortController();
    const timer = wait ? window.setTimeout(() => stop.abort(), wait) : 0;
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player: this.data.player, ...body }),
        signal: stop.signal,
      });
      const data = await res.json().catch(() => ({}));
      // the bot guard's pass ran out or was voided: the page goes back through its check
      if (res.status === 403 && data.guard && !wait) location.reload();
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `Máy chủ lỗi ${res.status}`);
      return data as T;
    } finally {
      window.clearTimeout(timer);
    }
  }

  /**
   * Take over what the server knows: it deals the cards and counts them, because they earn gifts. Without
   * an answer the game goes on with what this phone remembers. True when something was updated.
   */
  async sync(): Promise<boolean> {
    if (!this.cfg.server) return false;
    const at = this.dealt;
    try {
      const r = await this.post<{ cards: Record<string, number>; nextCard: number | null; claimed: number[]; milestones: unknown }>('player', { cards: this.data.collection }, 4000);
      if (at !== this.dealt) return false; // a card was drawn meanwhile
      this.data.collection = r.cards;
      if (r.nextCard !== null) this.nextCard = TAROT[r.nextCard] ?? this.nextCard;
      this.claimed = new Set(r.claimed);
      this.told = true;
      this.milestones = toMilestones(r.milestones);
      this.save();
      return true;
    } catch {
      return false;
    }
  }

  progress(m: Milestone): Progress {
    if ((!this.told || this.claimed.has(m.cards)) && this.data.wallet.some((w) => w.milestone === m.cards)) return 'got';
    if (this.collectedCount >= m.cards && (m.left !== 0 || this.claimed.has(m.cards))) return 'ready';
    return m.left === 0 ? 'out' : 'far';
  }
  get rewardReady() {
    return this.milestones.some((m) => this.progress(m) === 'ready');
  }

  /** Take the gift for collecting `m.cards` cards. The server gives the same code again if asked twice. */
  async claim(m: Milestone): Promise<WalletItem> {
    const now = Date.now();
    const { voucherDays } = this.cfg;
    const r = this.cfg.server
      ? await this.post<{ name: string; desc: string; code: string; expires: number | null; at: number }>('claim', { milestone: m.cards })
      : { name: m.name, desc: m.desc, code: this.makeCode(), expires: voucherDays > 0 ? now + voucherDays * 86400000 : null, at: now };
    const item: WalletItem = {
      code: r.code, prizeId: `moc:${m.cards}`, name: r.name, desc: r.desc, icon: m.icon, rarity: m.rarity,
      cardId: null, milestone: m.cards, at: r.at, expires: r.expires,
    };
    this.data.wallet.unshift(item);
    if (m.left && !this.claimed.has(m.cards)) m.left -= 1;
    this.claimed.add(m.cards);
    this.save();
    return item;
  }

  private fresh(): SaveData {
    return { v: 1, player: newPlayerId(), day: today(), turns: this.cfg.turnsPerDay, pity: 0, draws: 0, collection: {}, wallet: [] };
  }

  private load(): SaveData {
    try {
      if (import.meta.env.DEV && new URLSearchParams(location.search).has('reset')) localStorage.removeItem(KEY);
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw) as SaveData;
        if (d && d.v === 1) {
          const out = { ...this.fresh(), ...d };
          if (!out.player) out.player = newPlayerId();
          return out;
        }
      }
    } catch {
      /* storage blocked: play without persistence */
    }
    return this.fresh();
  }

  /** Cards not collected yet are favoured; `lucky` favours the ones that suit a big win. */
  private chooseCard(lucky = 1): TarotCard {
    const col = this.data.collection;
    return weighted(TAROT, (c) => (col[c.id] ? 1 : 2.5) * (LUCKY_CARDS.includes(c.id) ? lucky : 1));
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* ignore */
    }
    for (const fn of this.listeners) fn();
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
  }

  /** New calendar day → turns refill to the daily amount. */
  refreshDay(): boolean {
    const t = today();
    if (this.data.day !== t) {
      this.data.day = t;
      this.data.turns = Math.max(this.data.turns, this.cfg.turnsPerDay);
      this.save();
      return true;
    }
    return false;
  }

  get turns() {
    return this.data.turns;
  }
  get pity() {
    return this.data.pity;
  }
  get pityMax() {
    return this.cfg.pityEvery;
  }
  get pityReady() {
    return this.cfg.pityEvery > 0 && this.data.pity >= this.cfg.pityEvery;
  }
  get collectedCount() {
    return Object.keys(this.data.collection).length;
  }

  msUntilReset(): number {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return next.getTime() - now.getTime();
  }

  private makeCode(): string {
    let s = '';
    for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return `${this.cfg.codePrefix}-${s}`;
  }

  /**
   * Spend a turn and decide the outcome before the reveal animation starts (saved first, so a
   * refresh mid-reveal can't re-roll or lose the gift). With the prize server, the server picks
   * the prize, counts it against the stock and issues the code; a failed request refunds the turn.
   */
  async draw(): Promise<DrawResult | null> {
    this.refreshDay();
    if (this.data.turns <= 0) return null;
    this.data.turns -= 1;
    this.dealt++;
    if (!this.cfg.server) return this.drawLocal();
    this.save();
    let r: ServerDraw;
    try {
      r = await this.post<ServerDraw>('draw', {
        card: this.nextCard.id,
        ...(import.meta.env.DEV ? { force: this.forceRarity, forceCard: this.forceCard } : {}),
      });
    } catch (e) {
      this.data.turns += 1;
      this.save();
      throw e;
    }
    const prize = this.cfg.prizes.find((p) => p.id === r.prize.id) ?? toPrize(r.prize, 0, 0);
    this.data.pity = r.streak;
    return this.finish(prize, r.pityTriggered, r.code, r.expires, r.at, r);
  }

  /** No server: pick by weight on this device. */
  private drawLocal(): DrawResult {
    const pityTriggered = this.pityReady;
    let pool = this.cfg.prizes;
    if (pityTriggered) {
      const better = pool.filter((p) => RARITY[p.rarity].tier >= 1);
      if (better.length) pool = better;
    }
    if (import.meta.env.DEV && this.forceRarity) {
      const forced = this.cfg.prizes.filter((p) => p.rarity === this.forceRarity);
      if (forced.length) pool = forced;
    }
    const prize = weighted(pool, (p) => p.weight);
    this.data.pity = RARITY[prize.rarity].tier >= 1 ? 0 : this.data.pity + 1;
    const now = Date.now();
    const expires = prize.voucher && this.cfg.voucherDays > 0 ? now + this.cfg.voucherDays * 86400000 : null;
    return this.finish(prize, pityTriggered, prize.voucher ? this.makeCode() : null, expires, now);
  }

  /** Card, collection, bonus turns and wallet: the same for both kinds of draw. */
  private finish(prize: Prize, pityTriggered: boolean, code: string | null, expires: number | null, at: number, server?: ServerDraw): DrawResult {
    const tier = RARITY[prize.rarity].tier;
    const col = this.data.collection;
    const forced = import.meta.env.DEV && this.forceCard !== null ? TAROT[this.forceCard] : undefined;
    const card = TAROT[server?.card ?? -1] ?? forced ?? (tier >= 2 ? this.chooseCard(4) : this.nextCard);
    const newCard = !col[card.id];
    col[card.id] = (col[card.id] || 0) + 1;

    this.dealt++;
    this.data.draws += 1;
    if (prize.extraTurns > 0) this.data.turns += prize.extraTurns;

    const item: WalletItem = {
      code,
      prizeId: prize.id,
      name: prize.name,
      desc: prize.desc,
      icon: prize.icon,
      rarity: prize.rarity,
      cardId: card.id,
      at,
      expires,
    };
    if (prize.voucher) this.data.wallet.unshift(item);
    this.nextCard = TAROT[server?.nextCard ?? -1] ?? this.chooseCard();
    this.save();
    return { card, prize, item, newCard, pityTriggered };
  }
}
