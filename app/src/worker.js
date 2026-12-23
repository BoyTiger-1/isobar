// Runs analyses off the main thread. Public data is loaded once; uploaded series are cached by id.
import { prepareMarket, analyze, customMarket, auditRange } from './engine/run.js';
import { planStudy, dailyCpi } from './engine/plan.js';
let cpiLevel = null;

let ready = null;
const customs = new Map();
async function load(base) {
  const [mk, gb] = await Promise.all([
    fetch(new URL('data/market.json', base)).then((r) => { if (!r.ok) throw new Error('Could not load market data'); return r.json(); }),
    fetch(new URL('data/gbm.json', base)).then((r) => { if (!r.ok) throw new Error('Could not load model file'); return r.json(); }),
  ]);
  return { m: prepareMarket(mk), gbm: gb };
}

function marketFor(m, subject) {
  if (subject.type !== 'upload') return m;
  if (!customs.has(subject.id)) customs.set(subject.id, customMarket(m, subject.series));
  return customs.get(subject.id);
}

self.onmessage = async (e) => {
  const { id, base, kind, subject, opts } = e.data;
  try {
    ready = ready || load(base);
    const { m, gbm } = await ready;
    const mm = marketFor(m, subject);
    const t0 = performance.now();
    let res;
    if (kind === 'audit') res = auditRange(mm, subject.weights, opts);
    else if (kind === 'plan') {
      if (opts.real && !cpiLevel) {
        const c = await fetch(new URL('data/cpi.json', base)).then((x) => { if (!x.ok) throw new Error('Could not load price data'); return x.json(); });
        cpiLevel = dailyCpi(m.dates, c);
      }
      res = { rows: planStudy(m, opts.mixes, opts.h, { level: opts.real ? cpiLevel : null }), dataEnd: m.meta.end, dataStart: m.meta.start, real: !!opts.real };
    }
    else {
      res = analyze(mm, gbm, subject.weights, opts);
      res.meta = mm.meta;
      res.panelEnd = m.meta.end;
    }
    res.ms = performance.now() - t0;
    self.postMessage({ id, ok: true, res });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
