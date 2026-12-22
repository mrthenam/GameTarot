// Admin dashboard (admin.html): a top bar with the menu, a code search and the account, a slide-out menu,
// a bottom bar on phones; hash routes, login, themes.
// Pages: Tổng quan (#/), Đổi quà (#/ma-qua), Quà & tỉ lệ (#/qua), Cài đặt (#/cai-dat).
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/cormorant-garamond/600.css';
import './admin.css';
import { api, auth, type AdminState } from './api';
import { confirmDialog, dayLabel, esc, fmt, icon, openOverlay, prizeIconUrl, stockOf, toast, type IconName } from './ui';
import { renderOverview } from './pages/overview';
import { renderPrizes } from './pages/prizes';
import { renderCodes } from './pages/codes';
import { renderSettings } from './pages/settings';
import { renderLogin } from './pages/login';

export interface Ctx {
  state: AdminState;
  setState: (s: AdminState) => void;
  /** The open page holds edits that are not saved yet; leaving it asks first. */
  dirty: boolean;
}

type Route = 'overview' | 'codes' | 'prizes' | 'settings';
const ROUTES: Record<Route, { hash: string; title: string; sub: string; icon: IconName }> = {
  overview: { hash: '#/', title: 'Tổng quan', sub: '', icon: 'dashboard' },
  codes: { hash: '#/ma-qua', title: 'Đổi quà', sub: 'Kiểm tra mã khách đưa và xem các mã đã phát.', icon: 'ticketCheck' },
  prizes: { hash: '#/qua', title: 'Quà & tỉ lệ', sub: 'Đặt món quà, tỉ lệ trúng và số giải.', icon: 'gift' },
  settings: { hash: '#/cai-dat', title: 'Cài đặt', sub: 'Tên cửa hàng, lượt chơi, mã quà và tài khoản đăng nhập.', icon: 'settings' },
};
const NAV = Object.keys(ROUTES) as Route[];

const app = document.getElementById('app')!;
const THEME_KEY = 'tarot-admin-theme';
/** The game's and the shop's names from settings; the login page reads them from /api/config. */
let gameTitle = 'Tarot Ánh Trăng';
let shopName = '';
let cleanup: (() => void) | null = null;
let refreshTimer = 0;

const ctx: Ctx = {
  state: null as unknown as AdminState,
  dirty: false,
  setState(s) {
    ctx.state = s;
    gameTitle = s.settings.gameTitle || gameTitle;
    shopName = s.settings.shopName;
    fillShell();
  },
};

// ---------------------------------------------------------------- theme
// admin.html sets data-theme before the first paint: the saved choice, else the device's.
const isDark = () => document.documentElement.dataset.theme === 'dark';
function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}
function setTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  try {
    localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
  } catch {
    /* per-viewer convenience only */
  }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  if (savedTheme()) return;
  document.documentElement.dataset.theme = e.matches ? 'dark' : 'light';
  drawThemeButton();
});

