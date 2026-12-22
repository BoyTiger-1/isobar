// Statistical helpers. Pure functions, no DOM. Shared by the browser worker and the Node CLI.

export function normCdf(x) {
  // Hart (1968) double-precision algorithm as given by West (2005), |err| ~ 1e-15
  const z = Math.abs(x);
  let c;
  if (z > 37) c = 0;
  else {
    const e = Math.exp(-z * z / 2);
    if (z < 7.07106781186547) {
      let n = 3.52624965998911e-2 * z + 0.700383064443688;
      n = n * z + 6.37396220353165; n = n * z + 33.912866078383; n = n * z + 112.079291497871;
      n = n * z + 221.213596169931; n = n * z + 220.206867912376;
      let d = 8.83883476483184e-2 * z + 1.75566716318264;
      d = d * z + 16.064177579207; d = d * z + 86.7807322029461; d = d * z + 296.564248779674;
      d = d * z + 637.333633378831; d = d * z + 793.826512519948; d = d * z + 440.413735824752;
      c = e * n / d;
    } else {
      let b = z + 0.65; b = z + 4 / b; b = z + 3 / b; b = z + 2 / b; b = z + 1 / b;
      c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}

export function normPpf(p) {
  // Acklam's rational approximation, refined with one Halley step
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let x;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - pl) {
    const q = p - 0.5, r = q * q;
    x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = normCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
  return x - u / (1 + x * u / 2);
}

export function chi2Sf1(x) { // survival function, 1 dof
  if (!(x > 0)) return 1;
  return 2 * (1 - normCdf(Math.sqrt(x)));
}

export const mean = (a) => { let s = 0; for (const v of a) s += v; return s / a.length; };
export function variance(a, ddof = 1) {
  const m = mean(a); let s = 0;
  for (const v of a) s += (v - m) * (v - m);
  return s / (a.length - ddof);
}
export const std = (a, ddof = 1) => Math.sqrt(variance(a, ddof));

export function quantileSorted(s, q) { // linear interpolation (numpy default)
  if (!s.length) return NaN;
  const h = (s.length - 1) * q, lo = Math.floor(h), hi = Math.ceil(h);
  return s[lo] + (h - lo) * (s[hi] - s[lo]);
}
export const quantile = (a, q) => quantileSorted(Float64Array.from(a).sort(), q);

// Solve (X'X) b = X'y for small k by Gaussian elimination with partial pivoting.
export function ols(rows, y) {
  const k = rows[0].length;
  const A = Array.from({ length: k }, () => new Float64Array(k + 1));
  for (let i = 0; i < rows.length; i++) {
    const x = rows[i];
    for (let a = 0; a < k; a++) {
      A[a][k] += x[a] * y[i];
      for (let b = 0; b < k; b++) A[a][b] += x[a] * x[b];
    }
  }
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j];
    }
  }
  return Array.from({ length: k }, (_, i) => A[i][k] / A[i][i]);
}

// Newey-West long-run variance with Bartlett kernel.
export function neweyWestVar(d, lag) {
  const n = d.length, m = mean(d);
  const e = d.map((v) => v - m);
  let s = 0;
  for (let i = 0; i < n; i++) s += e[i] * e[i];
  let lrv = s / n;
  for (let L = 1; L <= lag; L++) {
    let g = 0;
    for (let i = L; i < n; i++) g += e[i] * e[i - L];
    lrv += 2 * (1 - L / (lag + 1)) * g / n;
  }
  return lrv;
}

// Diebold-Mariano: d = lossA - lossB. Negative stat => A better. Two-sided p.
export function dieboldMariano(lossA, lossB, lag) {
  const d = lossA.map((v, i) => v - lossB[i]);
  const lrv = Math.max(neweyWestVar(d, lag), 1e-300);
  const stat = mean(d) / Math.sqrt(lrv / d.length);
  return { meanDiff: mean(d), stat, p: 2 * (1 - normCdf(Math.abs(stat))) };
}

