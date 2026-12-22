// Orchestrates one full analysis for a portfolio. Used by the browser worker and the Node CLI.
import { H, marketFeatures, forwardReturn } from './features.js';
import { MODELS, runModels, yearStarts } from './models.js';
import { METHODS, buildIntervals, intervalScore } from './intervals.js';
import { dieboldMariano, holm, kupiec, christoffersen, ols, mean, normPpf } from './stats.js';
import { volTarget } from './backtest.js';

export const INTERVAL_EVAL_YEAR = 1974;
export const HOLDOUT_YEAR = 1990;

export const CRISES = [
  { id: 'oil', name: '1973-74 bear market', from: 19730101, to: 19741231 },
  { id: 'crash87', name: 'Black Monday', from: 19870901, to: 19871231 },
  { id: 'dotcom', name: 'Dot-com bust', from: 20000301, to: 20021031 },
  { id: 'gfc', name: 'Global financial crisis', from: 20071001, to: 20090331 },
  { id: 'covid', name: 'COVID crash', from: 20200201, to: 20200430 },
  { id: 'rates22', name: '2022 rate shock', from: 20220101, to: 20221031 },
];

export function prepareMarket(raw) {
  const R = {};
  for (const [k, v] of Object.entries(raw.returns)) R[k] = Float64Array.from(v);
  const m = { ...raw, R };
  m.mf = marketFeatures(m);
  m.starts = yearStarts(raw.dates);
  return m;
}

export function portfolioReturns(m, w) {
  const r = new Float64Array(m.meta.n);
  for (const [k, x] of Object.entries(w)) if (x) { const a = m.R[k]; for (let i = 0; i < r.length; i++) r[i] += x * a[i]; }
  return r;
}

const qlike = (s, y) => { const q = (y * y) / (s * s); return q - Math.log(q) - 1; };

function forecastEval(sigma, y, from, to) {
  const out = {};
  const losses = {};
  for (const m of MODELS) {
    const s = sigma[m.id];
    const ql = [], se = [], xs = [], ys = [];
    for (let t = from; t <= to; t++) {
      ql.push(qlike(s[t], y[t]));
      const ls = Math.log(s[t]), ly = Math.log(y[t]);
      se.push((ls - ly) ** 2); xs.push([1, ls]); ys.push(ly);
    }
    const b = ols(xs, ys);
    let sst = 0, sse = 0; const my = mean(ys);
    ys.forEach((v, i) => { const e = v - (b[0] + b[1] * xs[i][1]); sse += e * e; sst += (v - my) ** 2; });
    losses[m.id] = ql;
    out[m.id] = { qlike: mean(ql), rmseLog: Math.sqrt(mean(se)), mzR2: 1 - sse / sst, mzSlope: b[1], mzIntercept: b[0] };
  }
  // DM tests vs trailing-1y baseline and vs EWMA, Holm-adjusted within each family
  for (const base of ['hist', 'ewma']) {
    const others = MODELS.filter((m) => m.id !== base && !(base === 'ewma' && m.id === 'hist'));
    const res = others.map((m) => dieboldMariano(losses[m.id], losses[base], H));
    const adj = holm(res.map((r) => r.p));
    others.forEach((m, i) => { out[m.id][`dm_${base}`] = { ...res[i], pHolm: adj[i] }; });
  }
  return out;
}

function coverageStats(lo, hi, R, alpha, idx) {
  let n = 0, miss = 0, low = 0, high = 0, width = 0, score = 0;
  for (const t of idx) {
    if (!Number.isFinite(lo[t]) || !Number.isFinite(R[t])) continue;
    n++; width += hi[t] - lo[t]; score += intervalScore(lo[t], hi[t], R[t], alpha);
    if (R[t] < lo[t]) { miss++; low++; } else if (R[t] > hi[t]) { miss++; high++; }
  }
  return { n, coverage: n ? 1 - miss / n : NaN, missLow: n ? low / n : NaN, missHigh: n ? high / n : NaN, width: width / n, score: score / n };
}

