// Hand-rolled SVG column chart for the dashboard. One series (named by the card title), recessive grid,
// 4px rounded data-ends on the baseline, tooltip by pointer or arrow keys, and a table view of the
// same numbers. Today's column is drawn lighter: the day is not over yet.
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
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Column chart that re-renders on resize. Returns a cleanup function. */
export function columnChart(host: HTMLElement, cols: Column[], ariaLabel: string, height = 260, grow = false): () => void {
  host.classList.add('chart');
  let picked = -1;
  let drawnAt = 0;
  const draw = () => {
    if (!host.clientWidth || host.clientWidth === drawnAt) return;
    drawnAt = host.clientWidth;
    const focused = host.contains(document.activeElement);
    const W = Math.max(280, host.clientWidth);
    const H = height;
    const top = Math.max(0, ...cols.map((c) => c.value));
    const step = niceStep(top);
    const max = step * Math.max(1, Math.ceil(top / step));
    const padL = 14 + fmt(max).length * 7.5, padR = 4, padT = 20, padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const band = plotW / cols.length;
    const bw = Math.max(4, Math.min(34, band * 0.62));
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
