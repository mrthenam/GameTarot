// Cài đặt: shop, play and code settings in one form with a save bar; the admin account in another.
import { api, auth, type AdminState } from '../api';
import { esc, icon, toast } from '../ui';
import type { Ctx } from '../main';

const section = (title: string, text: string, fields: string) => `
  <div class="setting"><div><h2>${title}</h2><p>${text}</p></div><div class="form-grid" style="align-content:start">${fields}</div></div>`;

export function renderSettings(view: HTMLElement, ctx: Ctx) {
  const s = ctx.state.settings;
  view.innerHTML = `
    <form id="settings" class="card">
      ${section('Cửa hàng', 'Các tên này hiện trong game, trên trang đăng nhập và trang quản trị.', `
        <div class="field"><label for="s-shop">Tên cửa hàng</label><input class="input" id="s-shop" name="shopName" value="${esc(s.shopName)}" autocomplete="organization"></div>
        <div class="field"><label for="s-title">Tên game <span class="req">*</span></label><input class="input" id="s-title" name="gameTitle" value="${esc(s.gameTitle)}" required></div>
        <div class="field span-2"><label for="s-sub">Câu giới thiệu</label><input class="input" id="s-sub" name="subtitle" value="${esc(s.subtitle)}"></div>`)}
      ${section('Lượt chơi', 'Mỗi khách được bốc bao nhiêu lần, và khi nào chắc chắn có quà tốt.', `
        <div class="field"><label for="s-turns">Lượt bốc mỗi ngày</label>
          <div class="input-group"><input class="input num" id="s-turns" name="turnsPerDay" type="number" inputmode="numeric" min="1" max="99" value="${s.turnsPerDay}"><span class="suffix">lượt</span></div>
          <span class="hint">Hồi lại lúc 0 giờ mỗi ngày.</span></div>
        <div class="field"><label for="s-pity">Chắc chắn trúng quà Hiếm sau</label>
          <div class="input-group"><input class="input num" id="s-pity" name="pityEvery" type="number" inputmode="numeric" min="0" max="50" value="${s.pityEvery}"><span class="suffix">lượt</span></div>
          <span class="hint">Tính các lượt liên tiếp chỉ trúng quà Thường. Nhập 0 để tắt.</span></div>`)}
      ${section('Mã quà', 'Mã khách nhận được khi trúng quà và đưa cho nhân viên tại quầy.', `
        <div class="field"><label for="s-days">Hạn dùng</label>
          <div class="input-group"><input class="input num" id="s-days" name="voucherDays" type="number" inputmode="numeric" min="0" max="365" value="${s.voucherDays}"><span class="suffix">ngày</span></div>
          <span class="hint">Nhập 0 nếu mã không hết hạn.</span></div>
        <div class="field"><label for="s-prefix">Chữ đầu mã</label><input class="input mono" id="s-prefix" name="codePrefix" value="${esc(s.codePrefix)}" maxlength="10" style="text-transform:uppercase" autocomplete="off" spellcheck="false">
          <span class="hint">Mã sẽ là <span class="mono" id="s-sample"></span></span></div>
        <div class="field span-2"><label for="s-note">Lời dặn khi đổi quà</label><textarea class="textarea" id="s-note" name="redeemNote">${esc(s.redeemNote)}</textarea>
          <span class="hint">Hiện dưới mã quà trên điện thoại của khách.</span></div>`)}
      <div class="save-bar"><span class="muted" id="s-state" role="status"></span><button class="btn primary" type="submit" disabled>Lưu cài đặt</button></div>
    </form>
    <form id="account" class="card" style="margin-top:20px" novalidate>
      ${section('Tài khoản đăng nhập', 'Lưu xong, các máy khác đang mở trang này sẽ phải đăng nhập lại. Mỗi lần đăng nhập giữ được 12 giờ, hoặc 30 ngày nếu chọn ghi nhớ.', `
        <div class="field"><label for="a-user">Tài khoản</label><input class="input" id="a-user" name="username" value="${esc(ctx.state.account.username)}" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="40" required></div>
        <div class="field"><label for="a-cur">Mật khẩu hiện tại <span class="req">*</span></label><input class="input" id="a-cur" type="password" name="current" autocomplete="current-password" required></div>
        <div class="field"><label for="a-new">Mật khẩu mới</label><input class="input" id="a-new" type="password" name="next" autocomplete="new-password" minlength="8"><span class="hint">Ít nhất 8 ký tự. Để trống nếu chỉ đổi tên tài khoản.</span></div>
        <div class="field"><label for="a-again">Nhập lại mật khẩu mới</label><input class="input" id="a-again" type="password" name="again" autocomplete="new-password"></div>
        <div class="span-2" id="a-error" role="alert"></div>
        <div class="span-2"><button class="btn" type="submit">${icon('key', 17)}Lưu tài khoản</button></div>`)}
    </form>`;

  const form = view.querySelector<HTMLFormElement>('#settings')!;
  const saveBtn = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const values = () => JSON.stringify([...new FormData(form).entries()]);
  let saved = values();
  const sync = () => {
    ctx.dirty = values() !== saved;
    saveBtn.disabled = !ctx.dirty;
    saveBtn.parentElement!.classList.toggle('on', ctx.dirty);
    form.querySelector('#s-state')!.textContent = ctx.dirty ? 'Có thay đổi chưa lưu' : '';
    form.querySelector('#s-sample')!.textContent = `${form.querySelector<HTMLInputElement>('#s-prefix')!.value.trim().toUpperCase() || 'TAROT'}-7KQ2XM`;
  };
  form.addEventListener('input', sync);
  sync();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    saveBtn.disabled = true;
    try {
      ctx.setState(await api<AdminState>('PUT', '/admin/settings', {
        settings: { ...v, codePrefix: v.codePrefix.trim().toUpperCase(), turnsPerDay: Number(v.turnsPerDay), pityEvery: Number(v.pityEvery), voucherDays: Number(v.voucherDays) },
      }));
      saved = values();
      toast('Đã lưu cài đặt');
    } catch (ex) {
      toast((ex as Error).message, 'error');
    }
    sync();
  });

  const account = view.querySelector<HTMLFormElement>('#account')!;
  account.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(account);
    const val = (k: string) => String(fd.get(k) ?? '').trim();
    const box = account.querySelector('#a-error')!;
    const fail = (msg: string, field: string) => {
      box.innerHTML = `<div class="form-note bad">${icon('alert', 17)}<span>${esc(msg)}</span></div>`;
      account.querySelector<HTMLInputElement>(field)!.focus();
    };
    box.innerHTML = '';
    if (val('username').length < 3) return fail('Tài khoản cần ít nhất 3 ký tự.', '#a-user');
    if (!val('current')) return fail('Hãy nhập mật khẩu hiện tại.', '#a-cur');
    if (val('next') && val('next').length < 8) return fail('Mật khẩu mới cần ít nhất 8 ký tự.', '#a-new');
    if (val('next') !== val('again')) return fail('Hai lần nhập mật khẩu mới không khớp.', '#a-again');
    try {
      const r = await api<{ token: string; account: AdminState['account'] }>('POST', '/admin/account', {
        username: val('username'), current: val('current'), next: val('next'), remember: auth.remembered,
      });
      auth.set(r.token, auth.remembered);
      ctx.setState({ ...ctx.state, account: r.account });
      toast(val('next') ? 'Đã đổi mật khẩu' : 'Đã lưu tài khoản');
      account.querySelectorAll<HTMLInputElement>('[type=password]').forEach((i) => (i.value = ''));
    } catch (ex) {
      fail((ex as Error).message, '#a-cur');
    }
  });
}