// Holm-Bonferroni step-down adjusted p-values.
export function holm(ps) {
  const idx = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(ps.length);
  let run = 0;
  idx.forEach(([p, i], r) => { run = Math.max(run, Math.min(1, (ps.length - r) * p)); out[i] = run; });
  return out;
}

// Kupiec proportion-of-failures LR test.
export function kupiec(misses, n, alpha) {
  const x = misses, p = alpha, ph = x / n;
  const ll = (q) => (x > 0 ? x * Math.log(q) : 0) + (n - x > 0 ? (n - x) * Math.log(1 - q) : 0);
  const lr = -2 * (ll(p) - ll(Math.min(Math.max(ph, 1e-12), 1 - 1e-12)));
  return { lr, p: chi2Sf1(lr), rate: ph };
}

// Christoffersen independence test on a 0/1 hit sequence.
export function christoffersen(hits) {
  let n00 = 0, n01 = 0, n10 = 0, n11 = 0;
  for (let i = 1; i < hits.length; i++) {
    const a = hits[i - 1], b = hits[i];
    if (!a && !b) n00++; else if (!a && b) n01++; else if (a && !b) n10++; else n11++;
  }
  const p01 = n01 / Math.max(n00 + n01, 1), p11 = n11 / Math.max(n10 + n11, 1);
  const p = (n01 + n11) / Math.max(n00 + n01 + n10 + n11, 1);
  const L = (k, q) => (k > 0 && q > 0 ? k * Math.log(q) : 0);
  const l0 = L(n00 + n10, 1 - p) + L(n01 + n11, p);
  const l1 = L(n00, 1 - p01) + L(n01, p01) + L(n10, 1 - p11) + L(n11, p11);
  const lr = Math.max(-2 * (l0 - l1), 0);
  return { lr, p: chi2Sf1(lr), pMissAfterMiss: p11, pMissAfterHit: p01, n11 };
}

// Deterministic PRNG so bootstrap results are reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Politis-Romano stationary bootstrap indices (mean block length L).
export function stationaryBootstrapIndex(n, L, rand) {
  const idx = new Int32Array(n);
  let j = Math.floor(rand() * n);
  for (let i = 0; i < n; i++) {
    if (i > 0) j = rand() < 1 / L ? Math.floor(rand() * n) : (j + 1) % n;
    idx[i] = j;
  }
  return idx;
}

export function sharpe(x) { const s = std(x); return s > 0 ? mean(x) / s : 0; }

export function skewKurt(x) {
  const m = mean(x), n = x.length;
  let m2 = 0, m3 = 0, m4 = 0;
  for (const v of x) { const e = v - m; m2 += e * e; m3 += e * e * e; m4 += e * e * e * e; }
  m2 /= n; m3 /= n; m4 /= n;
  return { skew: m3 / Math.pow(m2, 1.5), kurt: m4 / (m2 * m2) };
}

// Probabilistic Sharpe ratio (Bailey & Lopez de Prado 2012) for per-period SR vs benchmark sr0.
export function psr(sr, sr0, n, skew, kurt) {
  const den = Math.sqrt(Math.max(1 - skew * sr + (kurt - 1) / 4 * sr * sr, 1e-12));
  return normCdf((sr - sr0) * Math.sqrt(n - 1) / den);
}

// Deflated Sharpe ratio (Bailey & Lopez de Prado 2014). trialSRs = per-period SRs of every config tried.
export function deflatedSharpe(sr, n, skew, kurt, trialSRs) {
  const N = Math.max(trialSRs.length, 1);
  let sr0 = 0;
  if (N > 1) {
    const g = 0.5772156649;
    const v = variance(trialSRs);
    sr0 = Math.sqrt(v) * ((1 - g) * normPpf(1 - 1 / N) + g * normPpf(1 - 1 / (N * Math.E)));
  }
  return { dsr: psr(sr, sr0, n, skew, kurt), sr0, trials: N };
}
