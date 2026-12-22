// Unit tests for the statistics in the engine. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { normPpf, normCdf, chi2Sf1, holm, kupiec, christoffersen, deflatedSharpe, dieboldMariano, mulberry32, ols } from '../src/engine/stats.js';
import { buildIntervals } from '../src/engine/intervals.js';
import { forwardReturn, H } from '../src/engine/features.js';
import { nelderMead } from '../src/engine/models.js';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test('normal quantiles and chi-square tail', () => {
  close(normPpf(0.975), 1.959963985, 1e-8);
  close(normPpf(0.05), -1.644853627, 1e-8);
  close(normCdf(1.959963985), 0.975, 2e-7);
  close(chi2Sf1(3.841458821), 0.05, 1e-6);
});

test('Holm step-down matches hand calculation', () => {
  assert.deepEqual(holm([0.01, 0.04, 0.03]).map((x) => +x.toFixed(10)), [0.03, 0.06, 0.06]);
});

test('Kupiec: exact nominal rate gives LR 0; too many misses rejects', () => {
  close(kupiec(5, 100, 0.05).lr, 0, 1e-12);
  assert.ok(kupiec(20, 100, 0.05).p < 0.001);
});

test('Christoffersen flags clustered misses', () => {
  const clustered = Array.from({ length: 400 }, (_, i) => (i % 40 < 4 ? 1 : 0));
  const rand = mulberry32(1);
  const iid = Array.from({ length: 400 }, () => (rand() < 0.1 ? 1 : 0));
  assert.ok(christoffersen(clustered).p < 0.001);
  assert.ok(christoffersen(iid).p > 0.01);
});

test('Deflated Sharpe falls as trials grow', () => {
  const sr = 0.05, n = 2500;
  const one = deflatedSharpe(sr, n, 0, 3, [sr]).dsr;
  const many = deflatedSharpe(sr, n, 0, 3, Array.from({ length: 50 }, (_, i) => 0.02 + 0.001 * i)).dsr;
  assert.ok(one > 0.99 && many < one);
});

test('Diebold-Mariano detects a better forecast', () => {
  const rand = mulberry32(3);
  const a = [], b = [];
  for (let i = 0; i < 2000; i++) { const e = rand(); a.push(e); b.push(e + 0.05 + 0.1 * rand()); }
  const dm = dieboldMariano(a, b, 5);
  assert.ok(dm.stat < -5 && dm.p < 1e-6);
});

test('OLS recovers coefficients', () => {
  const rows = [], y = [];
  for (let i = 0; i < 50; i++) { rows.push([1, i, i * i % 7]); y.push(2 + 0.5 * i - 3 * (i * i % 7)); }
  const b = ols(rows, y);
  close(b[0], 2, 1e-9); close(b[1], 0.5, 1e-9); close(b[2], -3, 1e-9);
});

test('Nelder-Mead minimises a quadratic', () => {
  const x = nelderMead(([a, b]) => (a - 1) ** 2 + 3 * (b + 2) ** 2, [0, 0]);
  close(x[0], 1, 1e-3); close(x[1], -2, 1e-3);
});

test('Conformal intervals reach nominal coverage on synthetic heteroskedastic data with a correct vol forecast', () => {
  const rand = mulberry32(11), N = 12000;
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const r = new Float64Array(N), sig = new Float64Array(N);
  for (let t = 0; t < N; t++) { sig[t] = 0.1 + 0.25 * (Math.sin(t / 400) + 1) / 2; }
  for (let t = 1; t < N; t++) r[t] = (sig[t - 1] / Math.sqrt(252)) * gauss() * Math.sqrt(3 / 5) * (rand() < 0.5 ? 1 : 1) ;
  const R = forwardReturn(r);
  const zero = new Float64Array(N);
  const { intervals } = buildIntervals({ R, sigma: sig, rv252: sig, longVol: sig, longMean: zero, start: 300, alpha: 0.1 });
  let n = 0, miss = 0;
  for (let t = 2000; t < N - H; t++) { n++; if (R[t] < intervals.conformal.lo[t] || R[t] > intervals.conformal.hi[t]) miss++; }
  close(1 - miss / n, 0.9, 0.02);
});

import { parseSeriesCSV } from '../src/engine/csv.js';
import fs from 'node:fs';
import { prepareMarket, customMarket, analyze } from '../src/engine/run.js';

const yahooLike = () => {
  const rows = ['Date,Open,High,Low,Close,Adj Close,Volume'];
  let p = 50; const d0 = Date.UTC(2015, 0, 2);
  for (let i = 0, k = 0; k < 1600; i++) {
    const dt = new Date(d0 + i * 864e5); if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) continue;
    p *= 1 + 0.01 * Math.sin(i * 1.7); k++;
    rows.push(`${dt.toISOString().slice(0, 10)},1,1,1,${(p * 0.98).toFixed(2)},${p.toFixed(4)},100`);
  }
  return rows.join('\n');
};

test('CSV: Yahoo-style export prefers Adj Close and computes returns', () => {
  const s = parseSeriesCSV(yahooLike());
  assert.equal(s.column, 'adj close'); assert.equal(s.kind, 'price');
  assert.ok(s.returns.length === 1599 && s.years > 6);
});

test('CSV: percent returns, European dates and semicolons', () => {
  const rows = ['Datum;Return'];
  const d0 = Date.UTC(2010, 0, 4);
  for (let i = 0, k = 0; k < 1300; i++) {
    const dt = new Date(d0 + i * 864e5); if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) continue; k++;
    rows.push(`${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${dt.getUTCFullYear()};${(1.5 * Math.sin(i)).toFixed(2)}%`);
  }
  const s = parseSeriesCSV(rows.join('\n'));
  assert.equal(s.kind, 'return'); close(Math.max(...s.returns), 0.015, 1e-9);
  assert.equal(s.dates[0], 20100104);
});

test('CSV: rejects monthly data and short histories with readable errors', () => {
  const monthly = ['Date,Close', ...Array.from({ length: 400 }, (_, i) => `${1990 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01,${100 + i}`)].join('\n');
  assert.throws(() => parseSeriesCSV(monthly), /monthly/);
  const short = ['Date,Close', ...Array.from({ length: 400 }, (_, i) => `2024-01-01,1`)].join('\n');
  assert.throws(() => parseSeriesCSV(short), /usable rows|years/);
});

test('Uploaded series runs end to end on its own calendar', () => {
  const dir = new URL('../public/', import.meta.url);
  const m = prepareMarket(JSON.parse(fs.readFileSync(new URL('data/market.json', dir))));
  const gbm = JSON.parse(fs.readFileSync(new URL('data/gbm.json', dir)));
  const s = parseSeriesCSV(fs.readFileSync(new URL('samples/sample-fund-prices.csv', dir), 'utf8'));
  const a = analyze(customMarket(m, { ...s, name: 'x' }), gbm, null, { bt: { boot: 50 } });
  assert.equal(a.calendar.evalStart, 2007);
  close(a.coverage.aci.all.coverage, 0.9, 0.03);
});