// Evaluation calendar. The built-in panel uses fixed years (1972 / 1974 / 1990). An uploaded series
// gets the earliest years its own history allows: 1 year of feature warm-up + 1 year of model fitting,
// then 1 more year so the conformal calibration set has 250+ resolved outcomes.
export function calendarFor(m) {
  if (!m.custom) return { evalStart: 1972, intervalStart: INTERVAL_EVAL_YEAR, holdout: HOLDOUT_YEAR };
  const years = m.starts.map((s) => s.year);
  const need = m.starts.find((s) => s.index >= 2 * 252);
  if (!need) return null;
  const evalStart = need.year;
  const intervalStart = evalStart + 2;
  if (!years.includes(intervalStart) || years[years.length - 1] < intervalStart + 1) return null;
  const holdout = years.includes(HOLDOUT_YEAR) && HOLDOUT_YEAR > evalStart ? HOLDOUT_YEAR : evalStart;
  return { evalStart, intervalStart, holdout };
}

export function analyze(m, gbm, weights, opts = {}) {
  const alpha = opts.alpha ?? 0.1;
  const modelId = opts.model ?? 'ens';
  const cal = calendarFor(m);
  if (!cal) throw new Error('Not enough history: Isobar needs at least about 4 years of daily returns.');
  const r = m.custom ? m.R.USER : portfolioReturns(m, weights);
  const N = r.length, dates = m.dates;
  const mr = runModels(r, m.mf, dates, gbm, cal.evalStart);
  const { sigma, y, T0 } = mr;
  const R = forwardReturn(r);
  // expanding long-run stats (what a fact sheet would quote), known at t
  const longVol = new Float64Array(N), longMean = new Float64Array(N);
  let s1 = 0, s2 = 0;
  for (let t = 0; t < N; t++) {
    s1 += r[t]; s2 += r[t] * r[t];
    const n = t + 1; longMean[t] = s1 / n;
    longVol[t] = n > 1 ? Math.sqrt(Math.max((s2 - s1 * s1 / n) / (n - 1), 0) * 252) : NaN;
  }
  const lastEval = N - 1 - H;
  const forecast = forecastEval(sigma, y, T0, lastEval);
  // 1990+ is the untouched holdout for the revised boosted-trees model (selected on 1972-1989)
  const TH = m.starts.find((s) => s.year === cal.holdout).index;
  const forecastHoldout = forecastEval(sigma, y, TH, lastEval);

  const { intervals, alphaPath } = buildIntervals({ R, sigma: sigma[modelId], rv252: sigma.hist, longVol, longMean, start: T0, alpha });
  const I0 = m.starts.find((s) => s.year === cal.intervalStart).index;
  const all = []; for (let t = I0; t <= lastEval; t++) all.push(t);
  const nonOverlap = all.filter((t) => (t - I0) % H === 0);
  const mktRv = m.mf[0];
  const sortedMv = Float64Array.from(all.map((t) => mktRv[t])).sort();
  const hiVolCut = sortedMv[Math.floor(0.9 * sortedMv.length)];
  const groups = {
    all,
    recession: all.filter((t) => m.macro.recession[t] === 1),
    expansion: all.filter((t) => m.macro.recession[t] !== 1),
    highVol: all.filter((t) => mktRv[t] >= hiVolCut),
  };
  for (let d = 1960; d <= 2020; d += 10) groups[`d${d}`] = all.filter((t) => Math.floor(dates[t] / 100000) * 10 === d);
  for (const c of CRISES) groups[c.id] = all.filter((t) => dates[t] >= c.from && dates[t] <= c.to);

  const coverage = {};
  for (const meth of METHODS) {
    const { lo, hi } = intervals[meth.id];
    const g = {};
    for (const [k, idx] of Object.entries(groups)) g[k] = coverageStats(lo, hi, R, alpha, idx);
    const hits = nonOverlap.filter((t) => Number.isFinite(lo[t])).map((t) => (R[t] < lo[t] || R[t] > hi[t] ? 1 : 0));
    const x = hits.reduce((a, b) => a + b, 0);
    g.kupiec = kupiec(x, hits.length, alpha);
    g.christoffersen = christoffersen(hits);
    g.nonOverlapN = hits.length;
    // worst miss in units of the interval half-width
    let worst = null;
    for (const t of all) {
      if (!Number.isFinite(lo[t])) continue;
      const half = (hi[t] - lo[t]) / 2;
      const ex = R[t] < lo[t] ? (lo[t] - R[t]) / half : R[t] > hi[t] ? (R[t] - hi[t]) / half : 0;
      if (!worst || ex > worst.excess) worst = { t, date: dates[t], excess: ex, R: R[t], lo: lo[t], hi: hi[t] };
    }
    g.worst = worst;
    coverage[meth.id] = g;
  }

  // reliability: coverage at several nominal levels for textbook vs ACI (non-overlapping sample)
  const reliability = [];
  for (const nom of [0.5, 0.68, 0.8, 0.9, 0.95, 0.99]) {
    const a = 1 - nom;
    const iv = buildIntervals({ R, sigma: sigma[modelId], rv252: sigma.hist, longVol, longMean, start: T0, alpha: a }).intervals;
    const row = { nominal: nom };
    for (const id of ['textbook', 'normalModel', 'conformal', 'aci']) row[id] = coverageStats(iv[id].lo, iv[id].hi, R, a, all).coverage;
    reliability.push(row);
  }

  // live forecast for the most recent day in the data
  const tLast = N - 1;
  const now = {
    date: dates[tLast],
    sigma: Object.fromEntries(MODELS.map((x) => [x.id, sigma[x.id][tLast]])),
    intervals: Object.fromEntries(METHODS.map((x) => [x.id, [intervals[x.id].lo[tLast], intervals[x.id].hi[tLast]]])),
    aciAlpha: alphaPath[tLast],
    longVol: longVol[tLast],
  };

  const backtest = volTarget({ r, rf: m.R.CASH, sigma: sigma[modelId], longVol: longVol.map((v) => v / Math.sqrt(252)), dates, start: T0, end: N - 1, opts: opts.bt, trialSRs: opts.trialSRs });

  // compact series for charts (every trading day from I0; charts subsample themselves)
  const series = { dates: [], R: [], lo: {}, hi: {}, sigma: {}, y: [], alpha: [] };
  for (const meth of METHODS) { series.lo[meth.id] = []; series.hi[meth.id] = []; }
  for (const md of MODELS) series.sigma[md.id] = [];
  for (let t = I0; t < N; t++) {
    series.dates.push(dates[t]); series.R.push(R[t]); series.y.push(y[t]); series.alpha.push(alphaPath[t]);
    for (const meth of METHODS) { series.lo[meth.id].push(intervals[meth.id].lo[t]); series.hi[meth.id].push(intervals[meth.id].hi[t]); }
    for (const md of MODELS) series.sigma[md.id].push(sigma[md.id][t]);
  }

  return {
    weights, alpha, modelId, zNormal: normPpf(1 - alpha / 2),
    calendar: cal, custom: !!m.custom,
    period: { forecastFrom: dates[T0], intervalFrom: dates[I0], to: dates[lastEval], targetTo: dates[N - 1], n: all.length, nonOverlap: nonOverlap.length },
    forecast, forecastHoldout, coverage, reliability, now, backtest, series,
    fits: mr.fits,
  };
}

