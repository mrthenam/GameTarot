// Game server: prizes with quantities and win rates, server-side draws, voucher codes, admin API.
// One request handler, mounted by Vite in dev (vite.config.ts) and by server/index.mjs in production.
// Data lives in server/data/tarot.db (SQLite, node:sqlite).
import { DatabaseSync } from 'node:sqlite';
import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientIp } from './net.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RARITIES = ['common', 'rare', 'epic', 'legendary'];
const TIER = { common: 0, rare: 1, epic: 2, legendary: 3 };
const ICONS = [
  'star', 'hourglass', 'ticket', 'giftbox', 'tea', 'envelope', 'crown', 'cake', 'crystal',
  'bottle', 'woven-bag', 'teddy', 'notebook', 'keychain', 'bracelet', 'topping', 'upsize', 'discount', 'buy2get1', 'bogo', 'wishcard',
];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DAY_MS = 86400000;
const TOKEN_HOURS = 12;
const REMEMBER_HOURS = 30 * 24;
const USERNAME = /^[\w.@-]{3,40}$/;

const DEFAULT_SETTINGS = {
  gameTitle: 'Tarot Ánh Trăng',
  subtitle: 'Bốc một lá bài — nhận thông điệp và món quà từ vũ trụ',
  shopName: '',
  turnsPerDay: 3,
  pityEvery: 5,
  voucherDays: 7,
  codePrefix: 'TAROT',
  redeemNote: 'Đưa mã này cho nhân viên khi thanh toán để nhận quà.',
};

