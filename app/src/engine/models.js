// Volatility forecasting models. Every forecast at day t uses only r[0..t];
// model parameters are re-estimated on a fixed schedule using data through the previous day.
import { H, WARMUP, portfolioFeatures, targetRV } from './features.js';
import { ols } from './stats.js';

export const MODELS = [
  { id: 'hist', name: 'Trailing 1-year vol', short: 'Trailing 1y', kind: 'baseline' },
  { id: 'ewma', name: 'RiskMetrics EWMA (λ = 0.94)', short: 'EWMA', kind: 'baseline' },
  { id: 'garch', name: 'GARCH(1,1), 10-year rolling fit', short: 'GARCH', kind: 'econometric' },
  { id: 'har', name: 'HAR (5/22/66-day components)', short: 'HAR', kind: 'econometric' },
  { id: 'gbm', name: 'Gradient-boosted trees, pooled', short: 'Boosted trees', kind: 'ml' },
  { id: 'ens', name: 'Equal-weight combination (HAR, GARCH, trees)', short: 'Combination', kind: 'ml' },
];

export const EVAL_START_YEAR = 1972;
const GARCH_WINDOW = 2520;

export function yearStarts(dates) {
  const out = [];
  let prev = 0;
  dates.forEach((d, i) => { const y = Math.floor(d / 10000); if (y !== prev) { out.push({ year: y, index: i }); prev = y; } });
  return out;
}

// ---------------- GARCH(1,1) with variance targeting, Gaussian QMLE -----------------
function garchParams(u) {
  const ea = Math.exp(u[0]), eb = Math.exp(u[1]), d = 1 + ea + eb;
  return [ea / d, eb / d];
}
function garchNegLL(u, r, s, e, vbar) {
  const [a, b] = garchParams(u);
  const w = vbar * (1 - a - b);
  let h = vbar, nll = 0;
  for (let t = s; t < e; t++) {
    nll += Math.log(h) + (r[t] * r[t]) / h;
    h = w + a * r[t] * r[t] + b * h;
  }
  return 0.5 * nll;
}
export function nelderMead(f, x0, { iters = 300, step = 0.5, tol = 1e-9 } = {}) {
  const n = x0.length;
  let S = [x0.slice()];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += step; S.push(x); }
  let F = S.map(f);
  for (let it = 0; it < iters; it++) {
    const ord = F.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
    S = ord.map((i) => S[i]); F = ord.map((i) => F[i]);
    if (Math.abs(F[n] - F[0]) < tol * (Math.abs(F[0]) + 1e-12)) break;
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
    const mv = (k) => c.map((v, j) => v + k * (S[n][j] - v));
    const xr = mv(-1), fr = f(xr);
    if (fr < F[0]) {
      const xe = mv(-2), fe = f(xe);
      if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; }
    } else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
    else {
      const xc = fr < F[n] ? mv(-0.5) : mv(0.5), fc = f(xc);
      if (fc < Math.min(fr, F[n])) { S[n] = xc; F[n] = fc; }
      else { for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = f(S[i]); } }
    }
  }
  const b = F.indexOf(Math.min(...F));
  return S[b];
}

function garchForecast(r, starts, T0) {
  const N = r.length, out = new Float64Array(N).fill(NaN), fits = [];
  const segs = starts.filter((s) => s.index >= T0);
  let u = [Math.log(0.08 / 0.02), Math.log(0.9 / 0.02)];
  segs.forEach((seg, k) => {
    const T = seg.index, end = k + 1 < segs.length ? segs[k + 1].index : N;
    const s = Math.max(0, T - GARCH_WINDOW);
    let vbar = 0; for (let t = s; t < T; t++) vbar += r[t] * r[t]; vbar /= T - s;
    u = nelderMead((x) => garchNegLL(x, r, s, T, vbar), u);
    const [a, b] = garchParams(u), phi = a + b, w = vbar * (1 - phi);
    fits.push({ year: seg.year, alpha: a, beta: b, persistence: phi, annVol: Math.sqrt(252 * vbar) });
    let h = vbar;
    for (let t = s; t < end; t++) {
      h = w + a * r[t] * r[t] + b * h; // h is now h_{t+1|t}
      if (t >= T) {
        let sum = 0, pk = 1;
        for (let j = 0; j < H; j++) { sum += vbar + pk * (h - vbar); pk *= phi; }
        out[t] = Math.sqrt(252 / H * sum);
      }
    }
  });
  return { sigma: out, fits };
}

