// Small hand-rolled SVG chart kit. Every chart gets a hover layer and an aria-label.
const NS = 'http://www.w3.org/2000/svg';
export const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};
export const yearOf = (d) => Math.floor(d / 10000) + (Math.floor((d % 10000) / 100) - 1) / 12 + ((d % 100) - 1) / 365;
export const fmtDate = (d) => {
  const s = String(d);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+s.slice(4, 6) - 1];
  return `${+s.slice(6, 8)} ${mon} ${s.slice(0, 4)}`;
};
export const pct = (x, d = 1) => (Number.isFinite(x) ? `${x >= 0 ? '' : '−'}${Math.abs(100 * x).toFixed(d)}%` : '–');
export const spct = (x, d = 1) => (Number.isFinite(x) ? `${x >= 0 ? '+' : '−'}${Math.abs(100 * x).toFixed(d)}%` : '–');

const lin = (d0, d1, r0, r1) => { const f = (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0); f.inv = (p) => d0 + ((p - r0) / (r1 - r0)) * (d1 - d0); return f; };

function niceTicks(a, b, n = 5) {
  const span = b - a, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || mag * 10;
  const out = []; for (let v = Math.ceil(a / step) * step; v <= b + 1e-12; v += step) out.push(+v.toFixed(10));
  return out;
}

let tip;
function tooltip() {
  if (!tip) { tip = document.createElement('div'); tip.className = 'viz-tip'; document.body.appendChild(tip); }
  return tip;
}
function showTip(html, evt) {
  const t = tooltip(); t.innerHTML = html; t.style.opacity = 1;
  const pad = 14, w = t.offsetWidth, h = t.offsetHeight;
  let x = evt.clientX + pad, y = evt.clientY + pad;
  if (x + w > innerWidth - 8) x = evt.clientX - w - pad;
  if (y + h > innerHeight - 8) y = evt.clientY - h - pad;
  t.style.transform = `translate(${x}px, ${y}px)`;
}
const hideTip = () => { if (tip) tip.style.opacity = 0; };

function frame(host, { h = 320, m = { t: 16, r: 16, b: 30, l: 52 }, label }) {
  host.innerHTML = '';
  const w = Math.max(host.clientWidth, 320);
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: h, role: 'img', 'aria-label': label || '' }, host);
  return { svg, w, h, m, iw: w - m.l - m.r, ih: h - m.t - m.b };
}