// The 22 cards. The server picks each player's cards, because collecting them earns gifts.
const CARDS = 22;
/** How much likelier a card the player does not have yet is than one they do. */
const NEW_CARD = 2.5;
/** Cards that suit a big win; the same list as LUCKY_CARDS in src/data/tarot.ts. */
const LUCKY_CARDS = [10, 17, 19, 21, 3, 7];
/** Draws it takes on average to have `n` different cards. */
const drawsFor = (n) => Array.from({ length: n }, (_, k) => 1 + k / (NEW_CARD * (CARDS - k))).reduce((s, x) => s + x, 0);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Local calendar day (server time), e.g. 2026-11-16. */
function dayOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hashPassword(pw, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, hex] = String(stored).split(':');
  if (!salt || !hex) return false;
  const a = Buffer.from(hex, 'hex');
  const b = scryptSync(pw, salt, 32);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * @param {{ dev?: boolean, dataDir?: string, log?: (msg: string) => void }} [opts]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createApi(opts = {}) {
  const dev = !!opts.dev;
  const log = opts.log ?? ((m) => console.log(m));
  // DATA_DIR, or a Railway volume when one is attached, keeps the database across deploys.
  const dataDir = opts.dataDir ?? process.env.DATA_DIR ?? process.env.RAILWAY_VOLUME_MOUNT_PATH ?? path.join(ROOT, 'data');
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'tarot.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS prizes (
      id TEXT PRIMARY KEY, pos INTEGER NOT NULL, name TEXT NOT NULL, desc TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL, rarity TEXT NOT NULL, rate REAL NOT NULL DEFAULT 0,
      quantity INTEGER, daily_limit INTEGER, won INTEGER NOT NULL DEFAULT 0,
      voucher INTEGER NOT NULL DEFAULT 1, extra_turns INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1, fallback INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS draws (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, day TEXT NOT NULL, player TEXT,
      prize_id TEXT NOT NULL, prize_name TEXT NOT NULL, rarity TEXT NOT NULL,
      code TEXT UNIQUE, expires INTEGER, redeemed_at INTEGER,
      pity INTEGER NOT NULL DEFAULT 0, test INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS draws_day ON draws(day, prize_id);
    CREATE INDEX IF NOT EXISTS draws_codes ON draws(at, id, test, redeemed_at, expires, code) WHERE code IS NOT NULL;
    CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, streak INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0, last INTEGER);
    CREATE TABLE IF NOT EXISTS player_cards (player TEXT NOT NULL, card INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (player, card)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS milestones (
      cards INTEGER PRIMARY KEY, name TEXT NOT NULL, desc TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL, rarity TEXT NOT NULL,
      quantity INTEGER, won INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS claims (player TEXT NOT NULL, cards INTEGER NOT NULL, draw_id INTEGER NOT NULL, PRIMARY KEY (player, cards)) WITHOUT ROWID;
  `);
  // columns added after the first release
  const addColumn = (table, name, type) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  addColumn('players', 'next_card', 'INTEGER'); // told to the game ahead, so its picture is ready
  addColumn('draws', 'milestone', 'INTEGER NOT NULL DEFAULT 0'); // 7, 14 or 22: a gift for collecting cards, not a draw

  const kvGet = (k) => db.prepare('SELECT v FROM kv WHERE k = ?').get(k)?.v;
  const kvSet = (k, v) => db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };

  // ---------------------------------------------------------------- first run (prizes: see the end)
  if (!kvGet('secret')) kvSet('secret', randomBytes(32).toString('hex'));
  const pwFile = path.join(dataDir, 'admin-password.txt');
  // The admin account. ADMIN_USER / ADMIN_PASSWORD are applied when they are new or have changed (which
  // is also how a forgotten password is replaced); after that the account is edited in Cài đặt.
  const envUser = (process.env.ADMIN_USER ?? '').trim();
  const envPassword = (process.env.ADMIN_PASSWORD ?? '').trim();
  if (envUser && !USERNAME.test(envUser)) log('[tarot] Bỏ qua ADMIN_USER: tên đăng nhập cần 3–40 ký tự gồm chữ không dấu, số và . _ - @');
  else if (envUser && envUser !== kvGet('admin_env_user')) {
    kvSet('admin_user', envUser);
    kvSet('admin_env_user', envUser);
  }
  if (!kvGet('admin_user')) kvSet('admin_user', 'admin');
  if (envPassword && !checkPassword(envPassword, kvGet('admin_env_hash') ?? '')) {
    const hash = hashPassword(envPassword);
    kvSet('admin_hash', hash);
    kvSet('admin_env_hash', hash);
    rmSync(pwFile, { force: true });
  }
  if (!kvGet('admin_hash')) {
    const pw = Array.from({ length: 10 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('').toLowerCase();
    kvSet('admin_hash', hashPassword(pw));
    writeFileSync(pwFile, `${pw}\n`);
    log(`[tarot] Trang admin: tài khoản ${kvGet('admin_user')}, mật khẩu ${pw} (đã lưu ở ${pwFile})`);
  }

  /** public/config.json: the shop's starting settings and its prize plan. */
  function readConfig() {
    try {
      return JSON.parse(readFileSync(path.join(ROOT, '..', 'public', 'config.json'), 'utf8'));
    } catch {
      return {};
    }
  }

  /** Prizes from config.json in the shape savePrizes() takes. `rate` (%) wins over `weight`. */
  function configPrizes(raw) {
    const list = Array.isArray(raw.prizes) && raw.prizes.length ? raw.prizes : [
      { id: 'wish', name: 'Lời chúc may mắn', desc: 'Vũ trụ gửi bạn một ngày tràn đầy năng lượng tích cực!', icon: 'star', rarity: 'common', weight: 1, voucher: false },
    ];
    const total = list.reduce((s, p) => s + (Number(p.weight) > 0 ? Number(p.weight) : 0), 0) || 1;
    const explicitFb = list.some((p) => p.fallback === true);
    let fb = list.findIndex((p) => p.voucher === false && !p.extraTurns);
    if (fb < 0) fb = 0;
    return list.map((p, i) => {
      const fallback = explicitFb ? p.fallback === true : i === fb;
      return {
        id: String(p.id || `qua${i + 1}`), name: String(p.name || 'Món quà'), desc: String(p.desc || ''),
        icon: p.icon, rarity: p.rarity,
        rate: typeof p.rate === 'number' ? p.rate : ((Number(p.weight) > 0 ? Number(p.weight) : 0) / total) * 100,
        // the fallback is never limited (its "quantity" in a plan is just the remainder)
        quantity: fallback ? null : p.quantity ?? null, dailyLimit: fallback ? null : p.dailyLimit ?? null,
        voucher: p.voucher !== false, extraTurns: p.extraTurns ?? 0, active: fallback || p.active !== false,
        fallback,
      };
    });
  }

  // ---------------------------------------------------------------- reads
  const settings = () => ({ ...DEFAULT_SETTINGS, ...JSON.parse(kvGet('settings') || '{}') });
  const prizeRows = () => db.prepare('SELECT * FROM prizes ORDER BY pos').all();
  const toPrize = (r) => ({
    id: r.id, name: r.name, desc: r.desc, icon: r.icon, rarity: r.rarity, rate: r.rate,
    quantity: r.quantity ?? null, dailyLimit: r.daily_limit ?? null, won: r.won,
    voucher: !!r.voucher, extraTurns: r.extra_turns, active: !!r.active, fallback: !!r.fallback,
  });
  const publicPrize = (p) => ({ id: p.id, name: p.name, desc: p.desc, icon: p.icon, rarity: p.rarity, voucher: p.voucher, extraTurns: p.extraTurns });
  const wonToday = (day) => Object.fromEntries(
    db.prepare('SELECT prize_id AS id, COUNT(*) AS n FROM draws WHERE day = ? AND test = 0 GROUP BY prize_id').all(day).map((r) => [r.id, r.n]),
  );

  // ---------------------------------------------------------------- cards and the gifts for collecting them
  const cardsOf = (player) => Object.fromEntries(db.prepare('SELECT card, n FROM player_cards WHERE player = ?').all(player).map((r) => [r.card, r.n]));
  const addCards = (player, card, n) => db.prepare(`INSERT INTO player_cards (player, card, n) VALUES (?, ?, ?)
    ON CONFLICT(player, card) DO UPDATE SET n = n + excluded.n`).run(player, card, n);
  const isCard = (c) => Number.isInteger(c) && c >= 0 && c < CARDS;

  /** Cards not collected yet are favoured; `lucky` favours the ones that suit a big win. */
  function chooseCard(have, lucky = 1) {
    const w = Array.from({ length: CARDS }, (_, c) => (have[c] ? 1 : NEW_CARD) * (LUCKY_CARDS.includes(c) ? lucky : 1));
    let r = Math.random() * w.reduce((s, x) => s + x, 0);
    for (let c = 0; c < CARDS; c++) if ((r -= w[c]) < 0) return c;
    return CARDS - 1;
  }

  const milestoneRows = () => db.prepare('SELECT * FROM milestones ORDER BY cards').all();
  const leftOf = (m) => (m.quantity === null ? null : Math.max(0, m.quantity - m.won));
  const publicMilestones = () => milestoneRows().filter((m) => m.active)
    .map((m) => ({ cards: m.cards, name: m.name, desc: m.desc, icon: m.icon, rarity: m.rarity, left: leftOf(m) }));

  function newCode() {
    const exists = db.prepare('SELECT 1 FROM draws WHERE code = ?');
    const { codePrefix } = settings();
    let code;
    do code = `${codePrefix}-${Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')}`;
    while (exists.get(code));
    return code;
  }

  /**
   * What the server knows about a player's cards. `local`: the collection on their phone. Draws made
   * before the server kept cards are filled in from it, never more cards than such draws.
   */
  function playerState(player, local) {
    return tx(() => {
      const pl = db.prepare('SELECT * FROM players WHERE id = ?').get(player);
      const have = cardsOf(player);
      let missing = pl ? pl.draws - Object.values(have).reduce((s, n) => s + n, 0) : 0;
      if (missing > 0 && local && typeof local === 'object') {
        for (const [k, n] of Object.entries(local)) {
          const card = Number(k);
          const more = Math.min(missing, (Number.isInteger(n) ? n : 0) - (have[card] ?? 0));
          if (!isCard(card) || more <= 0) continue;
          addCards(player, card, more);
          have[card] = (have[card] ?? 0) + more;
          missing -= more;
        }
      }
      let nextCard = pl?.next_card ?? null;
      if (pl && nextCard === null) {
        nextCard = chooseCard(have);
        db.prepare('UPDATE players SET next_card = ? WHERE id = ?').run(nextCard, player);
      }
      const claimed = db.prepare('SELECT cards FROM claims WHERE player = ?').all(player).map((r) => r.cards);
      return { cards: have, nextCard, claimed, milestones: publicMilestones() };
    });
  }

  /** Hand out the gift for having `cards` different cards: once per player, and asking again shows the same code. */
  function claim(player, cards) {
    return tx(() => {
      const m = Number.isInteger(cards) && db.prepare('SELECT * FROM milestones WHERE cards = ?').get(cards);
      if (!m) throw new HttpError(404, 'Không có mốc quà này.');
      const gift = (r) => ({ milestone: cards, name: r.prize_name, desc: m.desc, icon: m.icon, rarity: r.rarity, code: r.code, expires: r.expires, at: r.at });
      const before = db.prepare('SELECT d.* FROM claims c JOIN draws d ON d.id = c.draw_id WHERE c.player = ? AND c.cards = ?').get(player, cards);
      if (before) return gift(before);
      const have = Object.keys(cardsOf(player)).length;
      if (have < cards) throw new HttpError(409, `Bạn mới sưu tầm được ${have}/${cards} lá.`);
      if (!m.active) throw new HttpError(409, 'Phần thưởng này đang tạm ngừng phát.');
      if (leftOf(m) === 0) throw new HttpError(409, 'Phần thưởng này đã phát hết.');
      const at = Date.now();
      const { voucherDays } = settings();
      const row = db.prepare(`INSERT INTO draws (at, day, player, prize_id, prize_name, rarity, code, expires, milestone)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`).get(at, dayOf(at), player, `moc:${cards}`, m.name, m.rarity, newCode(), voucherDays > 0 ? at + voucherDays * DAY_MS : null, cards);
      db.prepare('INSERT INTO claims (player, cards, draw_id) VALUES (?, ?, ?)').run(player, cards, row.id);
      db.prepare('UPDATE milestones SET won = won + 1 WHERE cards = ?').run(cards);
      return gift(row);
    });
  }

  // ---------------------------------------------------------------- the draw
  /** `asked`: the card the game has ready for a player the server has not dealt to yet (their first). */
  function draw(player, asked, { force, forceCard } = {}) {
    return tx(() => {
      const now = Date.now();
      const day = dayOf(now);
      const st = settings();
      const prizes = prizeRows().map(toPrize).filter((p) => p.active);
      const today = wonToday(day);
      const available = (p) => (p.quantity === null || p.won < p.quantity) && (p.dailyLimit === null || (today[p.id] ?? 0) < p.dailyLimit);
      const pl = db.prepare('SELECT * FROM players WHERE id = ?').get(player) ?? { id: player, streak: 0, draws: 0 };
      const pityTriggered = st.pityEvery > 0 && pl.streak >= st.pityEvery;
      const fallback = prizes.find((p) => p.fallback && available(p));
      const weighted = (pool) => {
        const total = pool.reduce((s, p) => s + p.rate, 0);
        if (total <= 0) return pool[randomInt(pool.length)];
        let r = Math.random() * total;
        for (const p of pool) if ((r -= p.rate) < 0) return p;
        return pool[pool.length - 1];
      };

      let prize = null;
      let test = false;
      if (dev && force && RARITIES.includes(force)) {
        // capture/testing only: pick that rarity and leave the stock alone
        const pool = prizes.filter((p) => p.rarity === force);
        if (pool.length) {
          prize = weighted(pool);
          test = true;
        }
      }
      if (!prize && pityTriggered) {
        const pool = prizes.filter((p) => TIER[p.rarity] >= 1 && p.rate > 0 && available(p));
        if (pool.length) prize = weighted(pool);
      }
      if (!prize) {
        // every rate is an absolute chance; an unlucky roll, a sold-out prize or a day's cap → fallback
        let r = Math.random() * 100;
        for (const p of prizes) {
          if ((r -= p.rate) < 0) {
            prize = p;
            break;
          }
        }
        if (!prize || !available(prize)) prize = fallback ?? null;
      }
      if (!prize) {
        const pool = prizes.filter(available);
        if (!pool.length) throw new HttpError(503, 'Kho quà đã hết. Vui lòng báo nhân viên.');
        prize = weighted(pool);
      }

      const code = prize.voucher ? newCode() : null;
      const expires = prize.voucher && st.voucherDays > 0 ? now + st.voucherDays * DAY_MS : null;
      db.prepare(`INSERT INTO draws (at, day, player, prize_id, prize_name, rarity, code, expires, pity, test)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(now, day, player, prize.id, prize.name, prize.rarity, code, expires, pityTriggered ? 1 : 0, test ? 1 : 0);
      if (!test) db.prepare('UPDATE prizes SET won = won + 1 WHERE id = ?').run(prize.id);
      const streak = TIER[prize.rarity] >= 1 ? 0 : pl.streak + 1;

      // the card says nothing about the prize; a big win swaps it for a "lucky" one
      const have = cardsOf(player);
      const card = dev && isCard(forceCard) ? forceCard
        : TIER[prize.rarity] >= 2 ? chooseCard(have, 4)
        : pl.next_card ?? (isCard(asked) ? asked : chooseCard(have));
      addCards(player, card, 1);
      have[card] = (have[card] ?? 0) + 1;
      const nextCard = chooseCard(have);
      db.prepare(`INSERT INTO players (id, streak, draws, last, next_card) VALUES (?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET streak = excluded.streak, draws = draws + 1, last = excluded.last, next_card = excluded.next_card`).run(player, streak, now, nextCard);
      return { prize: publicPrize(prize), code, expires, at: now, pityTriggered, streak, card, nextCard };
    });
  }

  // ---------------------------------------------------------------- admin
  // Signed with the account in it, so changing the name or the password ends every other session.
  const signToken = (exp) => createHmac('sha256', kvGet('secret')).update(`${exp}|${kvGet('admin_user')}|${kvGet('admin_hash')}`).digest();
  function makeToken(remember = false) {
    const exp = Date.now() + (remember ? REMEMBER_HOURS : TOKEN_HOURS) * 3600000;
    return { token: `${exp}.${signToken(exp).toString('base64url')}`, exp };
  }
  function checkToken(req) {
    const m = /^Bearer (\d+)\.([\w-]+)$/.exec(req.headers.authorization ?? '');
    if (!m || Number(m[1]) < Date.now()) throw new HttpError(401, 'Phiên đăng nhập đã hết hạn.');
    const want = signToken(m[1]);
    const got = Buffer.from(m[2], 'base64url');
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'Phiên đăng nhập không hợp lệ.');
  }
  const passwordOk = (pw) => typeof pw === 'string' && pw !== '' && checkPassword(pw, kvGet('admin_hash'));
  /** Both are always checked and the answer never says which one was wrong. */
  function loginOk(username, pw) {
    const name = String(username ?? '').trim().toLowerCase() === kvGet('admin_user').toLowerCase();
    return passwordOk(pw) && name;
  }

  function adminState() {
    const today = wonToday(dayOf(Date.now()));
    return {
      settings: settings(),
      prizes: prizeRows().map(toPrize).map((p) => ({ ...p, wonToday: today[p.id] ?? 0 })),
      original,
      milestones: milestoneRows().map((m) => ({ ...m, active: !!m.active, draws: drawsFor(m.cards) })),
      account: { username: kvGet('admin_user') },
    };
  }

  /** Draws per day and prize. Finished days never change, so they are counted once and kept: with two
   *  million draws a full count takes over a second, and every player's draw would wait for it. */
  const COUNT_DAYS = `SELECT day, prize_id AS id, prize_name AS name, rarity, MAX(milestone) AS milestone, COUNT(*) AS n, COUNT(code) AS codes FROM draws
    WHERE test = 0 AND day`;
  let past = { today: '', rows: [] };
  function countByDay(today) {
    if (past.today !== today) past = { today, rows: db.prepare(`${COUNT_DAYS} < ? GROUP BY day, prize_id`).all(today) };
    return [...past.rows, ...db.prepare(`${COUNT_DAYS} = ? GROUP BY prize_id`).all(today)];
  }

  /** Dashboard numbers: daily series for the last `days` days, wins per prize, and today's totals. */
  function adminStats(days) {
    const now = Date.now();
    const today = dayOf(now);
    const list = [];
    for (let i = days - 1; i >= 0; i--) list.push(dayOf(now - i * DAY_MS));
    const byDay = new Map(list.map((d) => [d, { day: d, draws: 0, codes: 0, redeemed: 0 }]));
    const byPrize = new Map();
    let draws = 0;
    for (const r of countByDay(today)) {
      const d = byDay.get(r.day);
      if (d) d.codes += r.codes;
      if (r.milestone) continue; // a gift for collecting cards: its code counts, but nobody drew it
      draws += r.n;
      if (!d) continue;
      d.draws += r.n;
      const p = byPrize.get(r.id) ?? { id: r.id, name: r.name, rarity: r.rarity, count: 0 };
      p.count += r.n;
      byPrize.set(r.id, p);
    }
    const since = new Date(`${list[0]}T00:00:00`).getTime();
    for (const r of db.prepare(`SELECT redeemed_at FROM ${CODES} WHERE code IS NOT NULL AND test = 0 AND redeemed_at >= ?`).all(since)) {
      const d = byDay.get(dayOf(r.redeemed_at));
      if (d) d.redeemed++;
    }
    const one = (sql, ...a) => db.prepare(sql).get(...a).n;
    return {
      days: [...byDay.values()],
      byPrize: [...byPrize.values()].sort((a, b) => b.count - a.count),
      totals: {
        draws,
        drawsYesterdaySoFar: one('SELECT COUNT(*) AS n FROM draws WHERE test = 0 AND milestone = 0 AND day = ? AND at <= ?', dayOf(now - DAY_MS), now - DAY_MS),
        players: one('SELECT COUNT(*) AS n FROM players'),
        playersToday: one('SELECT COUNT(DISTINCT player) AS n FROM draws WHERE test = 0 AND day = ?', today),
      },
    };
  }

  // Left to itself SQLite picks the unique index on `code` and then looks up every row, ten times slower.
  const CODES = 'draws INDEXED BY draws_codes';
  /** How many codes are in each state; test codes are left out. */
  function codeCounts() {
    const now = Date.now();
    const r = db.prepare(`SELECT COUNT(*) AS n, COUNT(redeemed_at) AS redeemed,
      COALESCE(SUM(redeemed_at IS NULL AND expires < ?), 0) AS expired FROM ${CODES} WHERE code IS NOT NULL AND test = 0`).get(now);
    return { all: r.n, active: r.n - r.redeemed - r.expired, redeemed: r.redeemed, expired: r.expired };
  }

  /** Codes list with a status filter, search and paging. */
  function listDraws(q, status, limit, offset) {
    const where = ['code IS NOT NULL'];
    const args = [];
    const now = Date.now();
    if (q) {
      where.push('code LIKE ?');
      args.push(`%${q}%`);
    } else where.push('test = 0');
    if (status === 'active') {
      where.push('redeemed_at IS NULL AND (expires IS NULL OR expires >= ?)');
      args.push(now);
    } else if (status === 'redeemed') where.push('redeemed_at IS NOT NULL');
    else if (status === 'expired') {
      where.push('redeemed_at IS NULL AND expires < ?');
      args.push(now);
    }
    const w = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS n FROM ${CODES} WHERE ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT * FROM ${CODES} WHERE ${w} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
    return { draws: rows.map(drawRow), total, counts: codeCounts() };
  }

  /** Edit the gifts for collecting cards. The milestones themselves (7, 14, 22 cards) are fixed. */
  function saveMilestones(list) {
    const known = milestoneRows().map((m) => m.cards);
    if (!Array.isArray(list) || !known.length) throw new HttpError(400, 'Không có mốc quà nào để lưu.');
    writeMilestones(list.map((m) => {
      if (!known.includes(m.cards)) throw new HttpError(400, `Không có mốc ${m.cards} lá.`);
      return m;
    }));
  }
  function writeMilestones(list) {
    const clean = list.map((m) => {
      const cards = Number(m.cards);
      if (!Number.isInteger(cards) || cards < 1 || cards > CARDS) throw new HttpError(400, `Mốc phải từ 1 đến ${CARDS} lá.`);
      const name = String(m.name ?? '').trim();
      if (!name) throw new HttpError(400, `Mốc ${cards} lá chưa có tên quà.`);
      return {
        cards, name, desc: String(m.desc ?? '').trim(), icon: ICONS.includes(m.icon) ? m.icon : 'giftbox',
        rarity: RARITIES.includes(m.rarity) ? m.rarity : 'rare', quantity: intOrNull(m.quantity, 0), active: m.active !== false,
      };
    });
    tx(() => {
      const put = db.prepare(`INSERT INTO milestones (cards, name, desc, icon, rarity, quantity, active) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cards) DO UPDATE SET name = excluded.name, desc = excluded.desc, icon = excluded.icon, rarity = excluded.rarity,
          quantity = excluded.quantity, active = excluded.active`);
      for (const m of clean) put.run(m.cards, m.name, m.desc, m.icon, m.rarity, m.quantity, m.active ? 1 : 0);
    });
  }

  const intOrNull = (v, min) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min) throw new HttpError(400, `Giá trị "${v}" phải là số nguyên từ ${min} trở lên.`);
    return n;
  };

  /** The list as it will be stored; throws with the reason when it cannot be. */
  function cleanPrizes(list) {
    if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Cần ít nhất một món quà.');
    const ids = new Set();
    const clean = list.map((p, i) => {
      const id = String(p.id ?? '').trim();
      const name = String(p.name ?? '').trim();
      if (!/^[a-z0-9_-]{1,32}$/i.test(id)) throw new HttpError(400, `Mã món quà "${id}" chỉ được dùng chữ, số, - và _.`);
      if (ids.has(id)) throw new HttpError(400, `Mã món quà "${id}" bị trùng.`);
      ids.add(id);
      if (!name) throw new HttpError(400, `Món quà thứ ${i + 1} chưa có tên.`);
      const rate = Number(p.rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new HttpError(400, `Tỉ lệ của "${name}" phải từ 0 đến 100%.`);
      return {
        id, pos: i, name, desc: String(p.desc ?? '').trim(),
        icon: ICONS.includes(p.icon) ? p.icon : 'giftbox',
        rarity: RARITIES.includes(p.rarity) ? p.rarity : 'common',
        rate: Math.round(rate * 10000) / 10000,
        quantity: intOrNull(p.quantity, 0), dailyLimit: intOrNull(p.dailyLimit, 1),
        voucher: !!p.voucher, extraTurns: Math.max(0, Math.min(5, Math.floor(Number(p.extraTurns) || 0))),
        active: p.active !== false, fallback: !!p.fallback,
      };
    });
    const active = clean.filter((p) => p.active);
    const sum = active.reduce((s, p) => s + p.rate, 0);
    if (sum > 100.0001) throw new HttpError(400, `Tổng tỉ lệ các quà đang bật là ${sum.toFixed(2)}%, không được vượt 100%.`);
    const fbs = clean.filter((p) => p.fallback);
    if (fbs.length !== 1) throw new HttpError(400, 'Hãy chọn đúng một món làm quà dự phòng.');
    const fb = fbs[0];
    if (!fb.active || fb.quantity !== null || fb.dailyLimit !== null)
      throw new HttpError(400, `Quà dự phòng "${fb.name}" phải đang bật và không giới hạn số lượng.`);
    return clean;
  }

  function savePrizes(list) {
    const clean = cleanPrizes(list);
    tx(() => {
      const keep = new Map(prizeRows().map((r) => [r.id, r.won]));
      db.exec('DELETE FROM prizes');
      const ins = db.prepare(`INSERT INTO prizes (id, pos, name, desc, icon, rarity, rate, quantity, daily_limit, won, voucher, extra_turns, active, fallback)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const p of clean) {
        ins.run(p.id, p.pos, p.name, p.desc, p.icon, p.rarity, p.rate, p.quantity, p.dailyLimit, keep.get(p.id) ?? 0,
          p.voucher ? 1 : 0, p.extraTurns, p.active ? 1 : 0, p.fallback ? 1 : 0);
      }
    });
  }

  function saveSettings(s) {
    const cur = settings();
    const next = { ...cur };
    for (const k of ['gameTitle', 'subtitle', 'shopName', 'codePrefix', 'redeemNote']) if (typeof s?.[k] === 'string') next[k] = s[k].trim();
    for (const [k, min, max] of [['turnsPerDay', 1, 99], ['pityEvery', 0, 50], ['voucherDays', 0, 365]]) {
      if (s?.[k] === undefined) continue;
      const n = Number(s[k]);
      if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `"${k}" phải là số nguyên từ ${min} đến ${max}.`);
      next[k] = n;
    }
    if (!next.gameTitle) throw new HttpError(400, 'Tên game không được để trống.');
    if (!/^[A-Z0-9]{2,10}$/.test(next.codePrefix)) throw new HttpError(400, 'Tiền tố mã chỉ gồm 2–10 chữ in hoa hoặc số.');
    kvSet('settings', JSON.stringify(next));
  }

  const drawRow = (r) => ({
    id: r.id, at: r.at, player: r.player, prizeId: r.prize_id, prizeName: r.prize_name, rarity: r.rarity,
    code: r.code, expires: r.expires, redeemedAt: r.redeemed_at, pity: !!r.pity, test: !!r.test,
    milestone: r.milestone,
  });

  // ---------------------------------------------------------------- http
  const hits = new Map();
  function limit(key, max, windowMs, what = 'Thao tác quá nhanh') {
    const now = Date.now();
    const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (arr.length >= max) throw new HttpError(429, `${what}. Vui lòng thử lại sau ${Math.ceil((arr[0] + windowMs - now) / 60000)} phút.`);
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 5000) for (const [k, a] of hits) if (now - a[a.length - 1] > 10 * 60000) hits.delete(k);
  }

  async function body(req) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > 256 * 1024) throw new HttpError(413, 'Dữ liệu quá lớn.');
      chunks.push(c);
    }
    if (!chunks.length) return {};
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new HttpError(400, 'Dữ liệu gửi lên không đúng định dạng.');
    }
  }

  function send(res, status, data) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data));
  }

  // ---------------------------------------------------------------- prizes on start
  // An empty database takes settings and prizes from config.json. A new `prizePlan` id in
  // config.json replaces the prize list once (won counts kept per id) and applies its pityEvery,
  // so a reworked prize plan reaches every server on its next deploy; admin edits stay otherwise.
  let original = []; // the prizes of config.json, for "Đặt lại cấu hình gốc" in the admin
  try {
    const raw = readConfig();
    try {
      if (Array.isArray(raw.prizes)) original = cleanPrizes(configPrizes(raw)).map(({ pos, ...p }) => ({ ...p, won: 0 }));
    } catch {
      /* the list in the file cannot be used: the admin then has no reset button */
    }
    const plan = typeof raw.prizePlan === 'string' && raw.prizePlan.trim() ? raw.prizePlan.trim() : null;
    if (!db.prepare('SELECT COUNT(*) AS n FROM prizes').get().n) {
      const st = { ...DEFAULT_SETTINGS };
      for (const k of Object.keys(st)) if (raw[k] !== undefined && typeof raw[k] === typeof st[k]) st[k] = raw[k];
      kvSet('settings', JSON.stringify(st));
      savePrizes(configPrizes(raw));
      if (plan) kvSet('prize_plan', plan);
      if (typeof raw.brandPlan === 'string') kvSet('brand_plan', raw.brandPlan);
      log('[tarot] Đã tạo dữ liệu quà ban đầu từ public/config.json');
    } else if (plan && kvGet('prize_plan') !== plan) {
      savePrizes(configPrizes(raw));
      if (typeof raw.pityEvery === 'number') kvSet('settings', JSON.stringify({ ...settings(), pityEvery: raw.pityEvery }));
      kvSet('prize_plan', plan);
      log(`[tarot] Đã áp dụng bộ quà "${plan}" từ public/config.json`);
    }
    // The gifts for collecting cards start from the file too; after that they are edited in the admin.
    if (Array.isArray(raw.milestones) && !milestoneRows().length) writeMilestones(raw.milestones);
    // A new `brandPlan` id renames the game once (title, shop name, subtitle); the admin can still edit them.
    const brand = typeof raw.brandPlan === 'string' && raw.brandPlan.trim() ? raw.brandPlan.trim() : null;
    if (brand && kvGet('brand_plan') !== brand) {
      const st = settings();
      for (const k of ['gameTitle', 'shopName', 'subtitle']) if (typeof raw[k] === 'string' && raw[k].trim()) st[k] = raw[k].trim();
      kvSet('settings', JSON.stringify(st));
      kvSet('brand_plan', brand);
      log(`[tarot] Đã đổi tên game thành "${st.gameTitle}" (${brand})`);
    }
  } catch (e) {
    // a bad config must not take the server down: keep the current prizes and say why
    log(`[tarot] Không áp dụng được quà từ public/config.json: ${e?.message || e}`);
  }

  // Moving hosts: SEED_DATA (from scripts/export_seed.mjs) carries the old server's draws, players and
  // won counts. It is merged in once, next to whatever was already drawn here.
  if (process.env.SEED_DATA && !kvGet('seeded')) {
    try {
      const seed = JSON.parse(gunzipSync(Buffer.from(process.env.SEED_DATA, 'base64')).toString('utf8'));
      const mine = db.prepare('SELECT COUNT(*) AS n FROM draws').get().n;
      tx(() => {
        // the old draws came first and keep their numbers; the ones made here move up behind them
        // (through negative numbers, so no two rows share one on the way)
        const shift = seed.draws.reduce((m, d) => Math.max(m, d.id), 0);
        db.prepare('UPDATE draws SET id = -(id + ?)').run(shift);
        db.prepare('UPDATE draws SET id = -id').run();
        db.prepare('UPDATE claims SET draw_id = draw_id + ?').run(shift);
        const addDraw = db.prepare(`INSERT INTO draws (id, at, day, player, prize_id, prize_name, rarity, code, expires, redeemed_at, pity, test, milestone)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        for (const d of seed.draws) addDraw.run(d.id, d.at, d.day, d.player, d.prize_id, d.prize_name, d.rarity, d.code, d.expires, d.redeemed_at, d.pity, d.test, d.milestone ?? 0);
        db.prepare("UPDATE sqlite_sequence SET seq = (SELECT MAX(id) FROM draws) WHERE name = 'draws'").run();
        // someone who played on both: add up their draws, keep the streak of their latest one
        const addPlayer = db.prepare(`INSERT INTO players (id, streak, draws, last) VALUES (?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET draws = draws + excluded.draws,
            streak = CASE WHEN COALESCE(excluded.last, 0) > COALESCE(last, 0) THEN excluded.streak ELSE streak END,
            last = MAX(COALESCE(last, 0), COALESCE(excluded.last, 0))`);
        for (const p of seed.players) addPlayer.run(p.id, p.streak, p.draws, p.last);
        const addWon = db.prepare('UPDATE prizes SET won = won + ? WHERE id = ?');
        for (const [id, won] of Object.entries(seed.won)) if (won) addWon.run(won, id);
        // an export from before the cards were kept has none of these
        for (const c of seed.cards ?? []) addCards(c.player, c.card, c.n);
        const addClaim = db.prepare('INSERT OR IGNORE INTO claims (player, cards, draw_id) VALUES (?, ?, ?)');
        for (const c of seed.claims ?? []) if (addClaim.run(c.player, c.cards, c.draw_id).changes) db.prepare('UPDATE milestones SET won = won + 1 WHERE cards = ?').run(c.cards);
        kvSet('seeded', new Date().toISOString());
      });
      log(`[tarot] Đã nhập dữ liệu cũ: ${seed.draws.length} lượt bốc, ${seed.players.length} người chơi`
        + (mine ? `; giữ nguyên ${mine} lượt đã bốc trên máy chủ này` : ''));
      const over = db.prepare('SELECT name, won, quantity FROM prizes WHERE quantity IS NOT NULL AND won > quantity').all();
      for (const p of over) log(`[tarot] Lưu ý: "${p.name}" đã phát ${p.won}/${p.quantity} giải sau khi gộp`);
    } catch (e) {
      log(`[tarot] Không nhập được dữ liệu cũ: ${e?.message || e}`);
    }
  }

  const playerOf = (b) => {
    if (typeof b.player === 'string' && /^[\w-]{8,64}$/.test(b.player)) return b.player;
    throw new HttpError(400, 'Thiếu mã người chơi.');
  };

  const handle = async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const p = url.pathname.replace(/^.*?\/api\//, '/api/');
    const ip = clientIp(req);
    try {
      const m = req.method;
      if (m === 'GET' && p === '/api/config') {
        return send(res, 200, { settings: settings(), prizes: prizeRows().map(toPrize).filter((x) => x.active).map(publicPrize), milestones: publicMilestones() });
      }
      if (m === 'POST' && p === '/api/draw') {
        if (!dev) limit(`draw:${ip}`, 300, 10 * 60000);
        const b = await body(req);
        return send(res, 200, draw(playerOf(b), b.card, b));
      }
      if (m === 'POST' && p === '/api/player') {
        if (!dev) limit(`player:${ip}`, 600, 10 * 60000);
        const b = await body(req);
        return send(res, 200, playerState(playerOf(b), b.cards));
      }
      if (m === 'POST' && p === '/api/claim') {
        if (!dev) limit(`claim:${ip}`, 100, 10 * 60000);
        const b = await body(req);
        return send(res, 200, claim(playerOf(b), b.milestone));
      }
      if (m === 'POST' && p === '/api/admin/login') {
        const b = await body(req);
        // per visitor, and in all (an address can be faked); a good login takes its tries back
        limit(`login:${ip}`, 8, 5 * 60000, 'Bạn đã đăng nhập sai nhiều lần');
        limit('login', 60, 5 * 60000, 'Có quá nhiều lần đăng nhập sai');
        if (!loginOk(b.username, b.password)) throw new HttpError(401, 'Tài khoản hoặc mật khẩu không đúng.');
        hits.delete(`login:${ip}`);
        hits.get('login')?.pop();
        return send(res, 200, makeToken(b.remember === true));
      }
      if (p.startsWith('/api/admin/')) {
        checkToken(req);
        if (m === 'GET' && p === '/api/admin/state') return send(res, 200, adminState());
        if (m === 'PUT' && p === '/api/admin/prizes') {
          savePrizes((await body(req)).prizes);
          return send(res, 200, adminState());
        }
        if (m === 'PUT' && p === '/api/admin/settings') {
          saveSettings((await body(req)).settings);
          return send(res, 200, adminState());
        }
        if (m === 'PUT' && p === '/api/admin/milestones') {
          saveMilestones((await body(req)).milestones);
          return send(res, 200, adminState());
        }
        if (m === 'POST' && p === '/api/admin/reset-won') {
          db.exec('UPDATE prizes SET won = 0; UPDATE milestones SET won = 0');
          return send(res, 200, adminState());
        }
        if (m === 'GET' && p === '/api/admin/draws') {
          const q = (url.searchParams.get('q') ?? '').trim().toUpperCase().replace(/[%_]/g, '');
          const status = url.searchParams.get('status') ?? 'all';
          const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
          const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
          return send(res, 200, listDraws(q, status, limit, offset));
        }
        if (m === 'GET' && p === '/api/admin/stats') {
          const days = Math.min(60, Math.max(7, Number(url.searchParams.get('days')) || 14));
          return send(res, 200, adminStats(days));
        }
        if (m === 'POST' && p === '/api/admin/redeem') {
          const code = String((await body(req)).code ?? '').trim().toUpperCase();
          const row = db.prepare('SELECT * FROM draws WHERE code = ?').get(code);
          if (!row) throw new HttpError(404, `Không tìm thấy mã ${code}.`);
          if (row.redeemed_at) throw new HttpError(409, `Mã ${code} đã được đổi lúc ${new Date(row.redeemed_at).toLocaleString('vi-VN')}.`);
          if (row.expires && row.expires < Date.now()) throw new HttpError(410, `Mã ${code} đã hết hạn.`);
          db.prepare('UPDATE draws SET redeemed_at = ? WHERE id = ?').run(Date.now(), row.id);
          return send(res, 200, { draw: drawRow(db.prepare('SELECT * FROM draws WHERE id = ?').get(row.id)) });
        }
        if (m === 'POST' && p === '/api/admin/account') {
          const b = await body(req);
          const username = String(b.username ?? '').trim();
          const next = typeof b.next === 'string' ? b.next : '';
          // 400, not 401: a typo here must not end the session
          if (!passwordOk(b.current)) throw new HttpError(400, 'Mật khẩu hiện tại không đúng.');
          if (!USERNAME.test(username)) throw new HttpError(400, 'Tên đăng nhập cần 3–40 ký tự, gồm chữ không dấu, số và các dấu . _ - @');
          if (next && next.length < 8) throw new HttpError(400, 'Mật khẩu mới cần ít nhất 8 ký tự.');
          tx(() => {
            kvSet('admin_user', username);
            if (next) kvSet('admin_hash', hashPassword(next));
          });
          if (next) rmSync(pwFile, { force: true });
          return send(res, 200, { account: { username }, ...makeToken(b.remember === true) });
        }
      }
      throw new HttpError(404, 'Không có đường dẫn này.');
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      log(`[tarot] ${e?.stack || e}`);
      return send(res, 500, { error: 'Máy chủ gặp lỗi.' });
    }
  };
  // The bot guard (botguard.mjs) signs its passes with a key derived from this server's secret,
  // so passes survive a restart.
  handle.guardKey = createHmac('sha256', kvGet('secret')).update('bot-guard').digest();
  return handle;
}
