// Đổi quà: the gift counter, then every code with a status filter, paging and a confirm button per row.
import { api, type Draw } from '../api';
import { codeStatus, confirmDialog, esc, fmt, icon, prizeIconUrl, skeleton, toast, when } from '../ui';
import { redeemBox } from '../redeem';
import type { Ctx } from '../main';

const PAGE = 20;
type Counts = { all: number; active: number; redeemed: number; expired: number };
const FILTERS: [keyof Counts, string][] = [['all', 'Tất cả'], ['active', 'Chưa đổi'], ['redeemed', 'Đã đổi'], ['expired', 'Hết hạn']];

export function renderCodes(view: HTMLElement, ctx: Ctx, params: URLSearchParams) {
  let status: keyof Counts = 'all';
  let page = 0;
  let total = 0;
  let rows: Draw[] = [];
  let counts: Counts | null = null;

  view.innerHTML = `
    <section class="card">
      <div class="card-body counter">
        <div id="counter"></div>
        <ol class="steps">
          <li><span>Khách mở <b>Túi quà</b> trong game và đưa mã cho bạn xem.</span></li>
          <li><span>Nhập mã rồi bấm <b>Kiểm tra</b> để biết món quà và mã còn dùng được không.</span></li>
          <li><span>Giao quà cho khách, rồi bấm <b>Xác nhận đã giao quà</b>.</span></li>
        </ol>
      </div>
    </section>
    <section class="card" style="margin-top:20px">
      <div class="card-head"><h2>Tất cả mã quà</h2><div class="seg" role="group" aria-label="Lọc theo trạng thái"></div></div>
      <div class="card-body flush" id="codes" aria-live="polite">${skeleton(6, 48)}</div>
      <div class="card-foot" id="codes-foot" hidden></div>
    </section>`;
  const $ = <T extends HTMLElement>(q: string) => view.querySelector<T>(q)!;
  const iconOf = (id: string) => prizeIconUrl(ctx.state.prizes.find((p) => p.id === id)?.icon ?? 'giftbox');

  const drawFilters = () => {
    $('.seg').innerHTML = FILTERS.map(([k, label]) => `<button data-status="${k}" aria-pressed="${k === status}">${label}${counts ? ` <em>${fmt(counts[k])}</em>` : ''}</button>`).join('');
  };
  const pager = () => {
    const pages = Math.max(1, Math.ceil(total / PAGE));
    if (pages === 1) return '';
    const nums: (number | '…')[] = [];
    for (let i = 0; i < pages; i++) {
      if (i === 0 || i === pages - 1 || Math.abs(i - page) <= 1) nums.push(i);
      else if (nums[nums.length - 1] !== '…') nums.push('…');
    }
    return `<nav class="pager" aria-label="Phân trang">
      <button data-page="${page - 1}" ${page === 0 ? 'disabled' : ''} aria-label="Trang trước">${icon('left', 18)}</button>
      ${nums.map((n) => (n === '…' ? '<span>…</span>' : `<button data-page="${n}" ${n === page ? 'aria-current="page"' : ''} aria-label="Trang ${n + 1}">${fmt(n + 1)}</button>`)).join('')}
      <button data-page="${page + 1}" ${page >= pages - 1 ? 'disabled' : ''} aria-label="Trang sau">${icon('right', 18)}</button></nav>`;
  };
  const draw = () => {
    drawFilters();
    $('#codes').innerHTML = rows.length ? `<div class="table-wrap"><table class="table stack-sm">
        <thead><tr><th>Món quà</th><th>Mã quà</th><th>Khách trúng lúc</th><th>Hạn dùng</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>${rows.map((d) => {
          const st = codeStatus(d);
          return `<tr>
            <td class="main"><span class="prize"><span class="thumb"><img src="${iconOf(d.prizeId)}" alt=""></span><b>${esc(d.prizeName)}</b></span></td>
            <td data-label="Mã quà"><span class="mono">${esc(d.code)}</span></td>
            <td data-label="Khách trúng lúc" class="num">${when(d.at)}</td>
            <td data-label="Hạn dùng" class="num">${d.expires ? when(d.expires) : 'Không hết hạn'}</td>
            <td data-label="Trạng thái"><span>${st.html}${d.redeemedAt ? `<div class="hint num">${when(d.redeemedAt)}</div>` : ''}</span></td>
            <td class="right acts">${st.key === 'active' ? `<button class="btn sm" data-redeem="${esc(d.code)}" aria-label="Giao quà cho mã ${esc(d.code)}">Giao quà</button>` : ''}</td></tr>`;
        }).join('')}</tbody></table></div>`
      : `<div class="empty">${icon('inbox', 28)}<b>${status === 'all' ? 'Chưa phát mã nào' : 'Không có mã nào ở mục này'}</b><span>${status === 'all' ? 'Mã hiện ở đây khi khách trúng món quà có mã.' : 'Chọn “Tất cả” để xem các mã khác.'}</span></div>`;
    const foot = $('#codes-foot');
    foot.hidden = total === 0;
    foot.innerHTML = `<span>Đang xem <span class="num">${fmt(page * PAGE + 1)}–${fmt(Math.min(total, (page + 1) * PAGE))}</span> trong ${fmt(total)} mã</span>${pager()}`;
  };
  const load = async () => {
    try {
      const r = await api<{ draws: Draw[]; total: number; counts: Counts }>('GET', `/admin/draws?status=${status}&limit=${PAGE}&offset=${page * PAGE}`);
      ({ draws: rows, total, counts } = r);
      draw();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  view.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    const st = t.closest<HTMLElement>('[data-status]');
    if (st) {
      status = st.dataset.status as keyof Counts;
      page = 0;
      return void load();
    }
    const pg = t.closest<HTMLButtonElement>('[data-page]');
    if (pg && !pg.disabled) {
      page = Number(pg.dataset.page);
      await load();
      return $('#codes').scrollIntoView({ block: 'nearest' });
    }
    const code = t.closest<HTMLElement>('[data-redeem]')?.dataset.redeem;
    const d = rows.find((x) => x.code === code);
    if (!code || !d) return;
    const ok = await confirmDialog({
      title: 'Đã giao quà cho khách?',
      body: `<div class="prize"><span class="thumb"><img src="${iconOf(d.prizeId)}" alt=""></span><span><b>${esc(d.prizeName)}</b><small class="mono">${esc(code)}</small></span></div>Sau khi xác nhận, mã này không dùng lại được.`,
      ok: 'Đã giao quà',
    });
    if (!ok) return;
    try {
      await api('POST', '/admin/redeem', { code });
      toast(`Đã đổi quà cho mã ${code}`);
    } catch (ex) {
      toast((ex as Error).message, 'error');
    }
    await load();
  });

  drawFilters();
  redeemBox($('#counter'), ctx, { initial: params.get('q') ?? undefined, focus: matchMedia('(pointer: fine)').matches, onDone: () => void load() });
  void load();
}