// Builds an analysis "market" on the calendar of an uploaded series. Market-wide features
// (market volatility, stock-bond correlation, rates) and T-bill returns are taken from the
// public panel as of the latest panel date on or before each upload date. Upload dates after the
// panel ends reuse the last panel values; the app warns when that gap is long.
export function customMarket(panel, series) {
  const { dates, returns } = series;
  const N = dates.length, pd = panel.dates;
  const map = new Int32Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    while (j + 1 < pd.length && pd[j + 1] <= dates[i]) j++;
    map[i] = pd[j] <= dates[i] ? j : -1;
  }
  if (map[0] < 0) throw new Error('Uploaded data starts before July 1962, the start of the public panel.');
  const mf = panel.mf.map((col) => Float64Array.from(map, (k) => col[k]));
  const rfDaily = Float64Array.from(map, (k) => panel.R.CASH[k]);
  // T-bill return per upload period: if the upload skips panel days, accumulate them
  const CASH = new Float64Array(N);
  for (let i = 1; i < N; i++) {
    let g = 1;
    for (let k = map[i - 1] + 1; k <= map[i]; k++) g *= 1 + panel.R.CASH[k];
    CASH[i] = map[i] > map[i - 1] ? g - 1 : rfDaily[i];
  }
  const lastPanel = pd[pd.length - 1];
  const beyond = dates.filter((d) => d > lastPanel).length;
  return {
    custom: true, name: series.name, dates, R: { USER: Float64Array.from(returns), CASH }, mf,
    macro: { recession: Array.from(map, (k) => panel.macro.recession[k]) },
    starts: yearStarts(dates), meta: { n: N, start: dates[0], end: dates[N - 1], beyondPanel: beyond, panelEnd: lastPanel },
  };
}

