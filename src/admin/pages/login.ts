// Đăng nhập: a still from the game on one side, the account form on the other.
import art from '../../assets/img/admin_login.webp';
import { api, auth } from '../api';
import { esc, icon } from '../ui';

const NAME_KEY = 'tarot-admin-user';
const lastName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
};
const keepName = (name: string | null) => {
  try {
    if (name) localStorage.setItem(NAME_KEY, name);
    else localStorage.removeItem(NAME_KEY);
  } catch {
    /* a convenience only */
  }
};

export interface Shop { gameTitle: string; shopName: string }

export function renderLogin(app: HTMLElement, shop: Shop, notice: string, done: () => Promise<void>) {
  const name = lastName();
  document.title = `Đăng nhập · Quản trị ${shop.gameTitle}`;
  app.innerHTML = `
    <div class="login">
      <div class="login-stage">
      <figure class="login-card">
        <div class="plate"><img src="${art}" alt="" width="1200" height="1296">
          <figcaption class="login-title"><b data-title>${esc(shop.gameTitle)}</b><small data-shop>${esc(shop.shopName)}</small></figcaption></div>
      </figure>
      <main class="login-main">
        <form class="login-form" id="login" novalidate>
          <h1>Đăng nhập trang quản trị</h1>
          <p class="sub">Quản lý quà, tỉ lệ trúng và mã quà của cửa hàng.</p>
          <div class="form-note" id="login-note" role="alert" hidden></div>
          <div class="field"><label for="user">Tài khoản</label>
            <div class="input-group lead">${icon('user', 17)}<input class="input" id="user" name="username" value="${esc(name)}" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="40" aria-describedby="login-note"></div></div>
          <div class="field"><label for="pw">Mật khẩu</label>
            <div class="input-group lead">${icon('lock', 17)}<input class="input" id="pw" name="password" type="password" autocomplete="current-password" maxlength="200" aria-describedby="login-note caps">
              <button type="button" class="suffix" id="peek" aria-label="Hiện mật khẩu" aria-pressed="false">${icon('eye', 17)}</button></div>
            <span class="hint" id="caps" hidden>Caps Lock đang bật.</span></div>
          <div class="login-row">
            <label class="check"><input type="checkbox" name="remember" ${name ? 'checked' : ''}><span>Ghi nhớ trên máy này</span></label>
            <button type="button" class="link" id="forgot" aria-expanded="false" aria-controls="forgot-help">Quên mật khẩu?</button>
          </div>
          <p class="login-help" id="forgot-help" hidden>Vui lòng nhờ người quản trị hệ thống đặt lại mật khẩu trên máy chủ.</p>
          <button class="btn primary" type="submit">Đăng nhập</button>
        </form>
      </main>
      </div>
      <footer>© ${new Date().getFullYear()} <span data-shop>${esc(shop.shopName || shop.gameTitle)}</span></footer>
    </div>`;

  const $ = <T extends HTMLElement>(q: string) => app.querySelector<T>(q)!;
  const user = $<HTMLInputElement>('#user');
  const pw = $<HTMLInputElement>('#pw');
  const note = $('#login-note');
  const say = (msg: string, bad: boolean) => {
    note.hidden = !msg;
    note.className = `form-note ${bad ? 'bad' : ''}`;
    note.innerHTML = msg ? `${icon(bad ? 'alert' : 'clock', 17)}<span>${esc(msg)}</span>` : '';
    // a second wrong try shows the note arriving again, so it is clear the answer is new
    note.getAnimations().forEach((a) => (a.cancel(), a.play()));
  };
  const mark = (...bad: HTMLInputElement[]) => [user, pw].forEach((i) => i.setAttribute('aria-invalid', String(bad.includes(i))));
  if (notice) say(notice, false);
  (name ? pw : user).focus();

  $('#peek').addEventListener('click', (e) => {
    const show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    const b = e.currentTarget as HTMLButtonElement;
    b.innerHTML = icon(show ? 'eyeOff' : 'eye', 17);
    b.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    b.setAttribute('aria-pressed', String(show));
    pw.focus();
  });
  for (const ev of ['keydown', 'keyup'] as const) pw.addEventListener(ev, (e) => ($('#caps').hidden = !e.getModifierState?.('CapsLock')));
  pw.addEventListener('blur', () => ($('#caps').hidden = true));
  for (const i of [user, pw]) i.addEventListener('input', () => i.setAttribute('aria-invalid', 'false'));
  $('#forgot').addEventListener('click', (e) => {
    const help = $('#forgot-help');
    help.hidden = !help.hidden;
    (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(!help.hidden));
  });

  const form = $<HTMLFormElement>('#login');
  const btn = $<HTMLButtonElement>('#login button[type=submit]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    const username = user.value.trim();
    const password = pw.value.trim();
    if (!username || !password) {
      say(!username && !password ? 'Nhập tài khoản và mật khẩu.' : !username ? 'Nhập tài khoản.' : 'Nhập mật khẩu.', true);
      mark(...(username ? [] : [user]), ...(password ? [] : [pw]));
      return (username ? pw : user).focus();
    }
    const remember = new FormData(form).has('remember');
    btn.disabled = true;
    btn.textContent = 'Đang đăng nhập…';
    try {
      const r = await api<{ token: string }>('POST', '/admin/login', { username, password, remember });
      auth.set(r.token, remember);
      keepName(remember ? username : null);
      await done();
    } catch (ex) {
      const msg = (ex as Error).message;
      say(msg, true);
      if (/không đúng/.test(msg)) mark(user, pw);
      btn.disabled = false;
      btn.textContent = 'Đăng nhập';
      pw.focus();
      pw.select();
    }
  });
}