function axes(g, x, y, f, { xTicks, yTicks, yFmt = (v) => v, xFmt = (v) => v, zero = false }) {
  const ax = el('g', { class: 'axis' }, g);
  for (const v of yTicks) {
    el('line', { x1: f.m.l, x2: f.w - f.m.r, y1: y(v), y2: y(v), class: v === 0 && zero ? 'zero' : 'grid' }, ax);
    el('text', { x: f.m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, ax).textContent = yFmt(v);
  }
  for (const v of xTicks) el('text', { x: x(v), y: f.h - f.m.b + 18, 'text-anchor': 'middle' }, ax).textContent = xFmt(v);
}

function pathOf(xs, ys, x, y) {
  let d = '', pen = false;
  for (let i = 0; i < xs.length; i++) {
    if (!Number.isFinite(ys[i])) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${x(xs[i]).toFixed(1)},${y(ys[i]).toFixed(1)}`; pen = true;
  }
  return d;
}
function bandOf(xs, lo, hi, x, y) {
  // split into runs of finite values
  let d = '', run = [];
  const flush = () => {
    if (run.length > 1) {
      d += 'M' + run.map((i) => `${x(xs[i]).toFixed(1)},${y(hi[i]).toFixed(1)}`).join('L');
      d += 'L' + run.slice().reverse().map((i) => `${x(xs[i]).toFixed(1)},${y(lo[i]).toFixed(1)}`).join('L') + 'Z';
    }
    run = [];
  };
  for (let i = 0; i < xs.length; i++) { if (Number.isFinite(lo[i]) && Number.isFinite(hi[i])) run.push(i); else flush(); }
  flush();
  return d;
}

/**
 * Fan chart: two interval bands (reference = textbook, main = Isobar) and realized 21-day outcomes.
 * Outcomes are drawn on non-overlapping months so each dot is an independent check.
 */
export function fanChart(host, s, { from, to, refId, mainId, refName, mainName, onHoverDate, h = 360, ahead, aheadFmt = spct }) {
  const f = frame(host, { h, m: { t: 16, r: ahead ? 150 : 16, b: 30, l: 52 }, label: `21-day returns against ${refName} and ${mainName} ranges` });
  const idx = []; for (let i = 0; i < s.dates.length; i++) if (s.dates[i] >= from && s.dates[i] <= to) idx.push(i);
  if (!idx.length) return;
  const stride = Math.max(1, Math.floor(idx.length / 900));
  const pi = idx.filter((_, k) => k % stride === 0);
  const xs = pi.map((i) => yearOf(s.dates[i]));
  // y-domain: all outcomes plus the 1st-99th percentile of band edges, so one extreme band day
  // cannot flatten the chart; bands beyond it are clipped at the frame
  const outs = [], edges = [];
  for (const i of pi) {
    if (Number.isFinite(s.R[i])) outs.push(s.R[i]);
    for (const v of [s.lo[refId][i], s.hi[refId][i], s.lo[mainId][i], s.hi[mainId][i]]) if (Number.isFinite(v)) edges.push(v);
  }
  edges.sort((p, q) => p - q);
  const q = (u) => edges[Math.min(edges.length - 1, Math.max(0, Math.floor(u * (edges.length - 1))))];
  let lo = Math.min(q(0.01), ...outs), hi = Math.max(q(0.99), ...outs);
  if (ahead) { lo = Math.min(lo, ahead.lo, ahead.tlo); hi = Math.max(hi, ahead.hi, ahead.thi); }
  const padv = (hi - lo) * 0.06; lo -= padv; hi += padv;
  const x = lin(xs[0], xs[xs.length - 1], f.m.l, f.w - f.m.r), y = lin(lo, hi, f.h - f.m.b, f.m.t);
  const span = xs[xs.length - 1] - xs[0];
  const xt = span > 12 ? niceTicks(xs[0], xs[xs.length - 1], 8).filter((v) => Number.isInteger(v)) : niceTicks(xs[0], xs[xs.length - 1], 6);
  axes(f.svg, x, y, f, { xTicks: xt, yTicks: niceTicks(lo, hi, 6), yFmt: (v) => spct(v, 0), xFmt: (v) => (span > 3 ? String(Math.floor(v)) : `${Math.floor(v)}·${String(Math.round((v % 1) * 12) + 1).padStart(2, '0')}`), zero: true });
  const cid = `clip${Math.random().toString(36).slice(2, 8)}`;
  el('rect', { x: f.m.l, y: f.m.t, width: f.iw, height: f.ih }, el('clipPath', { id: cid }, el('defs', {}, f.svg)));
  const plot = el('g', { 'clip-path': `url(#${cid})` }, f.svg);
  el('path', { d: bandOf(xs, pi.map((i) => s.lo[refId][i]), pi.map((i) => s.hi[refId][i]), x, y), class: 'band-ref' }, plot);
  const mainD = bandOf(xs, pi.map((i) => s.lo[mainId][i]), pi.map((i) => s.hi[mainId][i]), x, y);
  el('path', { d: mainD, class: 'band-glow' }, plot);
  el('path', { d: mainD, class: 'band-main' }, plot);
  for (const k of ['lo', 'hi']) {
    const d = pathOf(xs, pi.map((i) => s[k][mainId][i]), x, y);
    el('path', { d, class: 'edge-glow' }, plot);
    el('path', { d, class: 'edge-main' }, plot);
  }
  el('path', { d: pathOf(xs, pi.map((i) => s.lo[refId][i]), x, y), class: 'edge-ref' }, plot);
  el('path', { d: pathOf(xs, pi.map((i) => s.hi[refId][i]), x, y), class: 'edge-ref' }, plot);
  // non-overlapping outcomes
  const pts = el('g', {}, plot);
  const step = 21, first = idx[0];
  const dots = [];
  for (let i = first; i <= idx[idx.length - 1]; i += step) {
    const R = s.R[i]; if (!Number.isFinite(R)) continue;
    const mMiss = R < s.lo[mainId][i] || R > s.hi[mainId][i];
    const rMiss = R < s.lo[refId][i] || R > s.hi[refId][i];
    const cx = x(yearOf(s.dates[i])), cy = y(R);
    if (rMiss || mMiss) {
      if (mMiss) el('circle', { cx, cy, r: 9, class: 'halo' }, pts);
      const g = el('g', { class: mMiss ? 'miss miss-both' : 'miss miss-ref' }, pts);
      const k = 3.6;
      el('path', { d: `M${cx - k},${cy - k}L${cx + k},${cy + k}M${cx - k},${cy + k}L${cx + k},${cy - k}` }, g);
    } else el('circle', { cx, cy, r: 2.2, class: 'hit' }, pts);
    dots.push(i);
  }
  if (ahead) {
    // the range for the next 21 trading days, drawn past the last date
    const ax = f.w - f.m.r + 46, g = el('g', { class: 'ahead' }, f.svg);
    el('line', { x1: f.w - f.m.r + 6, x2: f.w - f.m.r + 6, y1: f.m.t, y2: f.h - f.m.b, class: 'today' }, g);
    el('rect', { x: ax - 12, width: 24, y: y(ahead.thi), height: y(ahead.tlo) - y(ahead.thi), class: 'ahead-ref' }, g);
    el('rect', { x: ax - 7, width: 14, y: y(ahead.hi), height: y(ahead.lo) - y(ahead.hi), class: 'ahead-glow' }, g);
    el('rect', { x: ax - 7, width: 14, y: y(ahead.hi), height: y(ahead.lo) - y(ahead.hi), class: 'ahead-main' }, g);
    el('text', { x: ax + 20, y: y(ahead.hi) + 4, class: 'ahead-lab' }, g).textContent = aheadFmt(ahead.hi);
    el('text', { x: ax + 20, y: y(ahead.lo) + 4, class: 'ahead-lab' }, g).textContent = aheadFmt(ahead.lo);
    el('text', { x: ax, y: f.h - f.m.b + 18, 'text-anchor': 'middle', class: 'axis' }, g).textContent = 'next 21 days';
  }
  // hover crosshair
  const cross = el('line', { y1: f.m.t, y2: f.h - f.m.b, class: 'cross', opacity: 0 }, f.svg);
  const hit = el('rect', { x: f.m.l, y: f.m.t, width: f.iw, height: f.ih, fill: 'transparent' }, f.svg);
  hit.addEventListener('mousemove', (evt) => {
    const r = f.svg.getBoundingClientRect(), px = ((evt.clientX - r.left) / r.width) * f.w;
    const yr = x.inv(px);
    let best = dots[0], bd = Infinity;
    for (const i of dots) { const d = Math.abs(yearOf(s.dates[i]) - yr); if (d < bd) { bd = d; best = i; } }
    const cx = x(yearOf(s.dates[best]));
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('opacity', 1);
    const R = s.R[best];
    const inR = R >= s.lo[refId][best] && R <= s.hi[refId][best], inM = R >= s.lo[mainId][best] && R <= s.hi[mainId][best];
    showTip(`<b>${fmtDate(s.dates[best])}</b><div class="tip-sub">next 21 trading days</div>
      <div class="tip-row"><span>Actual</span><b>${spct(R)}</b></div>
      <div class="tip-row"><span>${mainName}</span><span>${spct(s.lo[mainId][best])} … ${spct(s.hi[mainId][best])} ${inM ? '' : '<em>missed</em>'}</span></div>
      <div class="tip-row"><span>${refName}</span><span>${spct(s.lo[refId][best])} … ${spct(s.hi[refId][best])} ${inR ? '' : '<em>missed</em>'}</span></div>`, evt);
    onHoverDate && onHoverDate(s.dates[best]);
  });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('opacity', 0); hideTip(); });
}

/** Multi-line chart with shared x (dates) and optional log y. series: [{name, ys, cls}] */
export function lineChart(host, dates, series, { h = 260, logY = false, yFmt = (v) => v, label = '', from, to, stride = 3, yTicks } = {}) {
  const f = frame(host, { h, label });
  const idx = []; for (let i = 0; i < dates.length; i += stride) if ((!from || dates[i] >= from) && (!to || dates[i] <= to)) idx.push(i);
  const xs = idx.map((i) => yearOf(dates[i]));
  const tr = logY ? Math.log : (v) => v, un = logY ? Math.exp : (v) => v;
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const i of idx) { const v = s.ys[i]; if (Number.isFinite(v) && (!logY || v > 0)) { lo = Math.min(lo, tr(v)); hi = Math.max(hi, tr(v)); } }
  const pad = (hi - lo) * 0.05; lo -= pad; hi += pad;
  const x = lin(xs[0], xs[xs.length - 1], f.m.l, f.w - f.m.r), y = lin(lo, hi, f.h - f.m.b, f.m.t);
  let ticks = yTicks;
  if (!ticks) {
    if (logY) { const cands = [0.02, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]; ticks = cands.filter((v) => tr(v) >= lo && tr(v) <= hi); }
    else ticks = niceTicks(lo, hi, 5);
  }
  axes(f.svg, x, (v) => y(tr(v)), f, { xTicks: niceTicks(xs[0], xs[xs.length - 1], 8).filter(Number.isInteger), yTicks: ticks, yFmt, zero: !logY });
  for (const s of series) {
    const d = pathOf(xs, idx.map((i) => tr(s.ys[i])), x, y);
    if (s.glow) el('path', { d, class: `ln ln-glow ${s.cls}` }, f.svg);
    el('path', { d, class: `ln ${s.cls}` }, f.svg);
  }
  const cross = el('line', { y1: f.m.t, y2: f.h - f.m.b, class: 'cross', opacity: 0 }, f.svg);
  const hit = el('rect', { x: f.m.l, y: f.m.t, width: f.iw, height: f.ih, fill: 'transparent' }, f.svg);
  hit.addEventListener('mousemove', (evt) => {
    const r = f.svg.getBoundingClientRect(), px = ((evt.clientX - r.left) / r.width) * f.w;
    const k = Math.max(0, Math.min(idx.length - 1, Math.round(((px - f.m.l) / f.iw) * (idx.length - 1))));
    const i = idx[k];
    cross.setAttribute('x1', x(xs[k])); cross.setAttribute('x2', x(xs[k])); cross.setAttribute('opacity', 1);
    showTip(`<b>${fmtDate(dates[i])}</b>${series.map((s) => `<div class="tip-row"><span><i class="sw ${s.cls}"></i>${s.name}</span><b>${yFmt(s.ys[i])}</b></div>`).join('')}`, evt);
  });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('opacity', 0); hideTip(); });
}