// Audit a fixed range someone was shown ("in a typical year this mix moves between lo and hi"):
// how often did the h-day return over history land outside it, and when?
export function auditRange(m, weights, { lo, hi, h, promised }) {
  const r = m.custom ? m.R.USER : portfolioReturns(m, weights);
  const N = r.length, dates = m.dates;
  const lr = r.map((v) => Math.log1p(v));
  const cum = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) cum[i + 1] = cum[i] + lr[i];
  const fwd = (t) => Math.expm1(cum[t + h + 1] - cum[t + 1]); // return over t+1..t+h
  const start = Math.min(252, Math.floor(N / 4)); // skip the first year so every date has a full "since inception" history
  let n = 0, below = 0, above = 0, recN = 0, recMiss = 0;
  const byDecade = new Map(), outcomes = [];
  let streak = 0, worstStreak = { len: 0, from: null, to: null }, curFrom = null;
  let worst = null;
  for (let t = start; t + h < N; t++) {
    const R = fwd(t);
    const miss = R < lo ? -1 : R > hi ? 1 : 0;
    n++; if (miss < 0) below++; if (miss > 0) above++;
    if (m.macro.recession[t] === 1) { recN++; if (miss) recMiss++; }
    const dec = Math.floor(dates[t] / 100000) * 10;
    const d = byDecade.get(dec) || [0, 0]; d[0]++; if (miss) d[1]++; byDecade.set(dec, d);
    if (miss < 0) { if (!streak) curFrom = dates[t]; streak++; if (streak > worstStreak.len) worstStreak = { len: streak, from: curFrom, to: dates[t] }; } else streak = 0;
    if (!worst || R < worst.R) worst = { R, date: dates[t] };
    if ((t - start) % h === 0) outcomes.push({ d: dates[t], R, miss });
  }
  const nonOverlap = outcomes.length, nonMiss = outcomes.filter((o) => o.miss).length;
  return {
    lo, hi, h, promised, n,
    missRate: (below + above) / n, belowRate: below / n, aboveRate: above / n,
    recessionMissRate: recN ? recMiss / recN : NaN, recessionN: recN,
    kupiec: kupiec(nonMiss, nonOverlap, 1 - promised), nonOverlap,
    byDecade: [...byDecade.entries()].map(([dec, [k, x]]) => ({ dec, n: k, rate: x / k })),
    worstStreak, worst, outcomes,
    from: dates[start], to: dates[N - 1 - h],
  };
}