// ---------------------------------------------------------------- routing
function parseHash(): { route: Route; params: URLSearchParams } {
  const [path, query] = location.hash.replace(/^#/, '').split('?');
  const route = NAV.find((r) => ROUTES[r].hash === `#${path || '/'}`) ?? 'overview';
  return { route, params: new URLSearchParams(query ?? '') };
}

// ---------------------------------------------------------------- login
function showLogin(notice = '') {
  clearInterval(refreshTimer);
  cleanup?.();
  cleanup = null;
  ctx.dirty = false;
  renderLogin(app, { gameTitle, shopName }, notice, boot);
}
auth.onLost((msg) => showLogin(msg));

// ---------------------------------------------------------------- shell
const names = '<span class="brand-names"><b data-fill="title"></b><small data-fill="shop"></small></span>';
const brand = `<a class="brand" href="#/"><img src="${prizeIconUrl('crystal')}" alt="">${names}</a>`;
const count = '<span class="count" data-low hidden></span>';
const links = (routes: Route[], size = 0) => routes.map((r) => `<a href="${ROUTES[r].hash}" data-route="${r}">${size ? icon(ROUTES[r].icon, size) : ''}<span>${ROUTES[r].title}</span>${r === 'prizes' && size ? count : ''}</a>`).join('');
const mark = '<span class="nav-mark" aria-hidden="true" hidden></span>';
const themeName = () => (isDark() ? 'Giao diện sáng' : 'Giao diện tối');

function renderShell() {
  app.innerHTML = `
    <button class="skip" data-act="skip">Tới nội dung chính</button>
    <header class="topbar"><div class="topbar-in">
      ${brand}
      <button class="bar-btn filled" data-act="menu" aria-label="Mở menu" aria-haspopup="dialog">${icon('menu', 18)}</button>
      <form class="quick" role="search">${icon('search', 17)}<input id="quick" name="q" aria-label="Kiểm tra mã quà" placeholder="Kiểm tra mã quà" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="search" maxlength="24"></form>
      <nav class="top-nav" aria-label="Menu chính">${mark}${links(NAV)}</nav>
      <div class="bar-end">
        <button class="bar-btn" data-act="theme"></button>
        <div class="pop-host"><button class="bar-btn" data-act="alerts" aria-expanded="false">${icon('bell', 19)}${count}</button></div>
        <a class="bar-btn game" href="./" target="_blank" rel="noopener" aria-label="Mở game" title="Mở game">${icon('sparkles', 19)}</a>
        <div class="pop-host"><button class="account" data-act="user" aria-expanded="false" aria-label="Tài khoản"><span class="avatar" data-fill="initials"></span><span class="who"><b data-fill="account"></b><small>Quản trị</small></span>${icon('more', 15)}</button></div>
      </div>
    </div></header>
    <main class="content">
      <div class="page-head"><div><h1 id="page-title"></h1><p id="page-sub"></p></div><div class="head-actions" id="head-actions"></div></div>
      <div id="view" tabindex="-1"></div>
    </main>
    <nav class="tabbar" aria-label="Menu chính">${mark}${links(NAV, 22)}</nav>`;
  app.querySelector<HTMLFormElement>('.quick')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = app.querySelector<HTMLInputElement>('#quick')!;
    const code = input.value.trim();
    if (!code) return;
    input.value = '';
    void go(`${ROUTES.codes.hash}?q=${encodeURIComponent(code)}`);
  });
  drawThemeButton();
  fillShell();
  void renderRoute();
}

function drawThemeButton() {
  const b = app.querySelector<HTMLElement>('.topbar [data-act=theme]');
  if (!b) return;
  b.innerHTML = icon(isDark() ? 'sun' : 'moon', 19);
  b.setAttribute('aria-label', themeName());
  b.title = themeName();
}

/** Open a page, asking first when the one you are on has edits that are not saved. */
async function go(hash: string) {
  if (ctx.dirty && !(await confirmDialog({ title: 'Bỏ các thay đổi?', body: 'Bạn có thay đổi chưa lưu ở trang này.', ok: 'Bỏ thay đổi', cancel: 'Ở lại', danger: true }))) return;
  ctx.dirty = false;
  if (location.hash === hash) void renderRoute();
  else location.hash = hash;
}

// the slide-out menu
let closeSide: (() => void) | null = null;
function openSide() {
  const wrap = document.createElement('div');
  wrap.className = 'side-wrap';
  wrap.innerHTML = `
    <div class="backdrop" data-act="side-close"></div>
    <aside class="sidebar" role="dialog" aria-modal="true" aria-label="Menu">
      <div class="side-head">${brand}<button class="icon-btn" data-act="side-close" aria-label="Đóng menu">${icon('x', 19)}</button></div>
      <div class="side-user"><span class="avatar" data-fill="initials"></span><span><b data-fill="account"></b><small>Tài khoản quản trị</small></span></div>
      <nav class="side-nav" aria-label="Menu">
        <p>Cửa hàng</p>${links(['overview', 'codes', 'prizes'], 18)}
        <p>Hệ thống</p>${links(['settings'], 18)}
        <a href="./" target="_blank" rel="noopener">${icon('sparkles', 18)}<span>Mở game</span></a>
        <button data-act="logout">${icon('logout', 18)}<span>Đăng xuất</span></button>
      </nav>
    </aside>`;
  const hide = openOverlay(wrap, () => closeSide?.());
  closeSide = () => {
    closeSide = null;
    hide();
  };
  fillShell();
  markCurrent();
  wrap.querySelector<HTMLElement>('.side-nav a[aria-current]')?.focus();
}

