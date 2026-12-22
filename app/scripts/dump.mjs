// Dumps intermediate arrays for one portfolio so research/tests can cross-check them in Python.
// usage: node scripts/dump.mjs '{"MKT":0.6,"BOND10":0.4}' out.json
import fs from 'node:fs';
import { prepareMarket, portfolioReturns } from '../src/engine/run.js';
import { runModels } from '../src/engine/models.js';
import { portfolioFeatures, forwardReturn } from '../src/engine/features.js';
const dir = new URL('../public/data/', import.meta.url);
const m = prepareMarket(JSON.parse(fs.readFileSync(new URL('market.json', dir))));
const gbm = JSON.parse(fs.readFileSync(new URL('gbm.json', dir)));
const w = JSON.parse(process.argv[2]);
const r = portfolioReturns(m, w);
const { cols } = portfolioFeatures(r, m.mf);
const mr = runModels(r, m.mf, m.dates, gbm);
const arr = (a) => Array.from(a, (v) => (Number.isFinite(v) ? v : null));
fs.writeFileSync(process.argv[3], JSON.stringify({
  T0: mr.T0, features: cols.map(arr), gbmRaw: arr(mr.gbmRaw), R: arr(forwardReturn(r)),
  sigma: Object.fromEntries(Object.entries(mr.sigma).map(([k, v]) => [k, arr(v)])), harFits: mr.fits.har,
}));
