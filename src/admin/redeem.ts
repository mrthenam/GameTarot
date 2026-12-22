// The gift counter: type the customer's code, see the gift, confirm it was handed over.
import { api, type Draw } from './api';
import { codeStatus, esc, icon, prizeIconUrl, when } from './ui';
import type { Ctx } from './main';

export const STEPS = `<ol class="steps">
  <li><span>Khách mở <b>Túi quà</b> trong game và đưa mã cho bạn xem.</span></li>
  <li><span>Nhập mã rồi bấm <b>Kiểm tra</b> để biết món quà và mã còn dùng được không.</span></li>
  <li><span>Giao quà cho khách, rồi bấm <b>Xác nhận đã giao quà</b>.</span></li></ol>`;

/** "tarot 7kq2xm", "TAROT7KQ2XM" and "7KQ2XM" all mean TAROT-7KQ2XM. */
function tidy(raw: string) {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length > 6 ? `${s.slice(0, -6)}-${s.slice(-6)}` : s;
}

export function redeemBox(host: HTMLElement, ctx: Ctx, opts: { initial?: string; focus?: boolean; onDone?: () => void } = {}) {
  const prefix = ctx.state.settings.codePrefix;
  host.innerHTML = `
    <form class="redeem" novalidate>
      <div class="field"><label for="rd-code">Mã trên điện thoại của khách</label>
        <div class="redeem-row"><input class="input" id="rd-code" name="code" placeholder="${esc(prefix)}-7KQ2XM" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="search" maxlength="24" aria-describedby="rd-hint">
          <button class="btn primary" type="submit">Kiểm tra</button></div></div>
      <p class="hint" id="rd-hint">Chỉ cần nhập 6 ký tự cuối.</p>
    </form>
    <div class="redeem-out" aria-live="polite"></div>`;
  const input = host.querySelector<HTMLInputElement>('#rd-code')!;
  const out = host.querySelector<HTMLElement>('.redeem-out')!;

  const say = (kind: 'no' | 'done' | 'done given', title: string, body: string) => {
    out.innerHTML = `<div class="ticket ${kind}"><div class="ticket-head">${icon(kind === 'no' ? 'fail' : 'ok', 19)}<span>${title}</span></div>${body}</div>`;
  };
  const giftOf = (d: Draw) => `<div class="prize">
    <span class="thumb"><img src="${prizeIconUrl(ctx.state.prizes.find((p) => p.id === d.prizeId)?.icon ?? 'giftbox')}" alt=""></span>
    <span><b>${esc(d.prizeName)}</b><span class="mono code">${esc(d.code)}</span></span></div>`;
  const facts = (d: Draw) => `<dl><dt>Khách trúng lúc</dt><dd class="num">${when(d.at, true)}</dd>
    <dt>Hạn dùng</dt><dd class="num">${d.expires ? when(d.expires, true) : 'Không hết hạn'}</dd></dl>`;

  const show = (d: Draw) => {
    const st = codeStatus(d);
    input.value = d.code!;
    // the next code typed or scanned replaces this one instead of being added to its end
    if (document.activeElement === input) input.select();
    if (st.key === 'redeemed') return say('no', 'Mã này đã đổi rồi, không giao quà nữa', `<div class="ticket-body">${giftOf(d)}<dl><dt>Đã đổi lúc</dt><dd class="num">${when(d.redeemedAt!, true)}</dd></dl></div>`);
    if (st.key === 'expired') return say('no', 'Mã đã hết hạn', `<div class="ticket-body">${giftOf(d)}${facts(d)}</div>`);
    out.innerHTML = `<div class="ticket ok">
      <div class="ticket-head">${icon('ok', 19)}<span>${d.test ? 'Mã thử, không phải của khách' : 'Mã hợp lệ'}</span></div>
      <div class="ticket-body keep-motion">${giftOf(d)}${facts(d)}
        <button class="btn primary wide" type="button" data-give>${icon('check', 18)}Xác nhận đã giao quà</button>
        <p class="hint">Bấm sau khi đã đưa quà. Mã sẽ không dùng lại được.</p></div></div>`;
    out.querySelector<HTMLButtonElement>('[data-give]')!.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      try {
        await api('POST', '/admin/redeem', { code: d.code });
        say('done given', 'Đã đổi quà xong', `<div class="ticket-body">${giftOf(d)}<button class="btn wide" type="button" data-again>Đổi mã khác</button></div>`);
        const again = out.querySelector<HTMLButtonElement>('[data-again]')!;
        again.addEventListener('click', () => {
          out.innerHTML = '';
          input.focus();
        });
        again.focus();
        input.value = '';
        opts.onDone?.();
      } catch (ex) {
        say('no', esc((ex as Error).message), '');
      }
    });
  };

  // codes can come faster than the answers (a scanner, a second try): only the last one is shown
  let asked = 0;
  const look = async () => {
    const typed = input.value;
    const code = tidy(typed);
    if (!code) return input.focus();
    const mine = ++asked;
    try {
      const { draws } = await api<{ draws: Draw[] }>('GET', `/admin/draws?limit=6&q=${encodeURIComponent(code)}`);
      if (mine !== asked || input.value !== typed) return; // already typing the next one
      const hit = draws.find((d) => d.code === code) ?? (code.length === 6 && draws.length === 1 ? draws[0] : undefined);
      if (hit) show(hit);
      else if (draws.length) {
        say('done', 'Có vài mã gần giống, chọn đúng mã của khách', `<div class="ticket-list">${draws.map((d, i) => `<button type="button" data-i="${i}"><span class="mono">${esc(d.code)}</span>${codeStatus(d).html}</button>`).join('')}</div>`);
        out.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) => b.addEventListener('click', () => {
          show(draws[Number(b.dataset.i)]);
        }));
      } else {
        say('no', `Không có mã ${esc(code)}`, `<div class="ticket-body"><p>${/[01OI]/.test(code.slice(-6)) ? 'Mã quà không bao giờ có số 0, số 1, chữ O và chữ I. Xem lại màn hình của khách.' : 'Xem lại từng ký tự trên màn hình của khách.'}</p></div>`);
        input.select();
      }
    } catch (ex) {
      if (mine === asked) say('no', esc((ex as Error).message), '');
    }
  };
  host.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    void look();
  });
  input.addEventListener('input', () => {
    if (!input.value) out.innerHTML = '';
  });
  if (opts.initial) {
    input.value = opts.initial;
    void look();
  } else if (opts.focus) input.focus({ preventScroll: true });
}
