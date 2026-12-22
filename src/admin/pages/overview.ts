// Tổng quan: today's figures, the chart with what needs attention, the gift counter, the stock table,
// the prizes customers win most, the state of every code, and the latest codes.
import { api, type CodeCounts, type Draw, type Stats } from '../api';
import { columnChart, columnTable, donut, ring, sparkArea, sparkBars, type Column } from '../charts';
import { codeStatus, dayLabel, esc, fmt, icon, pager, prizeIconUrl, RARITY, rarityBadge, skeleton, stockOf, when, type IconName } from '../ui';
import { redeemBox, STEPS } from '../redeem';
import type { Ctx } from '../main';

const RANGES = [7, 14, 30];
/** Prizes on one page of the stock table, and in the list of the most won. */
const PER = 5;
type StockFilter = 'all' | 'low' | 'on' | 'off';
const STOCK_FILTERS: [StockFilter, string][] = [['all', 'Tất cả món'], ['on', 'Đang phát'], ['low', 'Hết và sắp hết'], ['off', 'Tạm ngừng']];

/** Today so far against yesterday up to the same time of day. */
function trend(today: number, before: number) {
  if (before === 0) return today === 0 ? 'Chưa có lượt nào' : 'Hôm qua giờ này chưa có lượt nào';
  const d = Math.round(((today - before) / before) * 100);
  if (d === 0) return 'Bằng cùng giờ hôm qua';
  return `<span class="trend ${d > 0 ? 'up' : 'down'}">${fmt(Math.abs(d))}%${icon(d > 0 ? 'rise' : 'fall', 15)}</span> so với cùng giờ hôm qua`;
}
/** "Gấu Trúc" is found by "gau truc" too. */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

export interface Page {
  refresh: () => Promise<void>;
  stop: () => void;
}

