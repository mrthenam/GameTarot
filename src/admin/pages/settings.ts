// Cài đặt: shop & play settings, the admin account.
import { api, auth, type AdminState } from '../api';
import { esc, icon, toast } from '../ui';
import type { Ctx } from '../main';

export function renderSettings(view: HTMLElement, ctx: Ctx) {
  const s = ctx.state.settings;
  view.innerHTML = `
    <div class="grid g-2-1">
      <section class="card">
        <div class="card-head"><h2>Cửa hàng &amp; lượt chơi</h2></div>
        <form id="settings" class="card-body">
          <div class="form-grid">
            <div class="field"><label for="s-shop">Tên cửa hàng</label><input class="input" id="s-shop" name="shopName" value="${esc(s.shopName)}"></div>
            <div class="field"><label for="s-title">Tên game <span class="req">*</span></label><input class="input" id="s-title" name="gameTitle" value="${esc(s.gameTitle)}" required></div>
            <div class="field span-2"><label for="s-sub">Câu giới thiệu</label><input class="input" id="s-sub" name="subtitle" value="${esc(s.subtitle)}"></div>
            <div class="field"><label for="s-turns">Lượt bốc mỗi ngày</label><input class="input num" id="s-turns" name="turnsPerDay" type="number" min="1" max="99" value="${s.turnsPerDay}">
              <span class="hint">Hồi lại lúc 0 giờ mỗi ngày.</span></div>
            <div class="field"><label for="s-pity">Bảo đảm quà Hiếm sau</label>
              <div class="input-group"><input class="input num" id="s-pity" name="pityEvery" type="number" min="0" max="50" value="${s.pityEvery}"><span class="suffix" style="min-width:56px">lượt</span></div>
              <span class="hint">Số lượt liên tiếp chỉ trúng quà Thường. 0 là tắt.</span></div>
            <div class="field"><label for="s-days">Hạn dùng mã quà</label>
              <div class="input-group"><input class="input num" id="s-days" name="voucherDays" type="number" min="0" max="365" value="${s.voucherDays}"><span class="suffix" style="min-width:56px">ngày</span></div>
              <span class="hint">0 là không hết hạn.</span></div>
            <div class="field"><label for="s-prefix">Tiền tố mã</label><input class="input mono" id="s-prefix" name="codePrefix" value="${esc(s.codePrefix)}" maxlength="10" style="text-transform:uppercase">
              <span class="hint">Mã có dạng ${esc(s.codePrefix)}-7KQ2XM.</span></div>
            <div class="field span-2"><label for="s-note">Lời dặn khi đổi quà</label><textarea class="textarea" id="s-note" name="redeemNote">${esc(s.redeemNote)}</textarea></div>
          </div>
          <div style="display:flex;justify-content:flex-end;margin-top:20px"><button class="btn primary" type="submit">${icon('check', 16)}Lưu cài đặt</button></div>
        </form>
      </section>

      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>Tài khoản đăng nhập</h2></div>
          <form id="account" class="card-body" style="display:grid;gap:14px">
            <div class="field"><label for="a-user">Tài khoản</label><input class="input" id="a-user" name="username" value="${esc(ctx.state.account.username)}" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="40" required></div>
            <div class="field"><label for="a-new">Mật khẩu mới</label><input class="input" id="a-new" type="password" name="next" autocomplete="new-password" minlength="8"><span class="hint">Ít nhất 8 ký tự. Để trống nếu chỉ đổi tên tài khoản.</span></div>
            <div class="field"><label for="a-again">Nhập lại mật khẩu mới</label><input class="input" id="a-again" type="password" name="again" autocomplete="new-password"></div>
            <div class="field"><label for="a-cur">Mật khẩu hiện tại <span class="req">*</span></label><input class="input" id="a-cur" type="password" name="current" autocomplete="current-password" required></div>
            <button class="btn" type="submit">${icon('key', 16)}Lưu tài khoản</button>
          </form>
        </section>
        <section class="card">
          <div class="card-head"><h2>Phiên đăng nhập</h2></div>
          <div class="card-body" style="display:grid;gap:10px">
            <div class="info-line">${icon('clock', 16)}<span>Phiên tự hết hạn sau 12 giờ, hoặc 30 ngày nếu chọn ghi nhớ trên máy.</span></div>
            <div class="info-line">${icon('shield', 16)}<span>Đăng nhập sai nhiều lần liên tiếp sẽ bị chặn vài phút.</span></div>
            <div class="info-line">${icon('logout', 16)}<span>Đổi tài khoản hoặc mật khẩu sẽ đăng xuất các máy khác.</span></div>
          </div>
        </section>
      </div>
    </div>`;

  view.querySelector('#settings')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const v = Object.fromEntries(new FormData(f).entries()) as Record<string, string>;
    try {
      ctx.setState(await api<AdminState>('PUT', '/admin/settings', {
        settings: { ...v, codePrefix: v.codePrefix.trim().toUpperCase(), turnsPerDay: Number(v.turnsPerDay), pityEvery: Number(v.pityEvery), voucherDays: Number(v.voucherDays) },
      }));
      toast('Đã lưu cài đặt');
      ctx.refreshShell();
      renderSettings(view, ctx);
    } catch (ex) {
      toast((ex as Error).message, 'error');
    }
  });
  view.querySelector('#account')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    const val = (k: string) => String(fd.get(k) ?? '').trim();
    if (val('next') !== val('again')) return toast('Hai lần nhập mật khẩu mới không khớp.', 'error');
    try {
      const r = await api<{ token: string; account: AdminState['account'] }>('POST', '/admin/account', {
        username: val('username'), current: val('current'), next: val('next'), remember: auth.remembered,
      });
      auth.set(r.token, auth.remembered);
      ctx.setState({ ...ctx.state, account: r.account });
      toast(val('next') ? 'Đã đổi mật khẩu' : 'Đã lưu tài khoản');
      ctx.refreshShell();
    } catch (ex) {
      toast((ex as Error).message, 'error');
    }
  });
}
