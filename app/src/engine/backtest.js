// One decision, tested honestly: scale exposure to the portfolio so forecast volatility
// stays near the portfolio's own long-run volatility (known at the time), versus holding it.
import { mean, std, sharpe, skewKurt, mulberry32, stationaryBootstrapIndex, quantile, deflatedSharpe } from './stats.js';

export const DEFAULT_BT = { maxLev: 1.0, band: 0.10, costBps: 5, borrowSpread: 0.01, boot: 500, seed: 7 };

function stats(x, rf) {
  const ex = x.map((v, i) => v - rf[i]);
  let w = 1, peak = 1, mdd = 0;
  const wealth = new Float64Array(x.length);
  x.forEach((v, i) => { w *= 1 + v; wealth[i] = w; peak = Math.max(peak, w); mdd = Math.min(mdd, w / peak - 1); });
  let worst21 = 0;
  for (let i = 21; i < x.length; i++) worst21 = Math.min(worst21, wealth[i] / wealth[i - 21] - 1);
  const sorted = Float64Array.from(x).sort();
  const k = Math.max(1, Math.floor(0.01 * x.length));
  let cvar = 0; for (let i = 0; i < k; i++) cvar += sorted[i]; cvar /= k;
  const downside = Math.sqrt(mean(ex.map((v) => Math.min(v, 0) ** 2)));
  return {
    cagr: Math.pow(w, 252 / x.length) - 1,
    vol: std(x) * Math.sqrt(252),
    sharpe: sharpe(ex) * Math.sqrt(252),
    sortino: (mean(ex) / downside) * Math.sqrt(252),
    maxDD: mdd, worst21, cvar1: cvar,
  };
}

export function volTarget({ r, rf, sigma, longVol, dates, start, end, opts = {}, trialSRs = [] }) {
  const o = { ...DEFAULT_BT, ...opts };
  const strat = [], bh = [], expo = [], rfs = [], ds = [];
  let e = 1, traded = 0, costPaid = 0;
  for (let t = start; t < end; t++) {
    // decide at close of t, earn r[t+1]
    const tgt = longVol[t] * Math.sqrt(252);
    const want = Math.min(o.maxLev, tgt / sigma[t]);
    let cost = 0;
    if (Math.abs(want - e) > o.band || t === start) {
      cost = (o.costBps / 1e4) * Math.abs(want - e);
      traded += Math.abs(want - e); costPaid += cost; e = want;
    }
    const lev = Math.max(e - 1, 0);
    strat.push(e * r[t + 1] + (1 - e) * rf[t + 1] - lev * o.borrowSpread / 252 - cost);
    bh.push(r[t + 1]); rfs.push(rf[t + 1]); expo.push(e); ds.push(dates[t + 1]);
  }
  const years = strat.length / 252;
  const S = stats(strat, rfs), B = stats(bh, rfs);
  // paired stationary bootstrap of the Sharpe difference
  const rand = mulberry32(o.seed), n = strat.length;
  const exS = strat.map((v, i) => v - rfs[i]), exB = bh.map((v, i) => v - rfs[i]);
  const diffs = [];
  for (let b = 0; b < o.boot; b++) {
    const idx = stationaryBootstrapIndex(n, 21, rand);
    const a = new Float64Array(n), c = new Float64Array(n);
    for (let i = 0; i < n; i++) { a[i] = exS[idx[i]]; c[i] = exB[idx[i]]; }
    diffs.push((sharpe(a) - sharpe(c)) * Math.sqrt(252));
  }
  const dSR = S.sharpe - B.sharpe;
  const pOneSided = diffs.filter((d) => d - dSR >= dSR).length / diffs.length;
  // Deflated Sharpe ratio of the IMPROVEMENT: the daily return difference strategy minus buy-and-hold.
  // trialSRs holds the same statistic for every other configuration tried in the session.
  const diff = exS.map((v, i) => v - exB[i]);
  const irD = sharpe(diff);
  const sk = skewKurt(diff);
  const trials = [...trialSRs, irD];
  const dsr = deflatedSharpe(irD, n, sk.skew, sk.kurt, trials);
  return {
    strategy: S, buyHold: B,
    sharpeDiff: { est: dSR, lo: quantile(diffs, 0.025), hi: quantile(diffs, 0.975), pOneSided },
    perPeriodSR: irD, // per-day Sharpe of the difference series (information ratio vs buy-and-hold)
    deflated: dsr,
    // Bonferroni adjustment of the bootstrap p-value for every configuration the user has tried
    pAdjusted: Math.min(1, pOneSided * trials.length),
    avgExposure: mean(expo), turnoverPerYear: traded / years, costPerYear: costPaid / years,
    series: { dates: ds, strat, bh, expo },
  };
}
