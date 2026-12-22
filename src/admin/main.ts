// Admin dashboard (admin.html): shell with a sidebar (a bottom bar on phones), hash routes, login, themes.
// Pages: Tổng quan (#/), Đổi quà (#/ma-qua), Quà & tỉ lệ (#/qua), Cài đặt (#/cai-dat).
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/cormorant-garamond/600.css';
import './admin.css';
import { api, auth, type AdminState } from './api';
import { confirmDialog, dayLabel, esc, icon, prizeIconUrl, stockOf, toast, type IconName } from './ui';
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
  if (!savedTheme()) document.documentElement.dataset.theme = e.matches ? 'dark' : 'light';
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
const brand = `<div class="brand"><img src="${prizeIconUrl('crystal')}" alt=""><div><b data-fill="title"></b><small data-fill="shop"></small></div></div>`;
const links = (size: number) => NAV.map((r) => `<a href="${ROUTES[r].hash}" data-route="${r}">${icon(ROUTES[r].icon, size)}<span>${ROUTES[r].title}</span>${r === 'prizes' ? '<span class="count" data-low hidden></span>' : ''}</a>`).join('');

function renderShell() {
  app.innerHTML = `
    <button class="skip" data-act="skip">Tới nội dung chính</button>
    <aside class="sidebar">
      ${brand}
      <nav class="side-nav" aria-label="Menu chính"><span class="nav-mark" aria-hidden="true" hidden></span>${links(20)}</nav>
      <div class="side-foot">
        <a href="./" target="_blank" rel="noopener">${icon('sparkles', 20)}<span>Mở game</span></a>
        <button class="account" data-act="user" aria-expanded="false"><span class="avatar" data-fill="initials"></span><span><b data-fill="account"></b><small>Tài khoản quản trị</small></span></button>
      </div>
    </aside>
    <header class="mobile-bar">${brand}<button class="account" data-act="user" aria-expanded="false" aria-label="Tài khoản"><span class="avatar" data-fill="initials"></span></button></header>
    <main class="content">
      <div class="page-head"><div><h1 id="page-title"></h1><p id="page-sub"></p></div><div class="head-actions" id="head-actions"></div></div>
      <div id="view" tabindex="-1"></div>
    </main>
    <nav class="tabbar" aria-label="Menu chính"><span class="nav-mark" aria-hidden="true" hidden></span>${links(22)}</nav>`;
  fillShell();
  void renderRoute();
}

/** The current-page marker (one per menu) slides from the page you left to the one you chose. */
function placeMarks(slide = true) {
  app.querySelectorAll<HTMLElement>('.nav-mark').forEach((m) => {
    const a = m.parentElement!.querySelector<HTMLElement>('a[aria-current]');
    if (!a?.offsetWidth) return; // this menu is not on screen at this width
    const glide = slide && !m.hidden;
    m.classList.toggle('live', glide);
    if (m.parentElement!.classList.contains('side-nav')) {
      m.style.height = `${a.offsetHeight}px`;
      m.style.transform = `translateY(${a.offsetTop}px)`;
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

/** Names and the low-stock count change without the page being drawn again. */
function fillShell() {
  const name = ctx.state.account.username;
  const text: Record<string, string> = { title: gameTitle, shop: shopName || 'Trang quản trị', account: name, initials: name.slice(0, 2).toUpperCase() };
  app.querySelectorAll<HTMLElement>('[data-fill]').forEach((el) => (el.textContent = text[el.dataset.fill!]));
  const low = ctx.state.prizes.filter((p) => stockOf(p).alert).length;
  app.querySelectorAll<HTMLElement>('[data-low]').forEach((el) => {
    el.hidden = low === 0;
    el.textContent = String(low);
    el.closest('a')!.setAttribute('aria-label', low ? `${ROUTES.prizes.title}, ${low} món hết hoặc sắp hết` : ROUTES.prizes.title);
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
  app.querySelectorAll<HTMLElement>('[data-route]').forEach((a) => {
    if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  placeMarks();
  const r = ROUTES[route];
  document.title = `${r.title} · Quản trị ${gameTitle}`;
  app.querySelector('#page-title')!.textContent = r.title;
  const sub = app.querySelector<HTMLElement>('#page-sub')!;
  sub.textContent = r.sub;
  const actions = app.querySelector<HTMLElement>('#head-actions')!;
  actions.innerHTML = '';
  actions.classList.toggle('compact', route === 'overview');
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
    actions.innerHTML = `<button class="btn" data-act="refresh" aria-label="Làm mới số liệu">${icon('refresh', 16)}<span>Làm mới</span></button>`;
    const page = renderOverview(view, ctx);
    cleanup = page.stop;
    const load = async () => {
      ctx.setState(await api<AdminState>('GET', '/admin/state'));
      await page.refresh();
      if (view.isConnected) sub.textContent = `${date}. Số liệu lúc ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}, tự cập nhật.`;
    };
    actions.querySelector('[data-act=refresh]')!.addEventListener('click', () => load().then(() => toast('Đã làm mới số liệu')).catch((e) => toast((e as Error).message, 'error')));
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
app.addEventListener('click', async (e) => {
  const el = e.target as HTMLElement;
  // leaving a form with edits asks first
  const link = el.closest<HTMLAnchorElement>('a[href^="#"]');
  if (link && ctx.dirty) {
    e.preventDefault();
    if (await confirmDialog({ title: 'Bỏ các thay đổi?', body: 'Bạn có thay đổi chưa lưu ở trang này.', ok: 'Bỏ thay đổi', cancel: 'Ở lại', danger: true })) {
      ctx.dirty = false;
      location.hash = link.getAttribute('href')!;
    }
    return;
  }
  const t = el.closest<HTMLElement>('[data-act]');
  const open = document.querySelector('.menu-pop');
  if (open && t?.dataset.act !== 'user' && !el.closest('.menu-pop')) closeMenu();
  switch (t?.dataset.act) {
    case 'skip':
      app.querySelector<HTMLElement>('#view')?.focus();
      break;
    case 'user':
      if (open) closeMenu();
      else openMenu(t);
      break;
    case 'theme':
      setTheme(!isDark());
      closeMenu(true);
      break;
    case 'logout':
      auth.set(null);
      showLogin();
      break;
  }
});

function openMenu(btn: HTMLElement) {
  const pop = document.createElement('div');
  pop.className = 'menu-pop';
  pop.innerHTML = `
    <button data-act="theme">${icon(isDark() ? 'sun' : 'moon', 18)}${isDark() ? 'Giao diện sáng' : 'Giao diện tối'}</button>
    <a href="${ROUTES.settings.hash}">${icon('key', 18)}Đổi mật khẩu</a>
    <a href="./" target="_blank" rel="noopener">${icon('sparkles', 18)}Mở game</a>
    <button data-act="logout">${icon('logout', 18)}Đăng xuất</button>`;
  btn.setAttribute('aria-expanded', 'true');
  btn.after(pop);
  pop.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) closeMenu();
  });
  pop.querySelector('button')!.focus();
}
function closeMenu(refocus = false) {
  const btn = app.querySelector<HTMLElement>('[data-act=user][aria-expanded=true]');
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