/** The page is laid out once; refresh() only swaps the figures, so a code being typed is never lost. */
export function renderOverview(view: HTMLElement, ctx: Ctx): Page {
  let days = 14;
  let asTable = false;
  let filter: StockFilter = 'all';
  let find = '';
  let at = 0;
  let stats: Stats | null = null;
  let counts: CodeCounts | null = null;
  let stopChart: (() => void) | null = null;
  /** What the chart shows; an automatic refresh with the same figures leaves it alone. */
  let drawn = '';
  /** Bars grow for the first figures and for a new range, not when a refresh adds today's draws. */
  let growNext = true;
  /** Today's figures as last shown, so a figure that changes by itself can be marked. */
  let shown: string[] | null = null;

  view.innerHTML = `
    <div class="overview">
      <dl class="today" id="ov-today">${`<div>${skeleton(1, 96)}</div>`.repeat(4)}</dl>
      <section class="card o-chart">
        <div class="card-head">
          <h2>Lượt bốc theo ngày <small id="ov-range"></small></h2>
          <div class="tools">
            <div class="chips" role="group" aria-label="Khoảng thời gian">${RANGES.map((n) => `<button data-days="${n}" aria-pressed="${n === days}">${n} ngày</button>`).join('')}</div>
            <button class="btn" data-table aria-pressed="false"></button>
          </div>
        </div>
        <div class="card-body chart-body">
          <div class="chart-side">
            <div id="ov-alerts" hidden></div>
            <dl class="sums" id="ov-sums">${skeleton(2, 60)}</dl>
            <button class="btn primary" data-act="refresh">${icon('refresh', 16)}Làm mới số liệu</button>
          </div>
          <div id="ov-chart">${skeleton(1, 260)}</div><div id="ov-table" class="chart-table" hidden></div>
        </div>
      </section>
      <section class="card o-redeem">
        <div class="card-head"><h2>Đổi quà cho khách</h2></div>
        <div class="card-body counter"><div id="ov-redeem"></div>${STEPS}</div>
      </section>
      <section class="card o-stock">
        <div class="card-head">
          <h2>Kho quà</h2>
          <div class="tools">
            <label class="visually-hidden" for="st-filter">Lọc món quà</label>
            <select class="select" id="st-filter">${STOCK_FILTERS.map(([k, label]) => `<option value="${k}">${label}</option>`).join('')}</select>
            <div class="input-group lead">${icon('search', 16)}<input class="input" id="st-find" type="search" aria-label="Tìm món quà" placeholder="Tìm quà" autocomplete="off" spellcheck="false"></div>
          </div>
        </div>
        <div id="ov-stock">${skeleton(5, 44)}</div>
      </section>
      <section class="card o-top">
        <div class="card-head"><h2>Quà trúng nhiều nhất</h2></div>
        <div id="ov-top">${skeleton(5, 44)}</div>
      </section>
      <section class="card o-codes">
        <div class="card-head"><h2>Tình trạng mã quà</h2></div>
        <div id="ov-codes" class="card-body">${skeleton(1, 220)}</div>
      </section>
      <section class="card o-recent">
        <div class="card-head"><h2>Mã quà vừa phát</h2><a class="btn" href="#/ma-qua">Xem tất cả</a></div>
        <div id="ov-recent" class="card-body">${skeleton(4, 56)}</div>
      </section>
    </div>`;
  const $ = <T extends HTMLElement>(q: string) => view.querySelector<T>(q)!;
  redeemBox($('#ov-redeem'), ctx, { onDone: () => void page.refresh() });

  const drawAlerts = () => {
    const list = ctx.state.prizes.map((p) => ({ p, s: stockOf(p) })).filter(({ s }) => s.alert)
      .sort((a, b) => Number(b.s.out) - Number(a.s.out) || a.s.ratio - b.s.ratio);
    $('#ov-alerts').hidden = !list.length;
    $('#ov-alerts').innerHTML = !list.length ? '' : `<section class="alerts" aria-label="Kho quà cần chú ý">${icon('warn', 22)}<ul>
        ${list.slice(0, 2).map(({ p, s }) => `<li>${esc(p.name)} ${s.out ? 'đã hết quà.' : `chỉ còn ${fmt(s.left ?? 0)} giải.`} <a href="#/qua?sua=${encodeURIComponent(p.id)}" aria-label="Thêm số giải cho ${esc(p.name)}">Thêm số giải</a></li>`).join('')}
        ${list.length > 2 ? `<li><a href="#/qua">và ${fmt(list.length - 2)} món khác</a></li>` : ''}</ul></section>`;
  };

  const drawToday = (s: Stats) => {
    const t = s.totals;
    const today = s.days[s.days.length - 1];
    const done = s.days.slice(0, -1); // today is not over, so the small charts stop at yesterday
    const card = (label: string, ic: IconName, value: number, meta: string, side: string) => `
      <div class="card"><dt>${label}</dt><dd><span class="fig"><span class="dot">${icon(ic, 18)}</span><span class="big">${fmt(value)}</span></span><span class="meta">${meta}</span></dd>${side}</div>`;
    $('#ov-today').innerHTML = card('Lượt bốc hôm nay', 'sparkles', today.draws, trend(today.draws, t.drawsYesterdaySoFar), sparkArea(done.map((d) => d.draws)))
      + card('Khách chơi hôm nay', 'users', t.playersToday, t.playersToday ? `Trung bình ${fmt(today.draws / t.playersToday, 1)} lượt mỗi khách` : 'Chưa có khách nào', `<span class="aside"><b>${fmt(t.players)}</b>khách từ trước tới nay</span>`)
      + card('Mã đã phát hôm nay', 'ticket', today.codes, `Hôm qua phát ${fmt(done[done.length - 1].codes)} mã`, sparkBars(done.map((d) => d.codes)))
      + card('Quà đã đổi hôm nay', 'gift', today.redeemed, counts?.all ? `Đã đổi ${fmt(counts.redeemed)} trong ${fmt(counts.all)} mã` : 'Chưa phát mã nào', counts?.all ? ring(counts.redeemed / counts.all, `Đã đổi ${fmt(counts.redeemed)} trong ${fmt(counts.all)} mã`) : '');
    const bigs = [...view.querySelectorAll<HTMLElement>('#ov-today .big')];
    const now = bigs.map((b) => b.textContent ?? '');
    if (shown) bigs.forEach((b, i) => now[i] !== shown![i] && b.classList.add('changed', 'keep-motion'));
    shown = now;
  };

  const drawChart = (s: Stats) => {
    const done = s.days.slice(0, -1);
    const sum = (k: 'draws' | 'codes' | 'redeemed') => s.days.reduce((n, d) => n + d[k], 0);
    const mean = (k: 'draws' | 'redeemed') => done.reduce((n, d) => n + d[k], 0) / Math.max(1, done.length);
    const best = s.days.reduce((a, b) => (b.draws > a.draws ? b : a));
    const total = sum('draws');
    const item = (label: string, ic: IconName, value: string, note: string) => `<div><dt>${label}</dt><dd><span class="fig">${icon(ic, 17)}${value}</span>${note ? `<span class="badge b-muted">${note}</span>` : ''}</dd></div>`;
    $('#ov-range').textContent = `(${days} ngày gần nhất)`;
    $('#ov-sums').innerHTML = item('Lượt bốc', 'sparkles', fmt(total), `${fmt(mean('draws'))} mỗi ngày`)
      + item('Quà đã đổi', 'gift', fmt(sum('redeemed')), `${fmt(mean('redeemed'))} mỗi ngày`)
      + item('Mã đã phát', 'ticket', fmt(sum('codes')), total ? `${fmt((sum('codes') / total) * 100)}% lượt bốc` : '')
      + item('Ngày đông nhất', 'calendar', fmt(best.draws), best.draws ? dayLabel(best.day) : '');

    const cols: Column[] = s.days.map((d, i) => ({
      label: dayLabel(d.day),
      title: dayLabel(d.day, true),
      value: d.draws,
      today: i === s.days.length - 1,
      rows: [['Lượt bốc', fmt(d.draws)], ['Mã đã phát', fmt(d.codes)], ['Quà đã đổi', fmt(d.redeemed)]],
    }));
    const figures = JSON.stringify(cols);
    if (figures === drawn) return;
    drawn = figures;
    stopChart?.();
    stopChart = columnChart($('#ov-chart'), cols, {
      label: `Số lượt bốc mỗi ngày trong ${days} ngày gần nhất, tổng ${fmt(total)} lượt, trung bình ${fmt(mean('draws'))} lượt mỗi ngày. Dùng phím mũi tên để xem từng ngày.`,
      average: mean('draws'), grow: growNext,
    });
    growNext = false;
    $('#ov-table').innerHTML = columnTable([...cols].reverse(), ['Ngày', 'Lượt bốc', 'Mã đã phát', 'Quà đã đổi']);
  };

  const drawStock = () => {
    if (!stats) return;
    const wonIn = new Map(stats.byPrize.map((b) => [b.id, b.count]));
    const want = plain(find.trim());
    const rows = ctx.state.prizes.map((p) => ({ p, s: stockOf(p) }))
      .filter(({ p, s }) => (filter === 'all' || (filter === 'low' ? s.alert : p.active === (filter === 'on'))) && plain(p.name).includes(want))
      .sort((a, b) => Number(a.s.left === null) - Number(b.s.left === null) || a.s.ratio - b.s.ratio);
    const pages = Math.max(1, Math.ceil(rows.length / PER));
    at = Math.min(at, pages - 1);
    const state = (p: typeof rows[number]['p'], s: typeof rows[number]['s']) => (!p.active ? ['muted', 'Tạm ngừng'] : s.out ? ['danger', 'Hết quà'] : s.low ? ['warning', 'Sắp hết'] : s.capped ? ['info', 'Đủ hôm nay'] : ['success', 'Đang phát']);
    $('#ov-stock').innerHTML = rows.length ? `<div class="table-wrap"><table class="table stack-sm">
        <thead><tr><th>Món quà</th><th>Độ hiếm</th><th class="right">Khách trúng ${days} ngày</th><th>Kho còn</th><th class="right">Số còn lại</th><th>Trạng thái</th><th><span class="visually-hidden">Sửa</span></th></tr></thead>
        <tbody>${rows.slice(at * PER, (at + 1) * PER).map(({ p, s }) => {
          const [cls, label] = state(p, s);
          const full = s.left === null ? 5 : Math.ceil(s.ratio * 5);
          return `<tr class="${p.active ? '' : 'off'}">
          <td class="main"><span class="prize"><span class="thumb"><img src="${prizeIconUrl(p.icon)}" alt=""></span><b>${esc(p.name)}</b></span></td>
          <td data-label="Độ hiếm">${rarityBadge(p.rarity)}</td>
          <td class="right num" data-label="Khách trúng ${days} ngày">${fmt(wonIn.get(p.id) ?? 0)}</td>
          <td data-label="Kho còn"><span class="level ${s.out || s.low ? 'low' : ''}" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < full ? 'on' : ''}"></i>`).join('')}</span></td>
          <td class="right num" data-label="Số còn lại">${s.left === null ? 'Không giới hạn' : `${fmt(s.left)} / ${fmt(p.quantity ?? 0)}`}</td>
          <td data-label="Trạng thái"><span class="badge b-${cls}">${label}</span></td>
          <td class="right acts"><a class="icon-btn" href="#/qua?sua=${encodeURIComponent(p.id)}" title="Sửa" aria-label="Sửa ${esc(p.name)}">${icon('edit', 16)}</a></td></tr>`;
        }).join('')}</tbody></table></div>
        <div class="card-foot"><span>Đang xem ${fmt(at * PER + 1)} đến ${fmt(Math.min(rows.length, (at + 1) * PER))} trong ${fmt(rows.length)} món</span>${pager(at, pages)}</div>`
      : `<div class="empty">${icon('inbox', 28)}<b>Không có món nào phù hợp</b><span>Đổi bộ lọc hoặc từ khóa để xem các món khác.</span></div>`;
  };

  const drawTop = (s: Stats) => {
    const fallback = new Set(ctx.state.prizes.filter((p) => p.fallback).map((p) => p.id));
    const won = s.byPrize.filter((b) => !fallback.has(b.id));
    const all = won.reduce((n, b) => n + b.count, 0);
    $('#ov-top').innerHTML = won.length ? `<table class="table"><thead><tr><th>Món quà</th><th class="right">Khách trúng</th><th class="right">Tỉ trọng</th></tr></thead>
      <tbody>${won.slice(0, PER).map((b) => `<tr><td><span class="prize"><span class="thumb"><img src="${prizeIconUrl(ctx.state.prizes.find((p) => p.id === b.id)?.icon ?? 'giftbox')}" alt=""></span><span><b>${esc(b.name)}</b><small>${RARITY[b.rarity]}</small></span></span></td>
        <td class="right num">${fmt(b.count)}</td><td class="right num">${fmt((b.count / all) * 100)}%</td></tr>`).join('')}</tbody></table>
      <div class="card-foot"><span>${fmt(all)} lượt trúng quà trong ${days} ngày${fallback.size ? ', không tính quà dự phòng' : ''}</span></div>`
      : `<div class="empty">${icon('gift', 28)}<b>Chưa có khách trúng quà</b><span>Các món được trúng nhiều sẽ hiện ở đây.</span></div>`;
  };

  const drawCodes = (c: CodeCounts) => {
    const parts = [
      { label: 'Đã đổi', value: c.redeemed, cls: 'part-redeemed' },
      { label: 'Chưa đổi', value: c.active, cls: 'part-active' },
      { label: 'Hết hạn', value: c.expired, cls: 'part-expired' },
    ];
    $('#ov-codes').innerHTML = c.all ? `${donut(parts, c.all)}
      <table class="table mini"><thead><tr><th>Trạng thái</th><th class="right">Số mã</th><th class="right">Tỉ lệ</th></tr></thead>
        <tbody>${parts.map((p) => `<tr><td><span class="key ${p.cls}"></span>${p.label}</td><td class="right num">${fmt(p.value)}</td><td class="right num">${((p.value / c.all) * 100).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${icon('ticket', 28)}<b>Chưa phát mã nào</b><span>Số mã đã đổi, chưa đổi và hết hạn sẽ hiện ở đây.</span></div>`;
  };

  const drawRecent = (draws: Draw[]) => {
    $('#ov-recent').innerHTML = draws.length ? `<ol class="feed">${draws.map((d) => {
      const st = codeStatus(d);
      return `<li class="${st.key}"><span class="node">${icon(st.key === 'redeemed' ? 'check' : st.key === 'expired' ? 'clock' : 'gift', 15)}</span>
        <div><b>${esc(d.prizeName)}</b><p><span class="mono">${esc(d.code)}</span> phát lúc ${when(d.at)}</p>${st.html}</div></li>`;
    }).join('')}</ol>`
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
    drawChart(s);
    drawStock();
    drawTop(s);
  };

  $('#ov-stock').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
    if (!b || b.disabled) return;
    at = Number(b.dataset.page);
    drawStock();
    view.querySelector<HTMLElement>('#ov-stock [aria-current]')?.focus({ preventScroll: true });
  });
  $<HTMLSelectElement>('#st-filter').addEventListener('change', (e) => {
    filter = (e.target as HTMLSelectElement).value as StockFilter;
    at = 0;
    drawStock();
  });
  $<HTMLInputElement>('#st-find').addEventListener('input', (e) => {
    find = (e.target as HTMLInputElement).value;
    at = 0;
    drawStock();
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
      const [, codes] = await Promise.all([load(), api<{ draws: Draw[]; counts: CodeCounts }>('GET', `/admin/draws?limit=${PER}`)]);
      counts = codes.counts;
      if (stats) drawToday(stats);
      drawAlerts();
      drawCodes(codes.counts);
      drawRecent(codes.draws);
    },
    stop: () => stopChart?.(),
  };
  return page;
}
