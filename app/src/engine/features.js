// Mirrors research/features.py exactly (checked by research/tests/test_parity.py).
export const H = 21;
export const LAMBDA = 0.94;
export const WARMUP = 251;
const FLOOR = 1e-4;
const lg = (x) => Math.log(Math.max(x, FLOOR));

export function rollingSum(x, n) {
  const out = new Float64Array(x.length).fill(NaN);
  let s = 0;
  for (let t = 0; t < x.length; t++) {
    s += x[t];
    if (t >= n) s -= x[t - n];
    if (t >= n - 1) out[t] = s;
  }
  return out;
}

const sq = (r) => r.map((v) => v * v);

export function rv(r, n) {
  const s = rollingSum(sq(r), n);
  return s.map((v) => Math.sqrt(Math.max(v, 0) * 252 / n));
}

export function ewmaVol(r, lam = LAMBDA) {
  let s2 = 0;
  for (let i = 0; i < 22; i++) s2 += r[i] * r[i];
  s2 /= 22;
  const out = new Float64Array(r.length);
  for (let t = 0; t < r.length; t++) {
    s2 = lam * s2 + (1 - lam) * r[t] * r[t];
    out[t] = Math.sqrt(252 * s2);
  }
  return out;
}

// y[t] = annualized RV of r[t+1..t+H]
export function targetRV(r) {
  const s = rollingSum(sq(r), H);
  const y = new Float64Array(r.length).fill(NaN);
  for (let t = 0; t < r.length - H; t++) y[t] = Math.sqrt(Math.max(s[t + H], 0) * 252 / H);
  return y;
}

// 21-day forward simple return R[t] = prod(1+r[t+1..t+H]) - 1
export function forwardReturn(r) {
  const lr = r.map((v) => Math.log1p(v));
  const s = rollingSum(lr, H);
  const y = new Float64Array(r.length).fill(NaN);
  for (let t = 0; t < r.length - H; t++) y[t] = Math.expm1(s[t + H]);
  return y;
}

export function marketFeatures(m) {
  const mk = m.R.MKT, bd = m.R.BOND10, n = 66, N = mk.length;
  const sx = rollingSum(mk, n), sy = rollingSum(bd, n);
  const sxx = rollingSum(sq(mk), n), syy = rollingSum(sq(bd), n);
  const sxy = rollingSum(mk.map((v, i) => v * bd[i]), n);
  const r22 = rv(mk, 22), r252 = rv(mk, 252);
  const cols = [new Float64Array(N), new Float64Array(N), new Float64Array(N), new Float64Array(N), new Float64Array(N)];
  for (let t = 0; t < N; t++) {
    const cov = sxy[t] / n - (sx[t] / n) * (sy[t] / n);
    const vx = Math.max(sxx[t] / n - (sx[t] / n) ** 2, 1e-12);
    const vy = Math.max(syy[t] / n - (sy[t] / n) ** 2, 1e-12);
    cols[0][t] = lg(r22[t]);
    cols[1][t] = lg(r252[t]);
    cols[2][t] = cov / Math.sqrt(vx * vy);
    cols[3][t] = m.macro.y10[t] - m.macro.y3m[t];
    cols[4][t] = m.macro.y10[t];
  }
  // NaN handling to match numpy: log(max(nan, floor)) -> nan
  for (let t = 0; t < N; t++) { if (Number.isNaN(r22[t])) cols[0][t] = NaN; if (Number.isNaN(r252[t])) cols[1][t] = NaN; }
  return cols;
}

const lgNaN = (x) => (Number.isNaN(x) ? NaN : lg(x));

// Returns array of 14 Float64Array columns (feature-major).
export function portfolioFeatures(r, mf) {
  const T = r.length;
  const semiS = rollingSum(r.map((v) => { const n = Math.min(v, 0); return 2 * n * n; }), 22);
  const lr = r.map((v) => Math.log1p(v));
  const c22 = rollingSum(lr, 22), c252 = rollingSum(lr, 252);
  const wealth = new Float64Array(T);
  let w = 0;
  for (let t = 0; t < T; t++) { w += lr[t]; wealth[t] = w; }
  const dd = new Float64Array(T).fill(NaN);
  for (let t = 251; t < T; t++) {
    let mx = -Infinity;
    for (let k = t - 251; k <= t; k++) if (wealth[k] > mx) mx = wealth[k];
    dd[t] = Math.exp(wealth[t] - mx) - 1;
  }
  const rv5 = rv(r, 5), rv22 = rv(r, 22), rv66 = rv(r, 66), rv252 = rv(r, 252), ew = ewmaVol(r);
  const cols = [
    rv5.map(lgNaN), rv22.map(lgNaN), rv66.map(lgNaN), rv252.map(lgNaN), ew.map(lgNaN),
    semiS.map((v) => lgNaN(Number.isNaN(v) ? NaN : Math.sqrt(Math.max(v, 0) * 252 / 22))),
    c22.map(Math.expm1), c252.map(Math.expm1), dd, ...mf.map((c) => Float64Array.from(c)),
  ];
  for (const c of cols) for (let t = 0; t < Math.min(WARMUP, T); t++) c[t] = NaN;
  return { cols, rv22, rv252, ewma: ew };
}
