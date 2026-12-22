// Hand-rolled SVG charts for the dashboard. The column chart has one series (named by the card title), a
// recessive grid, the average of the finished days as a dashed line, a tooltip by pointer or arrow keys,
// and a table view of the same numbers. Today's column is drawn lighter: the day is not over yet.
// Below it: the small charts in the figure cards, and the donut of code states.
import { esc, fmt, hideTip, showTip } from './ui';

export interface Column {
  label: string; // short axis label
  title: string; // tooltip heading
  value: number;
  today?: boolean;
  rows: [string, string][]; // tooltip lines
}

/** Round tick step so the axis reads 0, 25, 50… or 0, 40, 80… */
function niceStep(max: number, ticks = 4) {
  const rough = Math.max(1, max / ticks);
  const p = Math.pow(10, Math.floor(Math.log10(rough)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= rough && Number.isInteger(m * p)) return m * p;
  return 10 * p;
}

function topRounded(x: number, y: number, w: number, h: number) {
  const r = Math.min(5, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Column chart that fills its host and re-renders when that changes size. Returns a cleanup function. */
export function columnChart(host: HTMLElement, cols: Column[], opts: { label: string; average?: number; grow?: boolean }): () => void {
  const { label: ariaLabel, average = 0 } = opts;
  let { grow = false } = opts;
  host.classList.add('chart');
  let picked = -1;
  let drawnAt = '';
  const draw = () => {
    const size = `${host.clientWidth}x${host.clientHeight}`;
    if (!host.clientWidth || size === drawnAt) return;
    drawnAt = size;
    const focused = host.contains(document.activeElement);
    const W = Math.max(280, host.clientWidth);
    const H = Math.max(220, host.clientHeight);
    const top = Math.max(0, ...cols.map((c) => c.value));
    const step = niceStep(top);
    const max = step * Math.max(1, Math.ceil(top / step));
    const padL = 14 + fmt(max).length * 7.5, padR = average > 0 ? 10 + `TB ${fmt(average)}`.length * 7 : 4, padT = 20, padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const band = plotW / cols.length;
    const bw = Math.max(4, Math.min(14, band * 0.6));
    const every = Math.max(1, Math.ceil(cols.length / Math.floor(plotW / 50)));
    const last = cols.length - 1;
    const best = cols.reduce((m, c, i) => (c.value > cols[m].value ? i : m), 0);
    // bars start one after another, the whole cascade within 200 ms however many days are shown
    let s = `<svg class="${grow ? 'grow' : ''}" style="--step:${Math.min(12, 200 / Math.max(1, cols.length - 1)).toFixed(1)}ms" viewBox="0 0 ${W} ${H}" height="${H}" role="img" tabindex="0" aria-label="${esc(ariaLabel)}"><g class="axis">`;
    for (let v = 0; v <= max + 1e-9; v += step) {
      const y = padT + plotH - (v / max) * plotH;
      s += `<line class="grid-line" x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}"></line><text x="${padL - 9}" y="${y + 4}" text-anchor="end">${fmt(v)}</text>`;
    }
    cols.forEach((c, i) => {
      // counted back from today, so the last label is always there and never touches its neighbour
      if ((last - i) % every !== 0) return;
      const x = padL + band * i + band / 2;
      s += c.today ? `<text class="now" x="${Math.min(x, W - 27)}" y="${H - 7}" text-anchor="middle">${band * every < 60 ? 'Nay' : 'Hôm nay'}</text>` : `<text x="${x}" y="${H - 7}" text-anchor="middle">${esc(c.label)}</text>`;
    });
    s += '</g><g>';
    cols.forEach((c, i) => {
      const h = (c.value / max) * plotH;
      if (h > 0) s += `<path class="bar-mark ${c.today ? 'part' : ''}" data-i="${i}" style="--i:${i}" d="${topRounded(padL + band * i + (band - bw) / 2, padT + plotH - h, bw, h)}"></path>`;
    });
    if (average > 0) {
      const y = padT + plotH - (average / max) * plotH;
      s += `<line class="average" x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}"></line><text class="average-label" x="${W - padR + 7}" y="${y + 4}">TB ${fmt(average)}</text>`;
    }
    // direct labels only where the eye goes: the best day and today
    for (const i of new Set([best, last])) if (cols[i].value > 0) s += `<text class="value" x="${padL + band * i + band / 2}" y="${padT + plotH - (cols[i].value / max) * plotH - 7}" text-anchor="middle">${fmt(cols[i].value)}</text>`;
    if (top === 0) s += `<text class="none" x="${padL + plotW / 2}" y="${padT + plotH / 2}" text-anchor="middle">Chưa có số liệu trong những ngày này</text>`;
    grow = false; // a redraw on resize does not grow again
    host.innerHTML = `${s}</g><rect class="hit" x="${padL}" y="0" width="${plotW}" height="${H}"></rect></svg>`;

    const svg = host.querySelector('svg')!;
    const pick = (i: number) => {
      picked = i;
      svg.classList.toggle('picking', i >= 0);
      host.querySelectorAll<SVGElement>('.bar-mark').forEach((b) => b.classList.toggle('hover', b.dataset.i === String(i)));
      if (i < 0) return hideTip(host);
      const c = cols[i];
      const k = svg.getBoundingClientRect().width / W;
      showTip(host, (padL + band * i + band / 2) * k, padT + plotH - (c.value / max) * plotH, `<b>${esc(c.title)}</b>${c.rows.map(([n, v]) => `<div><span>${esc(n)}</span><span>${esc(v)}</span></div>`).join('')}`);
    };
    if (focused) svg.focus({ preventScroll: true });
    if (picked >= 0) pick(picked);
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      pick(Math.min(last, Math.max(0, Math.floor(((e.clientX - r.left) * (W / r.width) - padL) / band))));
    });
    svg.addEventListener('pointerleave', () => pick(-1));
    svg.addEventListener('blur', () => pick(-1));
    svg.addEventListener('keydown', (e) => {
      const to = { ArrowLeft: picked < 0 ? last : picked - 1, ArrowRight: picked < 0 ? 0 : picked + 1, Home: 0, End: last, Escape: -1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      pick(e.key === 'Escape' ? -1 : Math.min(last, Math.max(0, to)));
    });
  };
  draw();
  const ro = new ResizeObserver(() => draw());
  ro.observe(host);
  return () => ro.disconnect();
}

/** Plain table of the same columns (the chart's table view). */
export function columnTable(cols: Column[], headers: string[]) {
  return `<table class="table">
    <thead><tr>${headers.map((h, i) => `<th class="${i ? 'right' : ''}">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${cols.map((c) => `<tr><td>${esc(c.title)}</td>${c.rows.map(([, v]) => `<td class="right num">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`;
}

// ---------------------------------------------------------------- small charts in the figure cards
const SW = 132, SH = 48;
/** Smooth line over a fading area. The figure beside it carries the number, so the drawing is decoration. */
export function sparkArea(values: number[]) {
  const max = Math.max(1, ...values);
  const x = (i: number) => 2 + (i * (SW - 4)) / Math.max(1, values.length - 1);
  const y = (v: number) => SH - 6 - (v / max) * (SH - 12);
  const at = values.map((v, i) => [x(i), y(v)]);
  let d = `M${at[0]}`;
  for (let i = 1; i < at.length; i++) {
    const mid = (at[i - 1][0] + at[i][0]) / 2;
    d += `C${mid},${at[i - 1][1]} ${mid},${at[i][1]} ${at[i]}`;
  }
  return `<svg class="spark" viewBox="0 0 ${SW} ${SH}" aria-hidden="true"><path class="spark-fill" d="${d}V${SH}H${x(0)}Z"></path><path class="spark-line" d="${d}"></path></svg>`;
}
export function sparkBars(values: number[]) {
  const max = Math.max(1, ...values);
  const band = SW / values.length;
  const w = Math.min(6, band * 0.62);
  return `<svg class="spark" viewBox="0 0 ${SW} ${SH}" aria-hidden="true">${values.map((v, i) => {
    const h = Math.max(w, (v / max) * (SH - 2));
    return `<rect class="spark-bar" x="${band * i + (band - w) / 2}" y="${SH - h}" width="${w}" height="${h}" rx="${w / 2}"></rect>`;
  }).join('')}</svg>`;
}
/** A share of a whole, 0 to 1, as a ring with the percentage inside. */
export function ring(share: number, label: string) {
  const p = Math.round(share * 100);
  return `<svg class="ring" viewBox="0 0 76 76" role="img" aria-label="${esc(label)}"><circle class="ring-track" cx="38" cy="38" r="32"></circle>
    ${p > 0 ? `<circle class="ring-part" cx="38" cy="38" r="32" pathLength="100" stroke-dasharray="${p} 100" transform="rotate(-90 38 38)"></circle>` : ''}
    <text x="38" y="43" text-anchor="middle">${p}%</text></svg>`;
}

export interface Part { label: string; value: number; cls: string }
/** Parts of a whole. The table under it lists the same numbers, so colour is never the only key. */
export function donut(parts: Part[], total: number) {
  const gap = parts.filter((p) => p.value > 0).length > 1 ? 0.7 : 0;
  let from = 0;
  return `<svg class="donut" viewBox="0 0 200 200" role="img" aria-label="${esc(`Tổng ${fmt(total)}: ${parts.map((p) => `${p.label} ${fmt(p.value)}`).join(', ')}`)}">${parts.map((p) => {
    const size = (p.value / total) * 100;
    const at = from;
    from += size;
    return size > 0 ? `<circle class="${p.cls}" cx="100" cy="100" r="86" pathLength="100" stroke-dasharray="${Math.max(0.4, size - gap)} 100" stroke-dashoffset="${-at}" transform="rotate(-90 100 100)"><title>${esc(p.label)}: ${fmt(p.value)}</title></circle>` : '';
  }).join('')}<text class="donut-label" x="100" y="92" text-anchor="middle">Tổng</text><text class="donut-total" x="100" y="118" text-anchor="middle">${fmt(total)}</text></svg>`;
}