function markCurrent() {
  const { route } = parseHash();
  document.querySelectorAll<HTMLElement>('[data-route]').forEach((a) => {
    if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

/** The current-page marker (one per menu) slides from the page you left to the one you chose. */
function placeMarks(slide = true) {
  app.querySelectorAll<HTMLElement>('.nav-mark').forEach((m) => {
    const a = m.parentElement!.querySelector<HTMLElement>('a[aria-current]');
    if (!a?.offsetWidth) return; // this menu is not on screen at this width
    const glide = slide && !m.hidden;
    m.classList.toggle('live', glide);
    if (m.parentElement!.classList.contains('top-nav')) {
      m.style.width = `${a.offsetWidth}px`;
      m.style.transform = `translateX(${a.offsetLeft}px)`;
    } else m.style.transform = `translateX(${a.offsetLeft + (a.offsetWidth - 44) / 2}px)`; // the mark is 44px wide
    m.hidden = false;
    if (!glide) {
      void m.offsetWidth; // settle in place first, then later moves glide
      m.classList.add('live');
    }
  });
}
let resizing = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => placeMarks(false));
});

const lowStock = () => ctx.state.prizes.map((p) => ({ p, s: stockOf(p) })).filter(({ s }) => s.alert)
  .sort((a, b) => Number(b.s.out) - Number(a.s.out) || a.s.ratio - b.s.ratio);

/** Names and the low-stock count change without the page being drawn again. */
function fillShell() {
  const name = ctx.state.account.username;
  const text: Record<string, string> = { title: gameTitle, shop: shopName || 'Trang quản trị', account: name, initials: name.slice(0, 2).toUpperCase() };
  document.querySelectorAll<HTMLElement>('[data-fill]').forEach((el) => (el.textContent = text[el.dataset.fill!]));
  const low = lowStock().length;
  document.querySelectorAll<HTMLElement>('[data-low]').forEach((el) => {
    el.hidden = low === 0;
    el.textContent = String(low);
    const host = el.parentElement!;
    const title = host.dataset.route ? ROUTES.prizes.title : 'Thông báo kho quà';
    host.setAttribute('aria-label', low ? `${title}, ${low} món hết hoặc sắp hết` : title);
  });
}

const failed = (view: HTMLElement, e: unknown) => {
  view.innerHTML = `<div class="well empty">${icon('warn', 28)}<b>Chưa tải được số liệu</b><span>${esc((e as Error).message)}</span><button class="btn">Tải lại</button></div>`;
  view.querySelector('button')!.addEventListener('click', () => void renderRoute());
};

async function renderRoute() {
  const { route, params } = parseHash();
  cleanup?.();
  cleanup = null;
  ctx.dirty = false;
  clearInterval(refreshTimer);
  closeMenu();
  closeSide?.();
  markCurrent();
  placeMarks();
  const r = ROUTES[route];
  document.title = `${r.title} · Quản trị ${gameTitle}`;
  app.querySelector('#page-title')!.textContent = r.title;
  const sub = app.querySelector<HTMLElement>('#page-sub')!;
  sub.textContent = r.sub;
  const actions = app.querySelector<HTMLElement>('#head-actions')!;
  actions.innerHTML = route === 'prizes' ? '' : `<nav class="crumbs" aria-label="Vị trí"><a href="#/">Quản trị</a>${icon('right', 14)}<span aria-current="page">${r.title}</span></nav>`;
  // a fresh view element per page, so page listeners never pile up
  const view = document.createElement('div');
  view.id = 'view';
  view.tabIndex = -1;
  app.querySelector('#view')!.replaceWith(view);
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });

  if (route === 'overview') {
    const now = new Date();
    const date = dayLabel(`${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`, true);
    sub.textContent = date;
    const page = renderOverview(view, ctx);
    cleanup = page.stop;
    const load = async () => {
      ctx.setState(await api<AdminState>('GET', '/admin/state'));
      await page.refresh();
      if (view.isConnected) sub.textContent = `${date}. Số liệu lúc ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}, tự cập nhật.`;
    };
    view.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-act=refresh]')) load().then(() => toast('Đã làm mới số liệu')).catch((ex) => toast((ex as Error).message, 'error'));
    });
    refreshTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void load().catch(() => {
        if (view.isConnected) sub.textContent = `${date}. Mất kết nối, đang thử lại.`;
      });
    }, 30000);
    await load().catch((e) => {
      if (view.isConnected) failed(view, e);
    });
  } else if (route === 'prizes') {
    const page = renderPrizes(view, ctx, params);
    actions.innerHTML = `<button class="btn" data-act="reset-won">${icon('reset', 17)}Bắt đầu đợt mới</button><button class="btn primary" data-act="add">${icon('plus', 17)}Thêm món quà</button>`;
    actions.querySelector('[data-act=add]')!.addEventListener('click', page.add);
    actions.querySelector('[data-act=reset-won]')!.addEventListener('click', () => void page.resetWon());
  } else if (route === 'codes') renderCodes(view, ctx, params);
  else renderSettings(view, ctx);
}

