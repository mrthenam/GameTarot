// Types and fetch wrapper for the prize API (server/api.mjs).

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface Prize {
  id: string;
  name: string;
  desc: string;
  icon: string;
  rarity: Rarity;
  rate: number;
  quantity: number | null;
  dailyLimit: number | null;
  won: number;
  wonToday?: number;
  voucher: boolean;
  extraTurns: number;
  active: boolean;
  fallback: boolean;
}

/** The gift for collecting `cards` different cards. */
export interface Milestone {
  cards: number;
  name: string;
  desc: string;
  icon: string;
  rarity: Rarity;
  quantity: number | null;
  won: number;
  active: boolean;
  /** Draws it takes on average to get there. */
  draws: number;
}

export interface Settings {
  gameTitle: string;
  subtitle: string;
  shopName: string;
  turnsPerDay: number;
  pityEvery: number;
  voucherDays: number;
  codePrefix: string;
  redeemNote: string;
}

export interface AdminState {
  settings: Settings;
  prizes: Prize[];
  milestones: Milestone[];
  /** The prizes as public/config.json has them, to go back to; empty when that list cannot be used. */
  original: Prize[];
  account: { username: string };
}

export interface Draw {
  id: number;
  at: number;
  prizeId: string;
  prizeName: string;
  rarity: Rarity;
  code: string | null;
  expires: number | null;
  redeemedAt: number | null;
  pity: boolean;
  test: boolean;
  /** 7, 14 or 22 when the code is for collecting that many cards, else 0. */
  milestone: number;
}

/** How many codes are in each state. */
export interface CodeCounts { all: number; active: number; redeemed: number; expired: number }

export interface Stats {
  days: { day: string; draws: number; codes: number; redeemed: number }[];
  byPrize: { id: string; name: string; rarity: Rarity; count: number }[];
  totals: {
    draws: number;
    /** Yesterday's draws up to the same time of day as now. */
    drawsYesterdaySoFar: number;
    players: number;
    playersToday: number;
  };
}

const BASE = `${import.meta.env.BASE_URL}api`;
const TOKEN_KEY = 'tarot-admin-token';

/** The session lives in this tab, or on this machine when "Ghi nhớ trên máy này" is ticked. */
function storage(remember: boolean): Storage | null {
  try {
    return remember ? localStorage : sessionStorage;
  } catch {
    return null;
  }
}

let token: string | null = storage(false)?.getItem(TOKEN_KEY) ?? null;
let remembered = false;
if (!token) {
  token = storage(true)?.getItem(TOKEN_KEY) ?? null;
  remembered = !!token;
}
let onAuthLost: (msg: string) => void = () => {};

export const auth = {
  get token() {
    return token;
  },
  get remembered() {
    return remembered;
  },
  set(t: string | null, remember = false) {
    token = t;
    remembered = !!t && remember;
    try {
      storage(!remembered)?.removeItem(TOKEN_KEY);
      if (t) storage(remembered)?.setItem(TOKEN_KEY, t);
      else storage(remembered)?.removeItem(TOKEN_KEY);
    } catch {
      /* storage blocked: keep it in memory */
    }
  },
  onLost(fn: (msg: string) => void) {
    onAuthLost = fn;
  },
};

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Không kết nối được máy chủ.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/admin/login') {
    auth.set(null);
    onAuthLost(data.error || 'Phiên đăng nhập đã hết hạn.');
    throw new Error(data.error || 'Phiên đăng nhập đã hết hạn.');
  }
  if (!res.ok) throw new Error(data.error || `Máy chủ trả về lỗi ${res.status}.`);
  return data as T;
}
