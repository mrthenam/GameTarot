// Small UI kit for the admin: icons, formatting, toasts, confirm dialog, drawer, shared tooltip.
import {
  createElement, LayoutDashboard, Gift, TicketCheck, Settings, Moon, Sun, LogOut, Plus, Pencil, Trash2, RotateCcw,
  Sparkles, Ticket, ChevronLeft, ChevronRight, X, Check, CircleCheck, CircleAlert, TriangleAlert, Eye, EyeOff,
  KeyRound, Table2, ChartColumn, RefreshCw, Clock, CircleX, Inbox, Lock, ArrowUp, ArrowDown, UserRound,
  Menu, Search, Bell, ChevronDown, Users, TrendingUp, TrendingDown, CalendarDays, type IconNode,
} from 'lucide';
import type { AdminState, Prize, Rarity } from './api';

const ICONS = {
  dashboard: LayoutDashboard, gift: Gift, ticketCheck: TicketCheck, settings: Settings, moon: Moon, sun: Sun,
  logout: LogOut, plus: Plus, edit: Pencil, trash: Trash2, reset: RotateCcw, sparkles: Sparkles, ticket: Ticket,
  left: ChevronLeft, right: ChevronRight, x: X, check: Check, ok: CircleCheck, alert: CircleAlert,
  warn: TriangleAlert, eye: Eye, eyeOff: EyeOff, key: KeyRound, table: Table2, chart: ChartColumn, refresh: RefreshCw,
  clock: Clock, fail: CircleX, inbox: Inbox, lock: Lock, up: ArrowUp, down: ArrowDown, user: UserRound,
  menu: Menu, search: Search, bell: Bell, more: ChevronDown, users: Users, rise: TrendingUp, fall: TrendingDown, calendar: CalendarDays,
} satisfies Record<string, IconNode>;
export type IconName = keyof typeof ICONS;

const iconCache = new Map<string, string>();
export function icon(name: IconName, size = 18): string {
  const k = `${name}:${size}`;
  let s = iconCache.get(k);
  if (!s) {
    const el = createElement(ICONS[name]);
    el.setAttribute('width', String(size));
    el.setAttribute('height', String(size));
    el.setAttribute('aria-hidden', 'true');
    s = el.outerHTML;
    iconCache.set(k, s);
  }
  return s;
}

