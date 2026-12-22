// Đổi quà: the gift counter, then every code with a status filter, paging and a confirm button per row.
import { api, type CodeCounts as Counts, type Draw } from '../api';
import { codeStatus, confirmDialog, esc, fmt, icon, pager, prizeIconUrl, skeleton, toast, when } from '../ui';
import { redeemBox, STEPS } from '../redeem';
import type { Ctx } from '../main';

const PAGE = 20;
const FILTERS: [keyof Counts, string][] = [['all', 'Tất cả'], ['active', 'Chưa đổi'], ['redeemed', 'Đã đổi'], ['expired', 'Hết hạn']];

export function renderCodes(view: HTMLElement, ctx: Ctx, params: URLSearchParams) {
  let status: keyof Counts = 'all';
  let page = 0;
  let total = 0;
  let rows: Draw[] = [];
  let counts: Counts | null = null;

  view.innerHTML = `
    <div class="page">
    <section class="card">
      <div class="card-head"><h2>Đổi quà cho khách</h2></div>
      <div class="card-body counter wide"><div id="counter"></div>${STEPS}</div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Tất cả mã quà</h2><div class="chips" role="group" aria-label="Lọc theo trạng thái"></div></div>
      <div id="codes" aria-live="polite">${skeleton(6, 48)}</div>
      <div class="card-foot" id="codes-foot" hidden></div>
    </section>
    </div>`;
  const $ = <T extends HTMLElement>(q: string) => view.querySelector<T>(q)!;
  const iconOf = (id: string) => prizeIconUrl(ctx.state.prizes.find((p) => p.id === id)?.icon ?? 'giftbox');

  const drawFilters = () => {
    $('.chips').innerHTML = FILTERS.map(([k, label]) => `<button data-status="${k}" aria-pressed="${k === status}">${label}${counts ? ` <em>${fmt(counts[k])}</em>` : ''}</button>`).join('');
  };
  const draw = () => {
    drawFilters();
    $('#codes').innerHTML = rows.length ? `<div class="table-wrap"><table class="table stack-sm">
        <thead><tr><th>Món quà</th><th>Mã quà</th><th>Khách trúng lúc</th><th>Hạn dùng</th><th>Trạng thái</th><th><span class="visually-hidden">Giao quà</span></th></tr></thead>
        <tbody>${rows.map((d) => {
          const st = codeStatus(d);
          return `<tr>
            <td class="main"><span class="prize"><span class="thumb"><img src="${iconOf(d.prizeId)}" alt=""></span><b>${esc(d.prizeName)}</b></span></td>
            <td data-label="Mã quà"><span class="mono">${esc(d.code)}</span></td>
            <td data-label="Khách trúng lúc" class="num">${when(d.at)}</td>
            <td data-label="Hạn dùng" class="num">${d.expires ? when(d.expires) : 'Không hết hạn'}</td>
            <td data-label="Trạng thái"><span>${st.html}${d.redeemedAt ? `<div class="hint num">${when(d.redeemedAt)}</div>` : ''}</span></td>
            <td class="right acts">${st.key === 'active' ? `<button class="btn" data-redeem="${esc(d.code)}" aria-label="Giao quà cho mã ${esc(d.code)}">Giao quà</button>` : ''}</td></tr>`;
        }).join('')}</tbody></table></div>`
      : `<div class="empty">${icon('inbox', 28)}<b>${status === 'all' ? 'Chưa phát mã nào' : 'Không có mã nào ở mục này'}</b><span>${status === 'all' ? 'Mã hiện ở đây khi khách trúng món quà có mã.' : 'Chọn “Tất cả” để xem các mã khác.'}</span></div>`;
    const foot = $('#codes-foot');
    foot.hidden = total === 0;
    foot.innerHTML = `<span>Đang xem <span class="num">${fmt(page * PAGE + 1)}</span> đến <span class="num">${fmt(Math.min(total, (page + 1) * PAGE))}</span> trong ${fmt(total)} mã</span>${pager(page, Math.ceil(total / PAGE))}`;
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
      body: `<div class="prize"><span class="thumb"><img src="${iconOf(d.prizeId)}" alt=""></span><span><b>${esc(d.prizeName)}</b><span class="mono code">${esc(code)}</span></span></div>Sau khi xác nhận, mã này không dùng lại được.`,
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