// ---------------------------------------------------------------- global events
document.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  // leaving a form with edits asks first
  const link = el.closest<HTMLAnchorElement>('a[href^="#"]');
  if (link && auth.token) {
    if (link.closest('.side-wrap')) closeSide?.();
    if (ctx.dirty) {
      e.preventDefault();
      return void go(link.getAttribute('href')!);
    }
  }
  const t = el.closest<HTMLElement>('[data-act]');
  if (document.querySelector('.menu-pop') && !el.closest('.pop-host')) closeMenu();
  switch (t?.dataset.act) {
    case 'skip':
      app.querySelector<HTMLElement>('#view')?.focus();
      break;
    case 'menu':
      openSide();
      break;
    case 'side-close':
      closeSide?.();
      break;
    case 'user':
      toggleMenu(t, `
        <a href="${ROUTES.settings.hash}">${icon('key', 17)}Đổi mật khẩu</a>
        <a href="./" target="_blank" rel="noopener">${icon('sparkles', 17)}Mở game</a>
        <button data-act="logout">${icon('logout', 17)}Đăng xuất</button>`);
      break;
    case 'alerts':
      toggleMenu(t, alertList());
      break;
    case 'theme':
      setTheme(!isDark());
      drawThemeButton();
      break;
    case 'logout':
      closeSide?.();
      auth.set(null);
      showLogin();
      break;
  }
});

function alertList() {
  const list = lowStock();
  if (!list.length) return `<p class="pop-title">Kho quà</p><p class="pop-note">Chưa có món nào hết hoặc sắp hết.</p>`;
  return `<p class="pop-title">Kho quà cần chú ý</p>${list.slice(0, 6).map(({ p, s }) => `<a href="#/qua?sua=${encodeURIComponent(p.id)}">
    <span class="thumb"><img src="${prizeIconUrl(p.icon)}" alt=""></span><span><b>${esc(p.name)}</b><small>${s.out ? 'Đã hết quà' : `Còn ${fmt(s.left ?? 0)} trong ${fmt(p.quantity ?? 0)} giải`}</small></span></a>`).join('')}
    <a class="pop-foot" href="${ROUTES.prizes.hash}">Xem tất cả quà</a>`;
}
function toggleMenu(btn: HTMLElement, html: string) {
  const mine = btn.getAttribute('aria-expanded') === 'true';
  closeMenu();
  if (mine) return;
  const pop = document.createElement('div');
  pop.className = `menu-pop pop-${btn.dataset.act}`;
  pop.innerHTML = html;
  btn.setAttribute('aria-expanded', 'true');
  btn.after(pop);
  pop.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) closeMenu();
  });
  pop.querySelector<HTMLElement>('a, button')?.focus();
}
function closeMenu(refocus = false) {
  const btn = app.querySelector<HTMLElement>('.pop-host > [aria-expanded=true]');
  document.querySelector('.menu-pop')?.remove();
  btn?.setAttribute('aria-expanded', 'false');
  if (refocus) btn?.focus();
}

window.addEventListener('hashchange', () => {
  if (ctx.state && auth.token) void renderRoute();
});
window.addEventListener('beforeunload', (e) => {
  if (ctx.dirty) e.preventDefault();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.querySelector('.menu-pop')) closeMenu(true);
});

async function boot() {
  if (!auth.token) {
    showLogin();
    // show the shop's own names on the login page too
    fetch(`${import.meta.env.BASE_URL}api/config`)
      .then((r) => r.json())
      .then((c) => {
        if (!c?.settings?.gameTitle || auth.token) return;
        ({ gameTitle, shopName } = c.settings);
        app.querySelectorAll('.login [data-title]').forEach((b) => (b.textContent = gameTitle));
        app.querySelectorAll('.login [data-shop]').forEach((b) => (b.textContent = shopName || (b.closest('footer') ? gameTitle : '')));
      })
      .catch(() => {});
    return;
  }
  try {
    ctx.setState(await api<AdminState>('GET', '/admin/state'));
    renderShell();
  } catch (e) {
    if (auth.token) showLogin((e as Error).message);
  }
}

void boot();
