// Reproduces every number in RESULTS.md with the same engine the browser uses.
// usage: node scripts/evaluate.mjs   (about 1 minute; single thread)
import fs from 'node:fs';
import { prepareMarket, analyze, CRISES } from '../src/engine/run.js';
import { MODELS } from '../src/engine/models.js';
import { METHODS } from '../src/engine/intervals.js';
import { PRESETS } from '../src/engine/presets.js';
import { mulberry32, mean } from '../src/engine/stats.js';

const dir = new URL('../public/data/', import.meta.url);
const outDir = new URL('../../research/results/', import.meta.url);
fs.mkdirSync(outDir, { recursive: true });
const m = prepareMarket(JSON.parse(fs.readFileSync(new URL('market.json', dir))));
const gbm = JSON.parse(fs.readFileSync(new URL('gbm.json', dir)));

// 40 held-out random portfolios (2-5 assets, random weights), different generator from training
const ASSETS = ['MKT', 'BOND10', 'CASH', 'NoDur', 'Durbl', 'Manuf', 'Enrgy', 'Chems', 'BusEq', 'Telcm', 'Utils', 'Shops', 'Hlth', 'Money', 'Other'];
const rand = mulberry32(2027);
const randomPorts = [];
for (let i = 0; i < 40; i++) {
  const k = 2 + Math.floor(rand() * 4), pick = new Set();
  while (pick.size < k) pick.add(ASSETS[Math.floor(rand() * ASSETS.length)]);
  if ([...pick].every((a) => a === 'CASH')) pick.add('MKT');
  const raw = [...pick].map(() => 0.1 + rand());
  const s = raw.reduce((a, b) => a + b, 0);
  const w = {}; [...pick].forEach((a, j) => { w[a] = +(raw[j] / s).toFixed(4); });
  if (Object.keys(w).length === 1 && w.CASH) continue;
  randomPorts.push({ id: `rand${i}`, name: `Random #${i + 1}`, w });
}