const prizeIcons = import.meta.glob('../assets/icons/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const prizeIconUrl = (n: string) => prizeIcons[`../assets/icons/${n}.webp`] ?? prizeIcons['../assets/icons/giftbox.webp'];
export const PRIZE_ICONS: Record<string, string> = {
  star: 'Ngôi sao', hourglass: 'Đồng hồ cát', ticket: 'Vé giảm giá', giftbox: 'Hộp quà', tea: 'Đồ uống',
  envelope: 'Bao lì xì', crown: 'Vương miện', cake: 'Bánh ngọt', crystal: 'Pha lê',
  bottle: 'Bình nước gấu', 'woven-bag': 'Túi nhựa đan', teddy: 'Gấu bông & túi gấm', notebook: 'Sổ tay',
  keychain: 'Móc khoá', bracelet: 'Vòng tay', topping: 'Topping', upsize: 'Nâng size', discount: 'Phiếu giảm 20%',
  buy2get1: 'Mua 2 tặng 1', bogo: 'Hóa đơn tặng ly', wishcard: 'Thẻ câu chúc',
};

export const RARITY: Record<Rarity, string> = { common: 'Thường', rare: 'Hiếm', epic: 'Sử Thi', legendary: 'Huyền Thoại' };
export const rarityBadge = (r: Rarity) => `<span class="badge r-${r}">${RARITY[r]}</span>`;

/** The picture of the gift a code is for: a prize, or a gift for collecting cards. */
export const giftIconUrl = (s: AdminState, d: { prizeId: string; milestone: number }) =>
  prizeIconUrl((d.milestone ? s.milestones.find((m) => m.cards === d.milestone) : s.prizes.find((p) => p.id === d.prizeId))?.icon ?? 'giftbox');
export const iconPicker = (current: string) => `<div class="icon-pick">${Object.entries(PRIZE_ICONS).map(([k, label]) => `
  <label title="${label}"><input type="radio" name="icon" value="${k}" ${k === current ? 'checked' : ''} aria-label="${label}"><span><img src="${prizeIconUrl(k)}" alt="" loading="lazy"></span></label>`).join('')}</div>`;
export const rarityOptions = (current: Rarity) => (Object.keys(RARITY) as Rarity[]).map((k) => `<option value="${k}" ${k === current ? 'selected' : ''}>${RARITY[k]}</option>`).join('');

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fmt = (n: number, digits = 0) => n.toLocaleString('vi-VN', { maximumFractionDigits: digits });
export const pct = (n: number, digits = 1) => `${fmt(n, digits)}%`;
const p2 = (n: number) => String(n).padStart(2, '0');
/** 16/11 14:05, or 16/11/2026 14:05 */
export function when(ms: number, withYear = false) {
  const d = new Date(ms);
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}${withYear ? `/${d.getFullYear()}` : ''} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
/** 14:05 for today, 16/11 for another day. */
export const clock = (ms: number) => (new Date(ms).toDateString() === new Date().toDateString() ? when(ms).slice(6) : when(ms).slice(0, 5));
export function dayLabel(day: string, long = false) {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return long
    ? dt.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })
    : `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

/** Status of a voucher code as a badge. */
export function codeStatus(d: { code: string | null; redeemedAt: number | null; expires: number | null }, now = Date.now()) {
  if (!d.code) return { key: 'none', html: '<span class="badge b-muted">Không có mã</span>' };
  if (d.redeemedAt) return { key: 'redeemed', html: `<span class="badge b-plum">${icon('check', 13)}Đã đổi</span>` };
  if (d.expires && d.expires < now) return { key: 'expired', html: `<span class="badge b-warning">${icon('clock', 13)}Hết hạn</span>` };
  return { key: 'active', html: `<span class="badge b-success">${icon('ticket', 13)}Chưa đổi</span>` };
}

/** What is left of a prize, with the cell that shows it. `alert`: being given out, and gone or nearly. */
export function stockOf(p: Pick<Prize, 'quantity' | 'won' | 'dailyLimit' | 'wonToday' | 'active'>) {
  const left = p.quantity === null ? null : Math.max(0, p.quantity - p.won);
  const ratio = left === null ? 1 : p.quantity ? left / p.quantity : 0;
  const out = left === 0;
  const low = !out && left !== null && ratio <= 0.1;
  const capped = !out && p.dailyLimit !== null && (p.wonToday ?? 0) >= p.dailyLimit;
  const html = left === null ? '<span class="muted">Không giới hạn</span>' : `<div class="stock">
    <div class="stock-line"><span class="num"><b>${fmt(left)}</b> / ${fmt(p.quantity ?? 0)}</span>${out ? '<span class="badge b-danger">Hết</span>' : low ? '<span class="badge b-warning">Sắp hết</span>' : ''}</div>
    <div class="bar ${out || low ? 'low' : ''}"><i style="width:${ratio * 100}%"></i></div></div>`;
  return { left, ratio, out, low, capped, alert: p.active && (out || low), html };
}

/** Page buttons for a list; `page` counts from 0. Empty when everything fits on one page. */
export function pager(page: number, pages: number) {
  if (pages <= 1) return '';
  const nums: (number | '…')[] = [];
  for (let i = 0; i < pages; i++) {
    if (i === 0 || i === pages - 1 || Math.abs(i - page) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return `<nav class="pager" aria-label="Phân trang">
    <button data-page="${page - 1}" ${page === 0 ? 'disabled' : ''} aria-label="Trang trước">${icon('left', 16)}</button>
    ${nums.map((n) => (n === '…' ? '<span>…</span>' : `<button data-page="${n}" ${n === page ? 'aria-current="page"' : ''} aria-label="Trang ${n + 1}">${fmt(n + 1)}</button>`)).join('')}
    <button data-page="${page + 1}" ${page >= pages - 1 ? 'disabled' : ''} aria-label="Trang sau">${icon('right', 16)}</button></nav>`;
}

/** Grey blocks in the shape of what is loading. */
export const skeleton = (rows: number, height: number) => `<div class="skels" aria-hidden="true">${`<div class="skel" style="height:${height}px"></div>`.repeat(rows)}</div>`;

// ---------------------------------------------------------------- toasts
let toastBox: HTMLElement | null = null;
export function toast(msg: string, kind: 'ok' | 'error' = 'ok') {
  if (!toastBox) {
    toastBox = document.createElement('div');
    toastBox.className = 'toasts';
    toastBox.setAttribute('role', 'status');
    document.body.append(toastBox);
  }
  const t = document.createElement('div');
  t.className = `toast ${kind === 'error' ? 'error' : ''}`;
  t.innerHTML = `${icon(kind === 'error' ? 'alert' : 'ok', 18)}<span>${esc(msg)}</span>`;
  toastBox.replaceChildren(t); // one at a time, the latest
  setTimeout(() => leave(t), kind === 'error' ? 6000 : 3000);
}

/** Take an element away with its exit animation (.leaving in admin.css), or at once when motion is reduced. */
export function leave(el: HTMLElement) {
  if (!el.isConnected) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return el.remove();
  el.inert = true;
  el.classList.add('leaving');
  // gone when every exit animation inside it has finished (or been cancelled), at once if there are none
  void Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => el.remove());
}

// ---------------------------------------------------------------- overlays
/** Open overlays, top one last: Escape closes the top one only. */
const overlays: (() => void)[] = [];
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') overlays[overlays.length - 1]?.();
});

/** Show an overlay (drawer, dialog, the slide-out menu): the page behind can't be reached until it closes, then focus goes back where it was. */
export function openOverlay(wrap: HTMLElement, onEscape: () => void) {
  const back = document.activeElement as HTMLElement | null;
  const behind = ([...document.body.children] as HTMLElement[]).filter((el) => !el.inert && el !== toastBox);
  behind.forEach((el) => (el.inert = true));
  document.body.append(wrap);
  document.documentElement.style.overflow = 'hidden';
  overlays.push(onEscape);
  return () => {
    leave(wrap);
    overlays.splice(overlays.indexOf(onEscape), 1);
    behind.forEach((el) => (el.inert = false));
    if (!overlays.length) document.documentElement.style.overflow = '';
    (back?.isConnected ? back : document.getElementById('view'))?.focus({ preventScroll: true });
  };
}

export function confirmDialog(opts: { title: string; body: string; ok: string; cancel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `
      <div class="backdrop"></div>
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="mdl-title" aria-describedby="mdl-body">
        <h3 id="mdl-title">${esc(opts.title)}</h3>
        <div class="modal-body" id="mdl-body">${opts.body}</div>
        <div class="modal-actions">
          <button class="btn" data-x="cancel">${esc(opts.cancel ?? 'Hủy')}</button>
          <button class="btn ${opts.danger ? 'danger' : 'primary'}" data-x="ok">${esc(opts.ok)}</button>
        </div>
      </div>`;
    const done = (v: boolean) => {
      hide();
      resolve(v);
    };
    const hide = openOverlay(wrap, () => done(false));
    wrap.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.classList.contains('backdrop') || t.closest('[data-x=cancel]')) done(false);
      else if (t.closest('[data-x=ok]')) done(true);
    });
    // a dangerous choice should not be one stray Enter away
    wrap.querySelector<HTMLButtonElement>(`[data-x=${opts.danger ? 'cancel' : 'ok'}]`)!.focus();
  });
}

export interface Drawer {
  el: HTMLElement;
  body: HTMLElement;
  close: () => void;
}
/** `unsaved` tells whether closing would lose edits; then the drawer asks before it closes. */
export function openDrawer(title: string, bodyHtml: string, footHtml: string, unsaved: () => boolean = () => false): Drawer {
  const wrap = document.createElement('div');
  wrap.className = 'drawer-wrap';
  wrap.innerHTML = `
    <div class="backdrop"></div>
    <div class="drawer" role="dialog" aria-modal="true" aria-labelledby="drw-title">
      <div class="drawer-head"><h2 id="drw-title">${esc(title)}</h2><button class="icon-btn" data-x="close" aria-label="Đóng">${icon('x', 20)}</button></div>
      <div class="drawer-body">${bodyHtml}</div>
      <div class="drawer-foot">${footHtml}</div>
    </div>`;
  const ask = async () => {
    if (unsaved() && !(await confirmDialog({ title: 'Bỏ các thay đổi?', body: 'Bạn có thay đổi chưa lưu.', ok: 'Bỏ thay đổi', cancel: 'Sửa tiếp', danger: true }))) return;
    close();
  };
  const close = openOverlay(wrap, () => void ask());
  wrap.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.classList.contains('backdrop') || t.closest('[data-x=close]')) void ask();
  });
  return { el: wrap, body: wrap.querySelector('.drawer-body')!, close };
}

// ---------------------------------------------------------------- tooltip (charts)
export function showTip(host: HTMLElement, x: number, y: number, html: string) {
  let tip = host.querySelector<HTMLElement>('.tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'tip';
    tip.setAttribute('role', 'tooltip');
    host.append(tip);
  }
  tip.innerHTML = html;
  const w = host.clientWidth;
  tip.style.left = `${Math.max(80, Math.min(w - 80, x))}px`;
  tip.style.top = `${y}px`;
  tip.style.display = 'block';
}
export function hideTip(host: HTMLElement) {
  const tip = host.querySelector<HTMLElement>('.tip');
  if (tip) tip.style.display = 'none';
}