/** Reliability: delivered minus promised coverage at each nominal level (0 = perfectly calibrated). */
export function reliabilityChart(host, rows, series) {
  const f = frame(host, { h: 300, m: { t: 16, r: 16, b: 40, l: 58 }, label: 'Delivered minus promised coverage' });
  const gaps = rows.flatMap((r) => series.map((s) => r[s.id] - r.nominal));
  const lo = Math.min(-0.04, ...gaps) - 0.01, hi = Math.max(0.02, ...gaps) + 0.01;
  const xs = rows.map((r) => r.nominal);
  const x = lin(0, xs.length - 1, f.m.l + 20, f.w - f.m.r - 20), y = lin(lo, hi, f.h - f.m.b, f.m.t);
  const yt = niceTicks(lo, hi, 6);
  axes(f.svg, (v) => x(v), y, f, { xTicks: [], yTicks: yt, yFmt: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))} pts`, zero: true });
  xs.forEach((v, i) => { el('text', { x: x(i), y: f.h - f.m.b + 18, 'text-anchor': 'middle', class: 'axis' }, f.svg).textContent = pct(v, 0); });
  el('text', { x: f.m.l + f.iw / 2, y: f.h - 4, 'text-anchor': 'middle', class: 'axis-title' }, f.svg).textContent = 'promised coverage';
  el('text', { x: f.w - f.m.r, y: y(0) - 14, 'text-anchor': 'end', class: 'axis-title' }, f.svg).textContent = 'perfectly calibrated';
  for (const s of series) {
    el('path', { d: pathOf(xs.map((_, i) => i), rows.map((r) => r[s.id] - r.nominal), x, y), class: `ln ${s.cls}` }, f.svg);
    rows.forEach((r, i) => {
      const c = el('circle', { cx: x(i), cy: y(r[s.id] - r.nominal), r: 4.5, class: `dot ${s.cls}` }, f.svg);
      c.addEventListener('mousemove', (evt) => showTip(`<b>${s.name}</b><div class="tip-row"><span>Promised</span><b>${pct(r.nominal, 0)}</b></div><div class="tip-row"><span>Delivered</span><b>${pct(r[s.id])}</b></div>`, evt));
      c.addEventListener('mouseleave', hideTip);
    });
  }
}

/** Horizontal coverage bars against a nominal line. rows: [{name, v, emph}] */
export function coverageBars(host, rows, nominal, { label = '', rowH = 30, barH = 16 } = {}) {
  // on narrow screens each row's label sits above its bar instead of beside it
  const narrow = host.clientWidth < 520, lift = narrow ? 18 : 0;
  if (narrow) rowH = barH + 8;
  const ys = []; let acc = 0;
  rows.forEach((r, k) => { if (narrow && r.name && k) acc += lift; ys.push(acc + k * rowH); });
  const f = frame(host, { h: rows.length * rowH + acc + 34 + lift, m: { t: 8 + lift, r: 56, b: 26, l: narrow ? 4 : 190 }, label });
  const x = lin(0.2, 1, f.m.l, f.w - f.m.r);
  for (const v of [0.2, 0.4, 0.6, 0.8, 1]) {
    el('line', { x1: x(v), x2: x(v), y1: f.m.t, y2: f.h - f.m.b, class: 'grid' }, f.svg);
    if (Math.abs(x(v) - x(nominal)) > 44) el('text', { x: x(v), y: f.h - 8, 'text-anchor': 'middle', class: 'axis' }, f.svg).textContent = pct(v, 0);
  }
  rows.forEach((r, k) => {
    const yy = f.m.t + ys[k] + 6;
    if (narrow) el('text', { x: f.m.l, y: yy - 5, class: 'rowlab' }, f.svg).textContent = r.name;
    else el('text', { x: f.m.l - 10, y: yy + barH / 2 + 4, 'text-anchor': 'end', class: 'rowlab' }, f.svg).textContent = r.name;
    if (!Number.isFinite(r.v)) return;
    const bar = el('rect', { x: x(0.2), y: yy, width: Math.max(x(Math.max(0.2, r.v)) - x(0.2), 1), height: barH, class: `cbar ${r.cls || ''}` }, f.svg);
    // value sits in its own gutter right of the 100% line, so it never meets the promise line
    el('text', { x: f.w - 4, y: yy + barH / 2 + 4, 'text-anchor': 'end', class: `val ${r.v < nominal - 0.05 ? 'val-low' : ''}` }, f.svg).textContent = pct(r.v, 0);
    bar.addEventListener('mousemove', (evt) => showTip(`<b>${r.name}</b><div class="tip-row"><span>Delivered</span><b>${pct(r.v, 1)}</b></div><div class="tip-row"><span>Promised</span><b>${pct(nominal, 0)}</b></div>${r.n ? `<div class="tip-sub">${r.n.toLocaleString()} daily forecasts</div>` : ''}`, evt));
    bar.addEventListener('mouseleave', hideTip);
  });
 el('line', { x1: x(nominal), x2: x(nominal), y1: f.m.t - 4, y2: f.h - f.m.b, class: 'nominal' }, f.svg);
  el('text', { x: x(nominal), y: f.h - 8, 'text-anchor': 'middle', class: 'axis nominal-lab' }, f.svg).textContent = `promised ${pct(nominal, 0)}`;
}

/** Per-year miss-rate strip for two methods (heat cells). */
export function missStrip(host, s, ids, names, from = 19740101) {
  const years = new Map();
  for (let i = 0; i < s.dates.length; i++) {
    const d = s.dates[i]; if (d < from || !Number.isFinite(s.R[i])) continue;
    const yr = Math.floor(d / 10000);
    if (!years.has(yr)) years.set(yr, ids.map(() => [0, 0]));
    const row = years.get(yr);
    ids.forEach((id, k) => { if (Number.isFinite(s.lo[id][i])) { row[k][1]++; if (s.R[i] < s.lo[id][i] || s.R[i] > s.hi[id][i]) row[k][0]++; } });
  }
  const ys = [...years.keys()];
  const f = frame(host, { h: 40 + ids.length * 26, m: { t: 6, r: 12, b: 26, l: 120 }, label: 'Share of days the range missed, by year' });
  const cw = f.iw / ys.length;
  ids.forEach((id, k) => {
    el('text', { x: f.m.l - 10, y: f.m.t + k * 26 + 16, 'text-anchor': 'end', class: 'rowlab' }, f.svg).textContent = names[k];
    ys.forEach((yr, j) => {
      const [m, n] = years.get(yr)[k]; const rate = n ? m / n : 0;
      const c = el('rect', { x: f.m.l + j * cw + 0.5, y: f.m.t + k * 26, width: Math.max(cw - 1, 1), height: 22, rx: 2, class: 'cell', style: `fill: var(--heat-${Math.min(6, Math.floor(rate / 0.08))})` }, f.svg);
      c.addEventListener('mousemove', (evt) => showTip(`<b>${yr}</b><div class="tip-row"><span>${names[k]}</span><b>${pct(rate, 0)} missed</b></div><div class="tip-sub">promised: about 10%</div>`, evt));
      c.addEventListener('mouseleave', hideTip);
    });
  });
  ys.forEach((yr, j) => { if (yr % 10 === 0) el('text', { x: f.m.l + j * cw + cw / 2, y: f.h - 8, 'text-anchor': 'middle', class: 'axis' }, f.svg).textContent = yr; });
}

/** Dots for each non-overlapping period's return against a fixed range. */
export function outcomeChart(host, outcomes, lo, hi, { h = 260 } = {}) {
  const f = frame(host, { h, label: 'Each period against the fixed range' });
  const xs = outcomes.map((o) => yearOf(o.d)), ys = outcomes.map((o) => o.R);
  let a = Math.min(lo, ...ys), b = Math.max(hi, ...ys); const p = (b - a) * 0.06; a -= p; b += p;
  const x = lin(xs[0], xs[xs.length - 1], f.m.l, f.w - f.m.r), y = lin(a, b, f.h - f.m.b, f.m.t);
  axes(f.svg, x, y, f, { xTicks: niceTicks(xs[0], xs[xs.length - 1], 7).filter(Number.isInteger), yTicks: niceTicks(a, b, 6), yFmt: (v) => spct(v, 0), zero: true });
  el('rect', { x: f.m.l, width: f.iw, y: y(hi), height: y(lo) - y(hi), class: 'band-ref' }, f.svg);
  for (const v of [lo, hi]) el('line', { x1: f.m.l, x2: f.w - f.m.r, y1: y(v), y2: y(v), class: 'edge-ref' }, f.svg);
  outcomes.forEach((o, i) => {
    const cx = x(xs[i]), cy = y(o.R);
    let mark;
    if (o.miss) { el('circle', { cx, cy, r: 9, class: 'halo' }, f.svg); const k = 3.6; mark = el('path', { d: `M${cx - k},${cy - k}L${cx + k},${cy + k}M${cx - k},${cy + k}L${cx + k},${cy - k}`, class: 'miss-both' }, f.svg); }
    else mark = el('circle', { cx, cy, r: 2.6, class: 'hit' }, f.svg);
    const hitc = el('circle', { cx, cy, r: 8, fill: 'transparent' }, f.svg);
    hitc.addEventListener('mousemove', (evt) => showTip(`<b>From ${fmtDate(o.d)}</b><div class="tip-row"><span>Return</span><b>${spct(o.R)}</b></div><div class="tip-sub">${o.miss ? 'outside the range' : 'inside the range'}</div>`, evt));
    hitc.addEventListener('mouseleave', hideTip);
  });
}

export function sparkline(host, ys) {
  host.innerHTML = '';
  const w = 220, h = 40, lo = Math.min(...ys), hi = Math.max(...ys);
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: '100%', height: h, 'aria-hidden': 'true' }, host);
  const x = lin(0, ys.length - 1, 2, w - 2), y = lin(lo, hi, h - 3, 3);
  el('path', { d: ys.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(''), class: 'ln s-main' }, svg);
}

export { showTip, hideTip, lin, niceTicks, frame };
