// Tổng quan: what needs attention, how today is going, a gift counter, and what is left in stock.
import { api, type Draw, type Stats } from '../api';
import { columnChart, columnTable, type Column } from '../charts';
import { clock, codeStatus, dayLabel, esc, fmt, icon, prizeIconUrl, RARITY, skeleton, stockOf } from '../ui';
import { redeemBox } from '../redeem';
import type { Ctx } from '../main';

const RANGES = [7, 14, 30];
/** Prizes listed before "Xem cả … món". */
const SHORT = 6;

/** Today so far against yesterday up to the same time of day. */
function trend(today: number, before: number) {
  if (before === 0) return today === 0 ? 'Chưa có lượt nào' : 'Hôm qua giờ này chưa có lượt nào';
  const d = Math.round(((today - before) / before) * 100);
  if (d === 0) return 'Bằng cùng giờ hôm qua';
  return `<span class="trend ${d > 0 ? 'up' : 'down'}">${icon(d > 0 ? 'up' : 'down', 14)}${fmt(Math.abs(d))}%</span> so với cùng giờ hôm qua`;
}

export interface Page {
  refresh: () => Promise<void>;
  stop: () => void;
}

/** The page is laid out once; refresh() only swaps the figures, so a code being typed is never lost. */
export function renderOverview(view: HTMLElement, ctx: Ctx): Page {
  let days = 14;
  let asTable = false;
  let allStock = false;
  let stats: Stats | null = null;
  let stopChart: (() => void) | null = null;
  /** What the chart shows; an automatic refresh with the same figures leaves it alone. */
  let drawn = '';
  /** Bars grow for the first figures and for a new range, not when a refresh adds today's draws. */
  let growNext = true;
  /** Today's figures as last shown, so a figure that changes by itself can be marked. */
  let shown: string[] | null = null;

  view.innerHTML = `
    <div class="page">
    <div id="ov-alerts" hidden></div>
    <div class="overview">
      <div class="o-main">
        <section class="block o-today">
          <div class="block-head"><h2>Hôm nay</h2></div>
          <dl class="today" id="ov-today">${skeleton(1, 74)}</dl>
        </section>
        <section class="block o-chart">
          <div class="block-head">
            <h2>Lượt bốc theo ngày</h2>
            <div class="tools">
              <div class="seg" role="group" aria-label="Khoảng thời gian">${RANGES.map((n) => `<button data-days="${n}" aria-pressed="${n === days}">${n} ngày</button>`).join('')}</div>
              <button class="btn" data-table aria-pressed="false"></button>
            </div>
          </div>
          <div id="ov-chart">${skeleton(1, 250)}</div><div id="ov-table" class="chart-table" hidden></div>
        </section>
      </div>
      <div class="o-side">
        <section class="velvet o-redeem">
          <h2>Đổi quà cho khách</h2>
          <div id="ov-redeem"></div>
        </section>
        <section class="block o-recent">
          <div class="block-head"><h2>Mã quà vừa phát</h2><a href="#/ma-qua">Xem tất cả</a></div>
          <div id="ov-recent">${skeleton(4, 44)}</div>
        </section>
      </div>
      <section class="block o-stock">
        <div class="block-head"><div><h2>Kho quà</h2><p>Món còn ít xếp trước</p></div><a class="btn" href="#/qua">Quản lý quà</a></div>
        <div id="ov-stock">${skeleton(5, 44)}</div>
      </section>
    </div>
    </div>`;
  const $ = <T extends HTMLElement>(q: string) => view.querySelector<T>(q)!;
  redeemBox($('#ov-redeem'), ctx, { onDone: () => void page.refresh() });

  const drawAlerts = () => {
    const list = ctx.state.prizes.map((p) => ({ p, s: stockOf(p) })).filter(({ s }) => s.alert)
      .sort((a, b) => Number(b.s.out) - Number(a.s.out) || a.s.ratio - b.s.ratio);
    $('#ov-alerts').hidden = !list.length;
    $('#ov-alerts').innerHTML = !list.length ? '' : `
      <section class="alerts">
        <h2>${icon('warn', 18)}Cần chú ý</h2>
        <ul>${list.slice(0, 4).map(({ p, s }) => `<li>
          <span><b>${esc(p.name)}</b> ${s.out ? `đã hết quà (${fmt(p.quantity ?? 0)} giải).` : `sắp hết, còn ${fmt(s.left ?? 0)} trong ${fmt(p.quantity ?? 0)} giải.`}</span>
          <a href="#/qua?sua=${encodeURIComponent(p.id)}" aria-label="Thêm số giải cho ${esc(p.name)}">Thêm số giải</a></li>`).join('')}
          ${list.length > 4 ? `<li><a href="#/qua">và ${fmt(list.length - 4)} món khác</a></li>` : ''}</ul>
      </section>`;
  };

  const drawStats = () => {
    if (!stats) return;
    const t = stats.totals;
    const today = stats.days[stats.days.length - 1];
    $('#ov-today').innerHTML = `
      <div><dt>Lượt bốc</dt><dd><div class="big">${fmt(today.draws)}</div><div class="meta">${trend(today.draws, t.drawsYesterdaySoFar)}</div></dd></div>
      <div><dt>Khách chơi</dt><dd><div class="big">${fmt(t.playersToday)}</div><div class="meta">Tổng cộng ${fmt(t.players)}</div></dd></div>
      <div><dt>Mã đã phát</dt><dd><div class="big">${fmt(today.codes)}</div></dd></div>
      <div><dt>Quà đã đổi</dt><dd><div class="big">${fmt(today.redeemed)}</div></dd></div>`;
    const bigs = [...view.querySelectorAll<HTMLElement>('#ov-today .big')];
    const now = bigs.map((b) => b.textContent ?? '');
    if (shown) bigs.forEach((b, i) => now[i] !== shown![i] && b.classList.add('changed', 'keep-motion'));
    shown = now;

    const cols: Column[] = stats.days.map((d, i) => ({
      label: dayLabel(d.day),
      title: dayLabel(d.day, true),
      value: d.draws,
      today: i === stats!.days.length - 1,
      rows: [['Lượt bốc', fmt(d.draws)], ['Mã đã phát', fmt(d.codes)], ['Quà đã đổi', fmt(d.redeemed)]],
    }));
    const total = stats.days.reduce((s, d) => s + d.draws, 0);
    const figures = JSON.stringify(cols);
    if (figures !== drawn) {
      drawn = figures;
      stopChart?.();
      stopChart = columnChart($('#ov-chart'), cols, `Số lượt bốc mỗi ngày trong ${days} ngày gần nhất, tổng ${fmt(total)} lượt. Dùng phím mũi tên để xem từng ngày.`, 260, growNext);
      growNext = false;
      $('#ov-table').innerHTML = columnTable([...cols].reverse(), ['Ngày', 'Lượt bốc', 'Mã đã phát', 'Quà đã đổi']);
    }

    const wonIn = new Map(stats.byPrize.map((b) => [b.id, b.count]));
    const rows = ctx.state.prizes.map((p) => ({ p, s: stockOf(p) })).sort((a, b) => Number(a.s.left === null) - Number(b.s.left === null) || a.s.ratio - b.s.ratio);
    $('#ov-stock').innerHTML = `<div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Món quà</th><th class="right">Khách trúng ${days} ngày</th><th>Còn lại</th></tr></thead>
      <tbody>${(allStock ? rows : rows.slice(0, SHORT)).map(({ p, s }) => `<tr class="${p.active ? '' : 'off'}">
        <td class="main"><span class="prize"><span class="thumb"><img src="${prizeIconUrl(p.icon)}" alt=""></span><span><b>${esc(p.name)}</b><small>${RARITY[p.rarity]}${p.active ? '' : ', đang tạm ngừng'}</small></span></span></td>
        <td class="right num" data-label="Khách trúng ${days} ngày">${fmt(wonIn.get(p.id) ?? 0)}</td>
        <td data-label="Còn lại">${s.html}</td></tr>`).join('')}</tbody></table></div>
      ${rows.length > SHORT ? `<div class="block-foot"><button class="link" data-more aria-expanded="${allStock}">${allStock ? 'Thu gọn' : `Xem cả ${rows.length} món`}</button></div>` : ''}`;
  };

  const drawRecent = (draws: Draw[]) => {
    $('#ov-recent').innerHTML = draws.length ? `<ul class="recent">${draws.map((d) => `<li>
        <span class="thumb"><img src="${prizeIconUrl(ctx.state.prizes.find((p) => p.id === d.prizeId)?.icon ?? 'giftbox')}" alt=""></span>
        <span><b>${esc(d.prizeName)}</b><span class="mono code">${esc(d.code)}</span></span>
        <span class="side">${codeStatus(d).html}<time>${clock(d.at)}</time></span></li>`).join('')}</ul>`
      : `<div class="empty">${icon('inbox', 28)}<b>Chưa phát mã nào</b><span>Mã hiện ở đây khi khách trúng món quà có mã.</span></div>`;
  };

  const drawToggle = () => {
    const b = $<HTMLButtonElement>('[data-table]');
    b.innerHTML = `${icon(asTable ? 'chart' : 'table', 16)}${asTable ? 'Xem biểu đồ' : 'Xem bảng số'}`;
    b.setAttribute('aria-pressed', String(asTable));
    $('#ov-chart').hidden = asTable;
    $('#ov-table').hidden = !asTable;
  };
  const load = async () => {
    const want = days;
    const s = await api<Stats>('GET', `/admin/stats?days=${want}`);
    if (want !== days) return;
    stats = s;
    drawStats();
  };
  $('#ov-stock').addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[data-more]')) return;
    allStock = !allStock;
    drawStats();
    $('[data-more]').focus({ preventScroll: true });
  });
  $('[data-table]').addEventListener('click', () => {
    asTable = !asTable;
    drawToggle();
  });
  view.querySelectorAll<HTMLButtonElement>('[data-days]').forEach((b) => b.addEventListener('click', () => {
    days = Number(b.dataset.days);
    growNext = true;
    view.querySelectorAll('[data-days]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    void load().catch(() => {});
  }));
  drawToggle();
  drawAlerts();

  const page: Page = {
    refresh: async () => {
      const [, recent] = await Promise.all([load(), api<{ draws: Draw[] }>('GET', '/admin/draws?limit=4')]);
      drawAlerts();
      drawRecent(recent.draws);
    },
    stop: () => stopChart?.(),
  };
  return page;
}
