// Prediction intervals for the next-21-trading-day portfolio return.
// Every interval issued at day t uses only outcomes that were fully observed by day t
// (i.e. forecasts issued at s <= t - H).
import { H } from './features.js';
import { normPpf } from './stats.js';

export const CAL_WINDOW = 1000;
export const MIN_CAL = 250;
export const ACI_GAMMA = 0.005;

export const METHODS = [
  { id: 'textbook', name: 'Textbook normal range (long-run vol)', short: 'Textbook', note: 'What most fact sheets and calculators show: mean ± z·σ, σ from all history to date.' },
  { id: 'normal1y', name: 'Normal range, trailing 1-year vol', short: 'Normal, 1y vol', note: 'Same bell curve, but σ updated with the last 252 days.' },
  { id: 'normalModel', name: 'Normal range, forecast vol', short: 'Normal, forecast', note: 'Bell curve around the selected volatility forecast.' },
  { id: 'rawConformal', name: 'Conformal on raw returns', short: 'Conformal, raw', note: 'Empirical quantiles of past 21-day returns, no volatility model.' },
  { id: 'conformal', name: 'Conformal, volatility-scaled', short: 'Conformal', note: 'Empirical quantiles of past standardized returns, scaled by the forecast.' },
  { id: 'aci', name: 'Conformal + adaptive (ACI)', short: 'Isobar (ACI)', note: 'Conformal, with the miss rate fed back to adjust the level (Gibbs & Candès 2021).' },
];

// Order-statistic conformal quantiles with the (n+1) finite-sample correction.
function confQuantiles(sorted, alphaLo, alphaHi) {
  const n = sorted.length;
  const kHi = Math.ceil((n + 1) * (1 - alphaHi));
  const kLo = Math.floor((n + 1) * alphaLo);
  // Beyond the calibration data the exact conformal interval is unbounded; we report the most
  // extreme observed score instead (slightly anti-conservative, only happens for tiny alpha).
  const hi = sorted[Math.min(kHi, n) - 1];
  const lo = sorted[Math.max(kLo, 1) - 1];
  return [lo, hi];
}

function insertSorted(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; }
  arr.splice(lo, 0, v);
}
function removeSorted(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; }
  arr.splice(lo, 1);
}

/**
 * r: daily portfolio returns, R: forward 21-day returns (NaN where unknown), sigma: chosen model forecast,
 * longVol/longMean: expanding-window daily vol and mean, rv252: trailing 1y vol, start: first index with a forecast (calibration
 * scores accumulate from here; conformal intervals appear once MIN_CAL scores are resolved).
 * Returns { lo, hi } arrays per method plus ACI alpha path.
 */
export function buildIntervals({ R, sigma, rv252, longVol, longMean, start, alpha = 0.1 }) {
  const N = R.length, sc = Math.sqrt(H / 252), z = normPpf(1 - alpha / 2);
  const mk = () => ({ lo: new Float64Array(N).fill(NaN), hi: new Float64Array(N).fill(NaN) });
  const out = Object.fromEntries(METHODS.map((m) => [m.id, mk()]));
  const zs = [], raws = []; // FIFO of calibration scores (oldest first)
  const sz = [], sr = []; // the same scores kept sorted
  const alphaPath = new Float64Array(N).fill(NaN);
  let at = alpha;
  for (let t = start; t < N; t++) {
    // 1) add the newly resolved score from s = t - H (its outcome R[s] covers s+1..t)
    const s = t - H;
    if (s >= start && Number.isFinite(R[s]) && Number.isFinite(sigma[s])) {
      const zv = R[s] / (sigma[s] * sc);
      zs.push(zv); raws.push(R[s]); insertSorted(sz, zv); insertSorted(sr, R[s]);
    }
    // 2) ACI update using the miss of the interval issued at s (if any)
    if (s >= start && Number.isFinite(out.aci.lo[s])) {
      const miss = R[s] < out.aci.lo[s] || R[s] > out.aci.hi[s] ? 1 : 0;
      at = at + ACI_GAMMA * (alpha - miss);
    }
    alphaPath[t] = at;
    // keep only the trailing window
    while (zs.length > CAL_WINDOW) { removeSorted(sz, zs.shift()); removeSorted(sr, raws.shift()); }
    const mu = longMean[t] * H;
    const set = (id, lo, hi) => { out[id].lo[t] = lo; out[id].hi[t] = hi; };
    set('textbook', mu - z * longVol[t] * sc, mu + z * longVol[t] * sc);
    set('normal1y', mu - z * rv252[t] * sc, mu + z * rv252[t] * sc);
    set('normalModel', mu - z * sigma[t] * sc, mu + z * sigma[t] * sc);
    if (zs.length >= MIN_CAL) {
      const [rl, rh] = confQuantiles(sr, alpha / 2, alpha / 2);
      set('rawConformal', rl, rh);
      const [ql, qh] = confQuantiles(sz, alpha / 2, alpha / 2);
      set('conformal', ql * sigma[t] * sc, qh * sigma[t] * sc);
      // the adaptive level is kept within [alpha/4, 0.5]: without a floor a run of misses can push it to ~0
      // and the range to the most extreme score ever seen (fixed before evaluation; see README)
      const ae = Math.min(Math.max(at, alpha / 4), 0.5);
      const [al, ah] = confQuantiles(sz, ae / 2, ae / 2);
      set('aci', al * sigma[t] * sc, ah * sigma[t] * sc);
    }
  }
  return { intervals: out, alphaPath };
}

// Winkler / interval score (lower is better), Gneiting & Raftery 2007.
export function intervalScore(lo, hi, y, alpha) {
  return (hi - lo) + (2 / alpha) * Math.max(lo - y, 0) + (2 / alpha) * Math.max(y - hi, 0);
}