// ---------------- HAR on log realized vol -----------------
function harForecast(F, y, starts, T0, N) {
  const out = new Float64Array(N).fill(NaN), fits = [];
  const [l5, l22, l66] = [F[0], F[1], F[2]];
  const ly = y.map((v) => Math.log(Math.max(v, 1e-4)));
  const segs = starts.filter((s) => s.index >= T0);
  segs.forEach((seg, k) => {
    const T = seg.index, end = k + 1 < segs.length ? segs[k + 1].index : N;
    const rows = [], ys = [];
    for (let t = WARMUP; t + H <= T - 1; t++) { rows.push([1, l5[t], l22[t], l66[t]]); ys.push(ly[t]); }
    const b = ols(rows, ys);
    let s2 = 0;
    rows.forEach((x, i) => { const e = ys[i] - (b[0] + b[1] * x[1] + b[2] * x[2] + b[3] * x[3]); s2 += e * e; });
    s2 /= rows.length - 4;
    fits.push({ year: seg.year, b, s2 });
    for (let t = T; t < end; t++) out[t] = Math.exp(b[0] + b[1] * l5[t] + b[2] * l22[t] + b[3] * l66[t] + s2 / 2);
  });
  return { sigma: out, fits };
}

// ---------------- Pooled gradient-boosted trees (trained offline, see research/train_gbm.py) -----------------
export function treePredict(model, x) {
  let s = model.base;
  for (const tr of model.trees) {
    let i = 0;
    while (tr.f[i] >= 0) {
      const v = x[tr.f[i]];
      const left = Number.isNaN(v) ? tr.m[i] === 1 : v <= tr.t[i];
      i = left ? tr.l[i] : tr.r[i];
    }
    s += tr.v[i];
  }
  return s;
}

function gbmForecast(F, gbm, N, T0, dates) {
  const out = new Float64Array(N).fill(NaN), raw = new Float64Array(N).fill(NaN);
  const models = gbm.models;
  const fi = gbm.featureIndex;
  const x = new Float64Array(fi.length);
  let k = 0;
  for (let t = T0; t < N; t++) {
    // model k is used from Jan 1 of its refit year (date-based so uploaded series on other calendars work)
    while (k + 1 < models.length && dates[t] >= models[k + 1].year * 10000) k++;
    if (dates[t] < models[k].year * 10000) continue;
    for (let j = 0; j < fi.length; j++) x[j] = F[fi[j]][t];
    const p = treePredict(models[k], x); // log of forecast variance ratio (gamma deviance, log link)
    raw[t] = p;
    out[t] = Math.exp(F[1][t] + p / 2);
  }
  return { sigma: out, raw };
}

export function runModels(r, mf, dates, gbm, evalStartYear = EVAL_START_YEAR) {
  const N = r.length;
  const starts = yearStarts(dates);
  const T0 = starts.find((s) => s.year === evalStartYear).index;
  const { cols: F, rv252, ewma } = portfolioFeatures(r, mf);
  const y = targetRV(r);
  const hist = Float64Array.from(rv252);
  const garch = garchForecast(r, starts, T0);
  const har = harForecast(F, y, starts, T0, N);
  const g = gbmForecast(F, gbm, N, T0, dates);
  const ens = new Float64Array(N).fill(NaN);
  for (let t = T0; t < N; t++) ens[t] = Math.exp((Math.log(har.sigma[t]) + Math.log(garch.sigma[t]) + Math.log(g.sigma[t])) / 3);
  const sigma = { hist, ewma: Float64Array.from(ewma), garch: garch.sigma, har: har.sigma, gbm: g.sigma, ens };
  for (const k of Object.keys(sigma)) for (let t = 0; t < T0; t++) sigma[k][t] = NaN;
  return { sigma, y, T0, F, fits: { garch: garch.fits, har: har.fits }, gbmRaw: g.raw };
}