const ports = [...PRESETS, ...randomPorts];
// Home-page hero: one point per non-overlapping 21-day period, with the ranges promised beforehand
const hero = {};
function heroSeries(p, a) {
  const s = a.series, pts = [];
  const r4 = (v) => (Number.isFinite(v) ? +v.toFixed(4) : null);
  for (let i = 0; i < s.dates.length; i += 21) {
    if (!Number.isFinite(s.R[i])) continue;
    pts.push([s.dates[i], r4(s.R[i]), r4(s.lo.textbook[i]), r4(s.hi.textbook[i]), r4(s.lo.aci[i]), r4(s.hi.aci[i])]);
  }
  const tb = a.coverage.textbook, ac = a.coverage.aci;
  return {
    name: p.name, points: pts,
    stats: { textbook: { all: tb.all.coverage, recession: tb.recession.coverage }, aci: { all: ac.all.coverage, recession: ac.recession.coverage } },
    worst: tb.worst,
  };
}
const rows = [];
const t0 = Date.now();
for (const p of ports) {
  if (Object.keys(p.w).length === 1 && p.w.CASH) continue;
  const a = analyze(m, gbm, p.w, { model: 'ens', alpha: 0.1, bt: { boot: 300 } });
  if (p.id === 'us100' || p.id === 's6040') hero[p.id] = heroSeries(p, a);
  rows.push({
    id: p.id, name: p.name, w: p.w, preset: !p.id.startsWith('rand'), period: a.period,
    forecast: a.forecast, forecastHoldout: a.forecastHoldout,
    coverage: Object.fromEntries(Object.entries(a.coverage).map(([k, g]) => [k, {
      all: g.all, recession: g.recession, highVol: g.highVol, kupiecP: g.kupiec.p, christoffersenP: g.christoffersen.p,
      crises: Object.fromEntries(CRISES.map((c) => [c.id, g[c.id].coverage])), worst: g.worst,
    }])),
    reliability: a.reliability,
    backtest: { strategy: a.backtest.strategy, buyHold: a.backtest.buyHold, sharpeDiff: a.backtest.sharpeDiff, avgExposure: a.backtest.avgExposure, turnoverPerYear: a.backtest.turnoverPerYear },
    now: a.now,
  });
  process.stdout.write('.');
}
console.log(`\n${rows.length} portfolios in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

const pct = (x, d = 1) => `${(100 * x).toFixed(d)}%`;
const f3 = (x) => x.toFixed(3);
const agg = (sel, key = 'forecast') => {
  const out = {};
  for (const md of MODELS) {
    const ql = sel.map((r) => r[key][md.id].qlike);
    out[md.id] = {
      meanQlike: mean(ql),
      relToHist: mean(sel.map((r) => r[key][md.id].qlike / r[key].hist.qlike)),
      wins: sel.filter((r) => MODELS.every((o) => r[key][o.id].qlike >= r[key][md.id].qlike)).length,
      beatsEwmaSig: md.id === 'ewma' || md.id === 'hist' ? null : sel.filter((r) => r[key][md.id].dm_ewma.stat < 0 && r[key][md.id].dm_ewma.pHolm < 0.05).length,
      losesEwmaSig: md.id === 'ewma' || md.id === 'hist' ? null : sel.filter((r) => r[key][md.id].dm_ewma.stat > 0 && r[key][md.id].dm_ewma.pHolm < 0.05).length,
      mzR2: mean(sel.map((r) => r[key][md.id].mzR2)),
    };
  }
  return out;
};
const covAgg = (sel) => Object.fromEntries(METHODS.map((me) => [me.id, {
  coverage: mean(sel.map((r) => r.coverage[me.id].all.coverage)),
  minCoverage: Math.min(...sel.map((r) => r.coverage[me.id].all.coverage)),
  recession: mean(sel.map((r) => r.coverage[me.id].recession.coverage)),
  highVol: mean(sel.map((r) => r.coverage[me.id].highVol.coverage)),
  width: mean(sel.map((r) => r.coverage[me.id].all.width)),
  score: mean(sel.map((r) => r.coverage[me.id].all.score)),
  kupiecReject: sel.filter((r) => r.coverage[me.id].kupiecP < 0.05).length,
  christoffersenReject: sel.filter((r) => r.coverage[me.id].christoffersenP < 0.05).length,
  crises: Object.fromEntries(CRISES.map((c) => [c.id, mean(sel.map((r) => r.coverage[me.id].crises[c.id]))])),
}]));
const bt = rows.map((r) => r.backtest);
const summary = {
  generated: new Date().toISOString().slice(0, 10),
  dataEnd: m.meta.end, nPortfolios: rows.length, nRandom: rows.filter((r) => !r.preset).length,
  period: rows[0].period,
  forecastAll: agg(rows), forecastHoldout: agg(rows, 'forecastHoldout'),
  coverage: covAgg(rows),
  backtest: {
    meanSharpeDiff: mean(bt.map((b) => b.sharpeDiff.est)),
    positive: bt.filter((b) => b.sharpeDiff.est > 0).length,
    significant: bt.filter((b) => b.sharpeDiff.pOneSided < 0.05).length,
    significantBonferroni: bt.filter((b) => b.sharpeDiff.pOneSided * rows.length < 0.05).length,
    meanMaxDDImprovement: mean(bt.map((b) => b.strategy.maxDD - b.buyHold.maxDD)),
    ddImproved: bt.filter((b) => b.strategy.maxDD > b.buyHold.maxDD).length,
    meanCagrDiff: mean(bt.map((b) => b.strategy.cagr - b.buyHold.cagr)),
    meanTurnover: mean(bt.map((b) => b.turnoverPerYear)),
  },
};
fs.writeFileSync(new URL('hero.json', dir), JSON.stringify(hero));
fs.writeFileSync(new URL('portfolios.json', outDir), JSON.stringify(rows, null, 1));
fs.writeFileSync(new URL('summary.json', outDir), JSON.stringify(summary, null, 1));
fs.writeFileSync(new URL('summary.json', dir), JSON.stringify({ summary, presets: rows.filter((r) => r.preset) }));

// ---------- RESULTS.md ----------
const P = summary.period;
const L = [];
L.push('# Results', '', `Generated by \`npm run evaluate\` on ${summary.generated}. Data through ${m.meta.end}. Every number below comes from`);
L.push('walk-forward forecasts: each model only ever saw data from before the day it forecast.', '');
L.push(`- Portfolios: ${rows.length} (${rows.length - summary.nRandom} presets shown in the app + ${summary.nRandom} random held-out mixes; none used to train the boosted trees).`);
L.push(`- Volatility forecasts evaluated ${P.forecastFrom}-${P.to}; intervals evaluated ${P.intervalFrom}-${P.to} (${P.n} daily forecasts per portfolio, ${P.nonOverlap} non-overlapping months).`);
L.push('- Target: realized volatility of the next 21 trading days. Loss: QLIKE (lower is better). DM tests use Newey-West errors with 21 lags; p-values Holm-adjusted within each family.', '');
const ftable = (title, A) => {
  L.push(`## ${title}`, '', '| Model | Mean QLIKE | QLIKE vs trailing-1y | Best on # portfolios | Beats EWMA (Holm p<.05) | Loses to EWMA (Holm p<.05) | Mincer-Zarnowitz R² |', '|---|---:|---:|---:|---:|---:|---:|');
  for (const md of MODELS) {
    const a = A[md.id];
    L.push(`| ${md.name} | ${f3(a.meanQlike)} | ${pct(a.relToHist - 1)} | ${a.wins} | ${a.beatsEwmaSig ?? '-'} | ${a.losesEwmaSig ?? '-'} | ${f3(a.mzR2)} |`);
  }
  L.push('');
};
ftable('Volatility forecasts, 1972-2026 (all portfolios)', summary.forecastAll);
ftable('Volatility forecasts, 1990-2026 holdout', summary.forecastHoldout);
L.push('The boosted-trees configuration was chosen using 1972-1989 only (research/dev_select.py), so 1990-2026 is the clean test for it.', '');
L.push('## 90% intervals for the next 21 trading days', '', '| Method | Coverage | Lowest coverage (any portfolio) | Coverage in recessions | Coverage in top-10% market-vol days | Avg width | Interval score | Kupiec rejects (p<.05) | Christoffersen rejects |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const me of METHODS) {
  const c = summary.coverage[me.id];
  L.push(`| ${me.name} | ${pct(c.coverage)} | ${pct(c.minCoverage)} | ${pct(c.recession)} | ${pct(c.highVol)} | ${pct(c.width)} | ${c.score.toFixed(4)} | ${c.kupiecReject}/${rows.length} | ${c.christoffersenReject}/${rows.length} |`);
}
L.push('', '### Coverage inside named crises (mean across portfolios)', '', `| Method | ${CRISES.map((c) => c.name).join(' | ')} |`, `|---|${CRISES.map(() => '---:').join('|')}|`);
for (const me of METHODS) L.push(`| ${me.short} | ${CRISES.map((c) => pct(summary.coverage[me.id].crises[c.id], 0)).join(' | ')} |`);
const B = summary.backtest;
L.push('', '## Decision test: volatility-targeted exposure vs. buy-and-hold', '');
L.push('Exposure = min(1, long-run vol to date / forecast vol), rebalanced only when it moves more than 10 points, 5 bp cost per unit traded, rest in T-bills. No leverage.', '');
L.push(`- Sharpe ratio difference, mean across ${rows.length} portfolios: ${B.meanSharpeDiff >= 0 ? '+' : ''}${B.meanSharpeDiff.toFixed(3)}; positive on ${B.positive}/${rows.length}.`);
L.push(`- Significant at 5% (paired stationary bootstrap, one-sided): ${B.significant}/${rows.length}; after Bonferroni for ${rows.length} tests: ${B.significantBonferroni}/${rows.length}.`);
L.push(`- Max drawdown shallower on ${B.ddImproved}/${rows.length} portfolios (mean change ${pct(B.meanMaxDDImprovement)}).`);
L.push(`- CAGR difference, mean: ${pct(B.meanCagrDiff, 2)} per year (the strategy holds less risk on average). Turnover ${B.meanTurnover.toFixed(2)}x per year.`, '');
L.push('## Preset portfolios', '', '| Portfolio | Best model (QLIKE) | Textbook coverage | Isobar (ACI) coverage | ACI in recessions | Δ Sharpe [95% CI] | Max DD: B&H → vol-target |', '|---|---|---:|---:|---:|---|---|');
for (const r of rows.filter((x) => x.preset)) {
  const best = MODELS.reduce((a, b) => (r.forecast[b.id].qlike < r.forecast[a.id].qlike ? b : a));
  const s = r.backtest.sharpeDiff;
  L.push(`| ${r.name} | ${best.short} | ${pct(r.coverage.textbook.all.coverage)} | ${pct(r.coverage.aci.all.coverage)} | ${pct(r.coverage.aci.recession.coverage)} | ${s.est.toFixed(2)} [${s.lo.toFixed(2)}, ${s.hi.toFixed(2)}] | ${pct(r.backtest.buyHold.maxDD, 0)} → ${pct(r.backtest.strategy.maxDD, 0)} |`);
}
fs.writeFileSync(new URL('../../RESULTS.md', outDir), L.join('\n') + '\n');
console.log(L.join('\n'));
