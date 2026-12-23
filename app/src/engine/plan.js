// Savings planner. Plain historical replay, no model: for every trading day in the data,
// what happened to money put into a mix and left alone for h trading days.
// Overlapping start dates are used for the rates; the count of non-overlapping periods is
// reported next to them because that is how much independent evidence there really is.
import { CRISES, portfolioReturns } from './run.js';

export const HORIZONS = [
  { h: 126, name: '6 months' }, { h: 252, name: '1 year' }, { h: 504, name: '2 years' },
  { h: 756, name: '3 years' }, { h: 1260, name: '5 years' }, { h: 2520, name: '10 years' },
];

// The mixes the planner compares. Same weights as the presets, plain names.
export const PLAN_MIXES = [
  { id: 'cash', name: 'Cash', sub: 'US Treasury bills', w: { CASH: 1 } },
  { id: 'bonds', name: 'Bonds', sub: '10-year US Treasuries', w: { BOND10: 1 } },
  { id: 'cons', name: 'Cautious', sub: '30% stocks, 60% bonds, 10% cash', w: { MKT: 0.3, BOND10: 0.6, CASH: 0.1 } },
  { id: 's6040', name: 'Balanced', sub: '60% stocks, 40% bonds', w: { MKT: 0.6, BOND10: 0.4 } },
  { id: 'us100', name: 'All stocks', sub: 'the whole US stock market', w: { MKT: 1 } },
];

function cumLog(r) {
  const c = new Float64Array(r.length + 1);
  for (let i = 0; i < r.length; i++) c[i + 1] = c[i] + Math.log1p(r[i]);
  return c;
}

const quant = (sorted, u) => {
  const p = u * (sorted.length - 1), i = Math.floor(p), f = p - i;
  return i + 1 < sorted.length ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[i];
};

/**
 * Outcomes of holding for h trading days, from every start date.
 * r: daily simple returns; dates: yyyymmdd ints; recession: 0/1 per day (optional).
 * Returns rates over all starts plus a 101-point quantile curve for drawing.
 */
export function horizonOutcomes(r, dates, h, recession) {
  const N = r.length;
  if (N <= h) throw new Error(`Needs more than ${h} days of history.`);
  const c = cumLog(r), out = new Float64Array(N - h);
  let loss = 0, loss10 = 0, loss20 = 0, worst = 0, best = 0, recN = 0, recLoss = 0;
  for (let t = 0; t < N - h; t++) {
    // invest at the close of day t, hold through day t+h
    const R = Math.expm1(c[t + h + 1] - c[t + 1]);
    out[t] = R;
    if (R < 0) loss++; if (R < -0.1) loss10++; if (R < -0.2) loss20++;
    if (R < out[worst]) worst = t; if (R > out[best]) best = t;
    if (recession && recession[t] === 1) { recN++; if (R < 0) recLoss++; }
  }
  const n = out.length, sorted = Float64Array.from(out).sort();
  const q = Array.from({ length: 101 }, (_, k) => quant(sorted, k / 100));
  return {
    h, n, nonOverlap: Math.floor(n / h),
    from: dates[0], to: dates[n - 1],
    pLoss: loss / n, pLoss10: loss10 / n, pLoss20: loss20 / n,
    recessionPLoss: recN ? recLoss / recN : NaN, recessionN: recN,
    median: quant(sorted, 0.5), p5: quant(sorted, 0.05), p95: quant(sorted, 0.95),
    worst: { R: out[worst], date: dates[worst] }, best: { R: out[best], date: dates[best] },
    q,
  };
}

/**
 * Live through a crisis: invest at the close before the crisis window opens, then follow the
 * money until it is back to where it started (or the data ends).
 */
export function crisisReplay(r, dates, crises = CRISES) {
  const res = [];
  for (const c of crises) {
    let s = dates.findIndex((d) => d >= c.from);
    if (s < 1) continue;
    s -= 1; // invest at the close before the window opens
    // the low point is the lowest value inside the crisis window (windows are fixed in run.js, not chosen here)
    let w = 1, trough = 1, tIdx = s, end = s;
    for (let t = s + 1; t < r.length && dates[t] <= c.to; t++) { w *= 1 + r[t]; end = t; if (w < trough) { trough = w; tIdx = t; } }
    // then follow the money from the low point until it is back to where it started
    let rec = trough >= 1 ? tIdx : -1;
    w = trough;
    if (rec < 0) for (let t = tIdx + 1; t < r.length; t++) { w *= 1 + r[t]; if (w >= 1) { rec = t; break; } }
    // the path drawn on the page: every 5th day from the start to the later of window end and recovery
    const stop = Math.min(r.length - 1, Math.max(end, rec < 0 ? r.length - 1 : rec));
    const path = [1];
    w = 1; for (let t = s + 1; t <= stop; t++) { w *= 1 + r[t]; if ((t - s) % 5 === 0 || t === stop) path.push(+w.toFixed(5)); }
    res.push({
      id: c.id, name: c.name, start: dates[s], end: c.to,
      trough: trough - 1, troughDate: dates[tIdx], daysToTrough: tIdx - s,
      neverDown: trough >= 1, recovered: rec >= 0,
      recoverDate: rec >= 0 ? dates[rec] : null,
      daysToRecover: rec >= 0 ? rec - s : r.length - 1 - s, // if not recovered: days so far
      path,
    });
  }
  return res;
}

/**
 * Daily price level from monthly CPI. Each monthly value is taken as the level at mid-month
 * (day 15) and days in between are interpolated log-linearly; days past the last month stay flat.
 * cpi: { start: 'YYYY-MM', values: [...] }
 */
export function dailyCpi(dates, cpi) {
  const [y0, m0] = cpi.start.split('-').map(Number);
  const mid = (k) => { const y = y0 + Math.floor((m0 - 1 + k) / 12), mo = ((m0 - 1 + k) % 12) + 1; return y * 372 + (mo - 1) * 31 + 14; };
  const dayNum = (d) => Math.floor(d / 10000) * 372 + (Math.floor(d / 100) % 100 - 1) * 31 + (d % 100) - 1;
  const v = cpi.values, out = new Float64Array(dates.length);
  let k = 0;
  for (let i = 0; i < dates.length; i++) {
    const x = dayNum(dates[i]);
    while (k + 1 < v.length && mid(k + 1) <= x) k++;
    if (x <= mid(0)) out[i] = v[0];
    else if (k + 1 >= v.length) out[i] = v[v.length - 1];
    else { const f = (x - mid(k)) / (mid(k + 1) - mid(k)); out[i] = v[k] * Math.pow(v[k + 1] / v[k], f); }
  }
  return out;
}

/** Turn daily simple returns into returns after inflation, given a daily price level. */
export function realReturns(r, level) {
  const out = new Float64Array(r.length);
  out[0] = r[0];
  for (let t = 1; t < r.length; t++) out[t] = (1 + r[t]) * level[t - 1] / level[t] - 1;
  return out;
}

/** Everything the planner page needs for a list of mixes, from the public market panel. */
export function planStudy(m, mixes, h, { level } = {}) {
  return mixes.map((mx) => {
    let r = portfolioReturns(m, mx.w);
    if (level) r = realReturns(r, level);
    return { id: mx.id, name: mx.name, sub: mx.sub, w: mx.w, out: horizonOutcomes(r, m.dates, h, m.macro.recession), crises: crisisReplay(r, m.dates) };
  });
}
