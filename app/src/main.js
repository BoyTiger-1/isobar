import '@fontsource-variable/schibsted-grotesk';
import './style.css';
import './tool.css';
import './pages.css';
import { MODELS } from './engine/models.js';
import { METHODS } from './engine/intervals.js';
import { PRESETS } from './engine/presets.js';
import { CRISES } from './engine/run.js';
import { parseSeriesCSV } from './engine/csv.js';
import { fanChart, lineChart, reliabilityChart, coverageBars, missStrip, outcomeChart, sparkline, fmtDate, pct, spct } from './charts.js';
import { renderMethods } from './methods.js';
import { renderHome } from './home.js';
import { uploads, saved, uid, backup, restore } from './store.js';
import { renderPlan, planAmount, setPlanAmount } from './planner.js';
import { stormStrip, monthlyPoints, fitWidth, fitAll } from './glow.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ASSETS = [
  ['MKT', 'US stock market', 'Broad'], ['BOND10', '10y Treasury', 'Broad'], ['CASH', 'T-bills', 'Broad'],
  ['BusEq', 'Tech', 'Industry'], ['Hlth', 'Healthcare', 'Industry'], ['Money', 'Finance', 'Industry'], ['Enrgy', 'Energy', 'Industry'],
  ['Utils', 'Utilities', 'Industry'], ['NoDur', 'Staples', 'Industry'], ['Shops', 'Retail', 'Industry'], ['Manuf', 'Manufacturing', 'Industry'],
  ['Durbl', 'Durables', 'Industry'], ['Chems', 'Chemicals', 'Industry'], ['Telcm', 'Telecom', 'Industry'], ['Other', 'Other', 'Industry'],
];
const ZOOMS = [
  { id: 'all', name: 'All', from: 0, to: 99999999 },
  { id: 'gfc', name: '2008', from: 20070101, to: 20100630 },
  { id: 'covid', name: '2020', from: 20190701, to: 20210630 },
  { id: 'crash87', name: '1987', from: 19860101, to: 19881231 },
  { id: 'rates22', name: '2022', from: 20210101, to: 20231231 },
  { id: 'recent', name: 'Last 5y', from: 20211001, to: 99999999 },
];
const WS_ROUTES = ['forecast', 'report', 'lab', 'check'];

const state = {
  subject: 'mix', raw: { MKT: 60, BOND10: 40 }, preset: 's6040', uploadId: null,
  model: 'ens', alpha: 0.1, zoom: 'all', covGroup: 'crisis', fcWindow: 'all',
  bt: { maxLev: 1, band: 0.1, costBps: 5, borrowSpread: 0.01 },
  trials: [], res: null, resSig: null, route: 'home', running: false, error: null,
};

// ---------------- worker plumbing ----------------
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let reqId = 0;
const pending = new Map();
worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); e.data.ok ? p.res(e.data.res) : p.rej(new Error(e.data.error)); } };
worker.onerror = (e) => { for (const p of pending.values()) p.rej(new Error(e.message || 'Worker failed')); pending.clear(); };
const call = (kind, subject, opts) => new Promise((res, rej) => { const id = ++reqId; pending.set(id, { res, rej }); worker.postMessage({ id, kind, base: new URL('./', location.href).href, subject, opts }); });

const weights = () => {
  const tot = Object.values(state.raw).reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(Object.entries(state.raw).filter(([, v]) => v > 0).map(([k, v]) => [k, v / tot]));
};
function subjectDesc() {
  if (state.subject === 'upload') {
    const u = uploads.get(state.uploadId);
    if (!u) return null;
    return { type: 'upload', id: u.id, name: u.name, series: { dates: u.dates, returns: u.returns, name: u.name } };
  }
  const w = weights();
  if (!Object.keys(w).length || (Object.keys(w).length === 1 && w.CASH)) return null;
  return { type: 'mix', weights: w };
}
const subjectKey = () => (state.subject === 'upload' ? `u:${state.uploadId}` : `w:${JSON.stringify(weights())}`);
const sig = () => JSON.stringify([subjectKey(), state.model, state.alpha, state.bt]);
const trialSig = () => JSON.stringify([subjectKey(), state.model, state.bt]);
const mixName = (w = weights(), presetId = state.preset) => {
  const p = PRESETS.find((x) => x.id === presetId);
  if (p) return p.name;
  return Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${Math.round(v * 100)}% ${ASSETS.find((a) => a[0] === k)[1]}`).join(', ');
};
const subjectName = () => (state.subject === 'upload' ? (uploads.get(state.uploadId) || {}).name || 'Imported series' : mixName());

function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3200); }

// ---------------- URL state ----------------
function encodeParams() {
  const p = new URLSearchParams();
  if (state.subject === 'upload' && state.uploadId) p.set('u', state.uploadId);
  else p.set('w', Object.entries(state.raw).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${+v.toFixed(1)}`).join(','));
  if (state.model !== 'ens') p.set('m', state.model);
  if (state.alpha !== 0.1) p.set('a', state.alpha);
  return p.toString().replace(/%3A/g, ':').replace(/%2C/g, ',');
}
function applyParams(p) {
  if (p.get('u') && uploads.get(p.get('u'))) { state.subject = 'upload'; state.uploadId = p.get('u'); }
  else if (p.get('w')) {
    const raw = {};
    for (const part of p.get('w').split(',')) { const [k, v] = part.split(':'); if (ASSETS.find((a) => a[0] === k) && +v > 0) raw[k] = Math.min(100, +v); }
    if (Object.keys(raw).length) { state.subject = 'mix'; state.raw = raw; state.preset = PRESETS.find((x) => JSON.stringify(normalizeRaw(x.w)) === JSON.stringify(raw))?.id || null; }
  }
  if (p.get('m') && MODELS.find((m) => m.id === p.get('m'))) state.model = p.get('m');
  if (p.get('a') && [0.2, 0.1, 0.05].includes(+p.get('a'))) state.alpha = +p.get('a');
}
const normalizeRaw = (w) => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.round(v * 1000) / 10]));
function syncUrl() {
  if (!WS_ROUTES.includes(state.route)) return;
  history.replaceState(null, '', `#/${state.route}?${encodeParams()}`);
}

// ---------------- router ----------------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query] = h.split('?');
  const r = path || 'home';
  const known = ['home', 'import', 'saved', 'methods', 'plan', ...WS_ROUTES];
  state.route = known.includes(r) ? r : 'notfound';
  document.body.dataset.route = state.route;
  document.querySelectorAll('.route').forEach((s) => { s.hidden = !s.dataset.route.split(' ').includes(state.route); });
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav.split(' ').includes(state.route)));
  const titles = { plan: 'Plan savings', home: 'risk ranges, audited', forecast: 'Forecast', report: 'Report card', lab: 'Decision lab', check: 'Check a range', import: 'Import data', saved: 'Saved', methods: 'Method & limits', notfound: 'Not found' };
  document.title = `Isobar · ${titles[state.route]}`;
  if (WS_ROUTES.includes(state.route)) {
    if (query) applyParams(new URLSearchParams(query));
    document.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', t.dataset.tab === state.route));
    document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.dataset.pane !== state.route; });
    syncComposer();
    if (state.resSig !== sig()) run(); else renderWorkspace();
    syncUrl();
  }
  if (state.route === 'home') renderHome($('home'));
  if (state.route === 'saved') renderSaved();
  if (state.route === 'methods' && !$('methods').dataset.done) { renderMethods($('methods')); $('methods').dataset.done = 1; }
  if (state.route === 'import') renderImportIdle();
  if (state.route === 'plan') renderPlan($('plan'), query, { call, toast, customMix: () => (state.subject === 'mix' && !state.preset && subjectDesc() ? { w: weights(), name: mixName() } : null) });
  showStrip();
  updateCounts();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

// ---------------- the 52-year strip under the masthead ----------------
let heroPts = null;
async function showStrip() {
  const host = $('strip'), r = state.route;
  host.hidden = r === 'home' || r === 'notfound';
  if (host.hidden) return;
  if (WS_ROUTES.includes(r)) { if (state.res && !state.error) drawWsStrip(); return; }
  try { heroPts = heroPts || (await (await fetch('data/hero.json')).json()).s6040.points; } catch { host.hidden = true; return; }
  if (host.dataset.kind !== 'hero') {
    host.dataset.kind = 'hero';
    const s = stormStrip(host, heroPts.map((p) => [p[0], p[1], p[2], p[3]]), { caption: '60/40 stocks/bonds, every month since 1974. Coral: outside the textbook range.' });
    host.dataset.misses = s.misses;
  }
}
function drawWsStrip() {
  const r = state.res, host = $('strip');
  const key = state.resSig;
  if (host.dataset.kind === key) return;
  host.dataset.kind = key;
  const pts = monthlyPoints(r.series, r.period.intervalFrom);
  if (!pts.length) { host.hidden = true; return; }
  const y0 = Math.floor(pts[0][0] / 1e4);
  stormStrip(host, pts, {
    caption: `${subjectName()}, every month since ${y0}. Coral: outside the textbook range.`,
    onPick: (p) => {
      if (state.route !== 'forecast') return;
      const y = Math.floor(p[0] / 1e4);
      ZOOMS.find((z) => z.id === 'pick') ? Object.assign(ZOOMS.find((z) => z.id === 'pick'), { from: (y - 1) * 10000 + 101, to: (y + 1) * 10000 + 1231, name: `${y}` }) : ZOOMS.push({ id: 'pick', name: `${y}`, from: (y - 1) * 10000 + 101, to: (y + 1) * 10000 + 1231 });
      state.zoom = 'pick'; clearTimeout(drawWsStrip.t); drawWsStrip.t = setTimeout(renderFanOnly, 60);
    },
  });
}

function updateCounts() { const n = saved.list().length; $('saved-count').textContent = n ? n : ''; }

// ---------------- composer ----------------
function buildComposer() {
  $('presets').innerHTML = PRESETS.map((p) => `<button class="chip" data-p="${p.id}">${p.name}</button>`).join('');
  $('presets').onclick = (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    const p = PRESETS.find((x) => x.id === b.dataset.p);
    state.raw = normalizeRaw(p.w); state.preset = p.id; syncComposer(); schedule(0);
  };
  $('sliders').innerHTML = ['Broad', 'Industry'].map((g) => `<div class="sgroup"><div class="sgroup-h">${g === 'Broad' ? 'Building blocks' : 'US industries'}</div>${ASSETS.filter((a) => a[2] === g).map(([id, name]) => `
    <label class="srow"><span class="sname">${name}</span><input type="range" min="0" max="100" step="1" data-a="${id}" aria-label="${name} weight" /><span class="sval" data-v="${id}"></span></label>`).join('')}</div>`).join('');
  $('sliders').oninput = (e) => { const a = e.target.dataset.a; if (!a) return; state.raw[a] = +e.target.value; state.preset = null; syncComposer(); schedule(); };
  document.querySelector('.subject-switch').onclick = (e) => {
    const b = e.target.closest('[data-subject]'); if (!b) return;
    if (b.dataset.subject === 'upload' && !uploads.list().length) { location.hash = '#/import'; return; }
    state.subject = b.dataset.subject;
    if (state.subject === 'upload' && !uploads.get(state.uploadId)) state.uploadId = uploads.list()[0].id;
    syncComposer(); schedule(0);
  };
  $('upload-list').onclick = (e) => { const b = e.target.closest('[data-u]'); if (!b) return; state.uploadId = b.dataset.u; syncComposer(); schedule(0); };
  $('model').innerHTML = MODELS.map((m) => `<option value="${m.id}">${m.short}${m.id === 'ens' ? ' (default)' : ''}</option>`).join('');
  $('model').onchange = (e) => { state.model = e.target.value; schedule(0); };
  $('alpha').onchange = (e) => { state.alpha = +e.target.value; schedule(0); };
  $('composer-toggle').onclick = () => { const c = $('composer'); c.classList.toggle('open'); $('composer-toggle').setAttribute('aria-expanded', c.classList.contains('open')); };
  $('save-btn').onclick = saveAnalysis;
  $('share-btn').onclick = shareLink;
  $('exp-csv').onclick = exportCSV; $('exp-json').onclick = exportJSON; $('exp-print').onclick = () => { document.querySelector('.export').open = false; printReport(); };
}
function syncComposer() {
  const w = weights();
  document.querySelectorAll('[data-subject]').forEach((b) => b.setAttribute('aria-checked', b.dataset.subject === state.subject));
  $('mix-panel').hidden = state.subject !== 'mix';
  $('upload-panel').hidden = state.subject !== 'upload';
  for (const [id] of ASSETS) {
    const inp = document.querySelector(`[data-a="${id}"]`); inp.value = state.raw[id] || 0;
    inp.style.setProperty('--fill', `${state.raw[id] || 0}%`);
    document.querySelector(`[data-v="${id}"]`).textContent = w[id] ? `${Math.round(w[id] * 100)}%` : '';
  }
  document.querySelectorAll('[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === state.preset));
  $('sum').textContent = Object.keys(w).length ? 'Weights rescale to 100%. Rebalanced daily.' : 'Move a slider to add an asset.';
  const ups = uploads.list();
  $('upload-list').innerHTML = ups.length ? ups.map((u) => `<button class="upl ${u.id === state.uploadId ? 'on' : ''}" data-u="${u.id}"><b>${esc(u.name)}</b><span>${fmtDate(u.dates[0])} – ${fmtDate(u.dates[u.dates.length - 1])}</span></button>`).join('') : '<p class="fine">No imported series yet.</p>';
  $('model').value = state.model; $('alpha').value = String(state.alpha);
  $('composer-sum').textContent = `${subjectName()} · ${MODELS.find((m) => m.id === state.model).short}`;
}

let timer;
function schedule(delay = 350) { clearTimeout(timer); timer = setTimeout(() => { syncUrl(); run(); }, delay); }

async function run() {
  const subj = subjectDesc();
  if (!subj) { state.error = state.subject === 'upload' ? 'Pick an imported series, or import one.' : 'Your mix is empty, or only cash. Add a risky asset to analyze.'; renderWorkspace(); return; }
  const s = sig(), ts = trialSig();
  state.running = true; renderStatus();
  const others = [...new Map(state.trials.filter((t) => t.sig !== ts).map((t) => [t.sig, t.sr])).values()];
  try {
    const res = await call('analyze', subj, { model: state.model, alpha: state.alpha, bt: state.bt, trialSRs: others });
    if (s !== sig()) return; // superseded
    state.res = res; state.resSig = s; state.error = null;
    if (!state.trials.find((t) => t.sig === ts)) {
      state.trials.push({ sig: ts, sr: res.backtest.perPeriodSR, name: subjectName(), model: state.model, bt: { ...state.bt }, d: res.backtest.sharpeDiff, p: res.backtest.sharpeDiff.pOneSided });
    }
  } catch (err) { console.error(err); state.error = err.message; }
  state.running = false;
  renderWorkspace();
}

function renderStatus() {
  const st = $('ws-status');
  if (state.running) st.innerHTML = '<span class="spin"></span> Recomputing every forecast since the start of the data…';
  else if (state.error) st.innerHTML = `<span class="err">${esc(state.error)}</span>`;
  else if (state.res?.custom && state.res.meta.beyondPanel > 30) st.innerHTML = `<span class="warn">Your data runs ${state.res.meta.beyondPanel} trading days past the public market data (${fmtDate(state.res.panelEnd)}). Market-wide inputs for those days are held at their last value.</span>`;
  else st.innerHTML = '';
  document.querySelector('.ws-main').classList.toggle('is-busy', state.running);
}

function renderWorkspace() {
  renderStatus();
  if (!state.res || state.error) {
    if (state.error) { for (const id of ['hero']) $(id).innerHTML = `<div class="empty"><h2>Nothing to show yet</h2><p>${esc(state.error)}</p></div>`; }
    return;
  }
  const r = state.res;
  $('dateline').innerHTML = r.custom
    ? `<b>${esc(subjectName())}</b> · ${fmtDate(r.meta.start)} to ${fmtDate(r.meta.end)} · ${r.meta.n.toLocaleString()} days · ${Math.round(r.ms)} ms`
    : `Public data through <b>${fmtDate(r.now.date)}</b> · ${r.meta.n.toLocaleString()} trading days · computed in ${Math.round(r.ms)} ms`;
  if (!document.body.classList.contains('printing')) { $('strip').hidden = false; drawWsStrip(); }
  if (state.route === 'forecast') renderForecast();
  if (state.route === 'report') renderReport();
  if (state.route === 'lab') renderLab();
  if (state.route === 'check') renderCheckIdle();
}

// ---------------- forecast ----------------
const smoney = (v) => `${v < 0 ? '−' : '+'}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
function renderForecast() {
  const r = state.res, a = r.alpha, nom = 1 - a;
  const tb = r.coverage.textbook, ac = r.coverage.aci;
  const [l, h] = r.now.intervals.aci, [tl, th] = r.now.intervals.textbook;
  const mName = MODELS.find((m) => m.id === state.model).short;
  const y0 = String(r.period.intervalFrom).slice(0, 4), y1 = String(r.period.to).slice(0, 4);
  const okRec = (c) => Number.isFinite(c.recession.coverage) && c.recession.n > 100;
  const A = planAmount();
  $('hero').innerHTML = `
    <div class="ans-main"><p class="ans-k">${esc(subjectName())}, the next month (21 trading days) after ${fmtDate(r.now.date)}</p>
    <h2 class="range"><span>${spct(l)}</span><span class="to">to</span><span>${spct(h)}</span></h2></div>
    <div class="ans-side"><p class="money-line">On <label class="money-in"><span aria-hidden="true">$</span><input id="fc-amt" inputmode="numeric" aria-label="Amount in dollars" value="${A.toLocaleString('en-US')}" /></label> that is <b id="fc-m-lo">${smoney(A * l)}</b> to <b id="fc-m-hi">${smoney(A * h)}</b>.</p>
    <p class="range-sub">Isobar's ${pct(nom, 0)} range: about ${Math.round(nom * 10)} in 10 months like this should land inside it. The textbook range today is ${spct(tl)} to ${spct(th)}. Forecast volatility ${pct(r.now.sigma[state.model], 1)} a year (${mName}), long-run ${pct(r.now.longVol, 1)}.</p>
    <p class="fine">A range, not a call on direction: the same models cannot tell up months from down ones (Report card, negative control).</p></div>`;
  const amt = $('fc-amt'); fitWidth(amt);
  amt.oninput = () => {
    const v = +amt.value.replace(/[^0-9.]/g, ''); fitWidth(amt);
    if (v > 0) { setPlanAmount(v); $('fc-m-lo').textContent = smoney(v * l); $('fc-m-hi').textContent = smoney(v * h); }
  };
  $('fc-audit').innerHTML = `
    <p class="audit-head">The audit, ${y0}–${y1}, on ${r.period.n.toLocaleString()} daily forecasts. The textbook range promised to miss ${pct(a, 0)} of months. It missed <span class="hot">${pct(1 - tb.all.coverage, 0)}</span>${okRec(tb) ? `, and <span class="hot">${pct(1 - tb.recession.coverage, 0)}</span> in recessions` : ''}.</p>
    <dl class="audit4">
      <div><dt>Textbook, all months</dt><dd class="${tb.all.coverage < nom - 0.02 ? 'hot' : ''}">${pct(1 - tb.all.coverage, 0)}</dd><dd class="lab">missed</dd></div>
      <div><dt>Textbook, recessions</dt><dd class="${okRec(tb) && tb.recession.coverage < nom - 0.05 ? 'hot' : ''}">${okRec(tb) ? pct(1 - tb.recession.coverage, 0) : '–'}</dd><dd class="lab">missed, when people decide whether to sell</dd></div>
      <div><dt>Isobar, all months</dt><dd class="cool">${pct(1 - ac.all.coverage, 0)}</dd><dd class="lab">missed</dd></div>
      <div><dt>Isobar, recessions</dt><dd class="cool">${okRec(ac) ? pct(1 - ac.recession.coverage, 0) : '–'}</dd><dd class="lab">missed. Better, not perfect.</dd></div>
    </dl>`;
  const last = r.series.dates[r.series.dates.length - 1];
  $('near-legend').innerHTML = `<span><i class="sw band-main"></i>Isobar range</span><span><i class="sw band-ref"></i>Textbook range</span><span><i class="mk hit"></i>Inside</span><span><i class="mk x-ref"></i>Textbook missed</span><span><i class="mk x-both"></i>Both missed</span>`;
  const narrow = $('near').clientWidth < 560;
  fanChart($('near'), r.series, { from: last - 30000, to: 99999999, refId: 'textbook', mainId: 'aci', refName: 'Textbook', mainName: 'Isobar', h: narrow ? 340 : Math.max(380, Math.min(520, innerHeight - 330)), ahead: { lo: l, hi: h, tlo: tl, thi: th } });
  renderFanOnly();
  missStrip($('strip-heat'), r.series, ['textbook', 'normal1y', 'aci'], ['Textbook', 'Normal, 1y vol', 'Isobar'], r.period.intervalFrom);
  $('heat-key').innerHTML = `<span>share of days missed</span>${[0, 1, 2, 3, 4, 5, 6].map((k) => `<i style="background:var(--heat-${k})"></i><em>${k === 6 ? '48%+' : `${k * 8}%`}</em>`).join('')}`;
}
function renderFanOnly() {
  const r = state.res; if (!r || state.route !== 'forecast') return;
  const zs = ZOOMS.filter((z) => z.id === 'all' || z.id === 'pick' || (z.from >= r.period.intervalFrom - 10000 && z.from <= r.period.to));
  if (!zs.find((z) => z.id === state.zoom)) state.zoom = 'all';
  $('zoom').innerHTML = zs.map((z) => `<button class="chip sm ${z.id === state.zoom ? 'on' : ''}" data-z="${z.id}" aria-pressed="${z.id === state.zoom}">${z.name}</button>`).join('');
  $('zoom').onclick = (e) => { const b = e.target.closest('[data-z]'); if (!b) return; state.zoom = b.dataset.z; renderFanOnly(); };
  $('fan-legend').innerHTML = $('near-legend').innerHTML;
  const z = ZOOMS.find((q) => q.id === state.zoom);
  fanChart($('fan'), r.series, { from: z.from, to: z.to, refId: 'textbook', mainId: 'aci', refName: 'Textbook', mainName: 'Isobar', h: 400 });
}

function rangeBar(host, iso, tb) {
  const lo = Math.min(iso[0], tb[0]) * 1.25, hi = Math.max(iso[1], tb[1]) * 1.25;
  const x = (v) => ((v - lo) / (hi - lo)) * 100;
  host.innerHTML = `
    <div class="rb-track" role="img" aria-label="Isobar range ${spct(iso[0])} to ${spct(iso[1])}; textbook ${spct(tb[0])} to ${spct(tb[1])}">
      <div class="rb-tb" style="left:${x(tb[0])}%;width:${x(tb[1]) - x(tb[0])}%"><span>textbook</span></div>
      <div class="rb-iso" style="left:${x(iso[0])}%;width:${x(iso[1]) - x(iso[0])}%"><span>Isobar</span></div>
      <div class="rb-zero" style="left:${x(0)}%"><span>0%</span></div>
    </div>`;
}

// ---------------- report ----------------
function tbl(head, rows, cls = '') {
  return `<table class="${cls}"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr class="${r.cls || ''}">${r.cells.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const pv = (p) => (!Number.isFinite(p) ? '–' : p < 0.001 ? '<0.001' : p.toFixed(3));

function renderReport() {
  const r = state.res, nom = 1 - r.alpha;
  const tR = r.coverage.textbook.recession, aR = r.coverage.aci.recession;
  $('rp-head').innerHTML = Number.isFinite(tR.coverage) && tR.n > 100
    ? `A ${pct(nom, 0)} range should hold ${pct(nom, 0)} of the time. In recessions the textbook range held <span class="hot">${pct(tR.coverage, 0)}</span>. Isobar's held <span class="cool">${pct(aR.coverage, 0)}</span>.`
    : `A ${pct(nom, 0)} range should hold ${pct(nom, 0)} of the time. The textbook range held <span class="hot">${pct(r.coverage.textbook.all.coverage, 0)}</span>. Isobar's held <span class="cool">${pct(r.coverage.aci.all.coverage, 0)}</span>.`;
  const relSeries = [
    { id: 'textbook', name: 'Textbook', cls: 's-ref' },
    { id: 'normalModel', name: 'Normal + forecast', cls: 's-3', labelDy: 14 },
    { id: 'aci', name: 'Isobar', cls: 's-main', labelDy: -6 },
  ];
  $('rel-legend').innerHTML = relSeries.map((s) => `<span><i class="sw ${s.cls}"></i>${s.name}</span>`).join('') + '';
  reliabilityChart($('rel'), r.reliability, relSeries);

  const segs = [['crisis', 'Named crises'], ['regime', 'Regimes'], ['decade', 'Decades']];
  $('cov-seg').innerHTML = segs.map(([id, n]) => `<button class="chip sm ${state.covGroup === id ? 'on' : ''}" data-g="${id}">${n}</button>`).join('') +
    '<span class="seg-note"><i class="sw b-main"></i>Isobar <i class="sw b-ref"></i>Textbook</span>';
  $('cov-seg').onclick = (e) => { const b = e.target.closest('[data-g]'); if (!b) return; state.covGroup = b.dataset.g; renderReport(); };
  let keys = state.covGroup === 'crisis' ? CRISES.map((c) => [c.id, c.name])
    : state.covGroup === 'regime' ? [['all', 'All months'], ['expansion', 'Expansions'], ['recession', 'NBER recessions'], ['highVol', 'Top-10% market stress']]
      : [1960, 1970, 1980, 1990, 2000, 2010, 2020].map((d) => [`d${d}`, `${d}s`]);
  keys = keys.filter(([k]) => r.coverage.aci[k] && r.coverage.aci[k].n > 0);
  const rows = [];
  for (const [k, n] of keys) {
    rows.push({ name: n, v: r.coverage.aci[k].coverage, cls: 'b-main', n: r.coverage.aci[k].n });
    rows.push({ name: '', v: r.coverage.textbook[k].coverage, cls: 'b-ref', n: r.coverage.textbook[k].n });
  }
  if (rows.length) coverageBars($('covbars'), rows, nom, { label: 'Coverage by period', rowH: rows.length > 10 ? 30 : 36, barH: 14 }); else $('covbars').innerHTML = '<p class="note">This series does not overlap any of these periods.</p>';

  $('cov-table').innerHTML = tbl(
    ['Method', 'Coverage', 'Missed low', 'Missed high', 'Avg width', 'Interval score ↓', 'Kupiec p', 'Christoffersen p', 'Worst miss'],
    METHODS.map((m) => {
      const c = r.coverage[m.id];
      return {
        cls: m.id === 'aci' ? 'emph' : '',
        cells: [`<b>${m.short}</b><div class="cellnote">${m.note}</div>`, pct(c.all.coverage), pct(c.all.missLow), pct(c.all.missHigh), pct(c.all.width), c.all.score.toFixed(4),
          `<span class="${c.kupiec.p < 0.05 ? 'rej' : ''}">${pv(c.kupiec.p)}</span>`, `<span class="${c.christoffersen.p < 0.05 ? 'rej' : ''}">${pv(c.christoffersen.p)}</span>`,
          c.worst ? `${fmtDate(c.worst.date)}: ${spct(c.worst.R)} vs ${spct(c.worst.lo)}` : '–'],
      };
    }),
  ) + `<p class="note">Kupiec tests whether the miss rate equals ${pct(r.alpha, 0)}; Christoffersen tests whether misses cluster. Both use ${r.period.nonOverlap} non-overlapping months; underlined red = rejected at 5%. The interval score (Gneiting &amp; Raftery 2007) rewards narrow ranges and penalizes misses by their size. Trade-off to note: the adaptive range (Isobar) is the most reliable; plain volatility-scaled conformal is usually sharper.</p>`;

  const hasHold = r.calendar.holdout !== r.calendar.evalStart;
  if (!hasHold) state.fcWindow = 'all';
  $('fc-seg').innerHTML = [['all', `${String(r.period.forecastFrom).slice(0, 4)}–${String(r.period.to).slice(0, 4)}`], ...(hasHold ? [['holdout', `${r.calendar.holdout}–${String(r.period.to).slice(0, 4)} holdout`]] : [])].map(([id, n]) => `<button class="chip sm ${state.fcWindow === id ? 'on' : ''}" data-w="${id}">${n}</button>`).join('');
  $('fc-seg').onclick = (e) => { const b = e.target.closest('[data-w]'); if (!b) return; state.fcWindow = b.dataset.w; renderReport(); };
  const F = state.fcWindow === 'all' ? r.forecast : r.forecastHoldout;
  const best = MODELS.reduce((a, b) => (F[b.id].qlike < F[a.id].qlike ? b : a)).id;
  $('fc-table').innerHTML = tbl(['Model', 'QLIKE ↓', 'vs trailing 1y', 'RMSE log-vol ↓', 'MZ R²', 'DM vs EWMA', 'Holm p'],
    MODELS.map((m) => {
      const f = F[m.id], dm = f.dm_ewma;
      return {
        cls: (m.id === best ? 'emph ' : '') + (m.id === state.model ? 'sel' : ''),
        cells: [`<b>${m.name}</b>${m.id === best ? ' <span class="tag good">lowest loss</span>' : ''}${m.id === state.model ? ' <span class="tag">in use</span>' : ''}`, f.qlike.toFixed(4), spct(f.qlike / F.hist.qlike - 1), f.rmseLog.toFixed(3), f.mzR2.toFixed(3),
          dm ? `${dm.stat.toFixed(2)} ${dm.stat < 0 ? 'better' : 'worse'}` : '–', dm ? `<span class="${dm.pHolm < 0.05 ? 'sig' : ''}">${pv(dm.pHolm)}</span>` : '–'],
      };
    })) + `<p class="note">Target: realized volatility over the next 21 trading days. QLIKE is the standard loss for variance forecasts (Patton 2011). Diebold-Mariano statistics use Newey-West errors with 21 lags because consecutive monthly targets overlap; p-values are Holm-adjusted across the models compared. Negative = better than EWMA.${hasHold ? ' The boosted-trees setup was chosen using 1972–1989 only, so the holdout is its clean test.' : ''}</p>`;
  $('vol-legend').innerHTML = `<span><i class="sw s-ink"></i>Realized next-21-day volatility</span><span><i class="sw s-main"></i>${MODELS.find((m) => m.id === state.model).short} forecast</span><span><i class="sw s-ref"></i>Trailing 1-year</span>`;
  lineChart($('volchart'), r.series.dates, [
    { name: 'Realized', ys: r.series.y, cls: 's-ink thin' },
    { name: 'Trailing 1y', ys: r.series.sigma.hist, cls: 's-ref' },
    { name: 'Forecast', ys: r.series.sigma[state.model], cls: 's-main' },
  ], { logY: true, yFmt: (v) => pct(v, 0), label: 'Forecast vs realized volatility', stride: 5, yTicks: [0.02, 0.05, 0.1, 0.2, 0.4, 0.8] });
  renderStudy();
}

let summary = null;
async function loadSummary() {
  if (!summary) {
    const [s, n] = await Promise.all([fetch('data/summary.json').then((x) => x.json()), fetch('data/return_null.json').then((x) => x.json())]);
    summary = { ...s, nul: n };
  }
  return summary;
}
export { loadSummary };
async function renderStudy() {
  let sm; try { sm = await loadSummary(); } catch { $('study').innerHTML = ''; return; }
  const S = sm.summary, c = S.coverage, f = S.forecastHoldout, b = S.backtest, n = sm.nul;
  $('study').innerHTML = `
    <h3>The ${S.nPortfolios}-portfolio study</h3>
    <p class="note">Same engine, run by <code>npm run evaluate</code> on the 8 presets plus ${S.nRandom} random mixes that were never used for training. These numbers do not change with the controls.</p>
    <div class="stats4">
      <div><span class="big">${pct(c.textbook.coverage, 1)}</span><span class="lab">average coverage of textbook 90% ranges; ${pct(c.textbook.recession, 0)} in recessions. Kupiec test rejects ${c.textbook.kupiecReject} of ${S.nPortfolios}.</span></div>
      <div><span class="big good">${pct(c.aci.coverage, 1)}</span><span class="lab">Isobar coverage; ${pct(c.aci.recession, 0)} in recessions; lowest on any portfolio ${pct(c.aci.minCoverage, 1)}. Kupiec rejects ${c.aci.kupiecReject}.</span></div>
      <div><span class="big">${f.ens.wins}/${S.nPortfolios}</span><span class="lab">portfolios where the combination forecast had the lowest loss over the 1990–2026 holdout; it beat EWMA significantly (Holm) on ${f.ens.beatsEwmaSig}.</span></div>
      <div><span class="big">${b.significantBonferroni}/${S.nPortfolios}</span><span class="lab">portfolios where volatility targeting raised the Sharpe ratio significantly after correcting for ${S.nPortfolios} tests. Drawdowns were shallower on ${b.ddImproved}.</span></div>
    </div>
    <h4>Negative control: can the same model call next month's direction?</h4>
    <p>No. Walk-forward boosted trees on the same features, predicting whether the next 21 trading days are up, scored on ${n.n_months.toLocaleString()} non-overlapping months across 5 portfolios: AUC ${n.auc.toFixed(3)} (95% CI ${n.auc_ci95[0].toFixed(3)}–${n.auc_ci95[1].toFixed(3)}). Hit rate ${pct(n.hit_rate, 1)}, below the ${pct(n.always_up_hit_rate, 1)} from always guessing "up". Volatility is forecastable; direction is not, so Isobar never forecasts direction.</p>`;
}

// ---------------- lab ----------------
const LAB_CTL = [
  ['costBps', 'Trading cost', 0, 50, 1, (v) => `${v} bp per unit traded`],
  ['band', 'Rebalance band', 0, 0.3, 0.01, (v) => `trade if exposure moves > ${Math.round(v * 100)} pts`],
  ['maxLev', 'Max exposure', 1, 2, 0.05, (v) => (v > 1 ? `${v.toFixed(2)}× (borrows at T-bill + 1%)` : '1.00× (no leverage)')],
];
function renderLab() {
  const r = state.res, B = r.backtest, S = B.strategy, H = B.buyHold, d = B.sharpeDiff;
  if (!$('lab-controls').dataset.built) {
    $('lab-controls').innerHTML = LAB_CTL.map(([k, n, mn, mx, st]) => `<label class="lab-ctl"><span>${n}</span><input type="range" min="${mn}" max="${mx}" step="${st}" data-bt="${k}" /><em data-btv="${k}"></em></label>`).join('') +
      '<div class="lab-ctl"><span>Forecast used</span><em id="lab-model"></em></div>';
    $('lab-controls').oninput = (e) => { const k = e.target.dataset.bt; if (!k) return; state.bt[k] = +e.target.value; syncLab(); schedule(500); };
    $('lab-controls').dataset.built = 1;
  }
  syncLab();
  $('lab-model').textContent = `${MODELS.find((m) => m.id === state.model).short} (change on the left)`;
  const N = new Set(state.trials.map((t) => t.sig)).size;
  const verdict = d.lo > 0 && B.pAdjusted < 0.05 && B.deflated.dsr > 0.95 ? 'holds up' : d.est > 0 ? 'is not established' : 'does not appear';
  const word = verdict === 'holds up' ? 'Holds up.' : verdict === 'is not established' ? 'Not proven.' : 'No.';
  $('verdict').innerHTML = `
    <p class="v-word ${verdict === 'holds up' ? 'cool' : ''}">${word}</p>
    <p class="verdict-line">After costs, the improvement over buy-and-hold <b>${verdict}</b>. Worst fall ${pct(H.maxDD, 0)} → ${pct(S.maxDD, 0)}; return ${pct(H.cagr, 1)} → ${pct(S.cagr, 1)} a year.</p>
    <dl class="v-nums">
      <div><dt>Sharpe ratio, strategy minus buy-and-hold</dt><dd>${d.est >= 0 ? '+' : '−'}${Math.abs(d.est).toFixed(2)}</dd><dd class="lab">95% bootstrap interval ${d.lo.toFixed(2)} to ${d.hi.toFixed(2)}</dd></div>
      <div><dt>p-value, one test</dt><dd>${pv(d.pOneSided)}</dd><dd class="lab">paired stationary bootstrap, 21-day blocks</dd></div>
      <div><dt>p-value after your ${N} trial${N === 1 ? '' : 's'}</dt><dd class="${B.pAdjusted < 0.05 ? '' : 'muted'}">${pv(B.pAdjusted)}</dd><dd class="lab">Bonferroni across every setting tried</dd></div>
      <div><dt>Deflated Sharpe of the improvement</dt><dd class="${B.deflated.dsr > 0.95 ? '' : 'muted'}">${pct(B.deflated.dsr, 0)}</dd><dd class="lab">confidence the edge is real${B.deflated.trials > 1 ? `, after discounting for the best of ${B.deflated.trials} settings` : ''} (Bailey &amp; López de Prado 2014). Needs 95%.</dd></div>
    </dl>`;
  const sr = B.series;
  const wealth = (xs) => { let w = 1; return xs.map((v) => (w *= 1 + v)); };
  const ws = wealth(sr.strat), wb = wealth(sr.bh);
  const dd = (w) => { let p = 0; return w.map((v) => { p = Math.max(p, v); return v / p - 1; }); };
  $('lab-legend').innerHTML = `<span><i class="sw s-main"></i>Hold less when stormy</span><span><i class="sw s-ink"></i>Buy and hold</span><span class="leg-note">$${planAmount().toLocaleString('en-US')} from ${String(sr.dates[0]).slice(0, 4)}, log scale. Below: the fall from each high.</span>`;
  const A = planAmount(), big = $('wealth').clientWidth > 560;
  const kfmt = (v) => `$${v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : Math.round(v).toLocaleString('en-US')}`;
  lineChart($('wealth'), sr.dates, [{ name: 'Hold less when stormy', ys: ws.map((v) => v * A), cls: 's-main', glow: true }, { name: 'Buy and hold', ys: wb.map((v) => v * A), cls: 's-ink' }], { logY: true, yFmt: kfmt, label: `Growth of $${A.toLocaleString('en-US')}`, stride: 5, h: big ? 380 : 280 });
  lineChart($('dd'), sr.dates, [{ name: 'Hold less when stormy', ys: dd(ws), cls: 's-main', glow: true }, { name: 'Buy and hold', ys: dd(wb), cls: 's-ink' }], { yFmt: (v) => pct(v, 0), label: 'Fall from the last high', stride: 5, h: 150 });
  lineChart($('expo'), sr.dates, [{ name: 'Exposure', ys: sr.expo, cls: 's-main', glow: true }], { yFmt: (v) => `${(v * 100).toFixed(0)}%`, label: 'Exposure', stride: 5, h: 220 });
  const row = (n, f) => ({ cells: [n, f(H), f(S)] });
  $('lab-table').innerHTML = tbl(['', 'Buy &amp; hold', 'Vol-targeted'], [
    row('Return a year', (x) => pct(x.cagr, 2)), row('Volatility', (x) => pct(x.vol, 1)), row('Sharpe', (x) => x.sharpe.toFixed(2)),
    row('Sortino', (x) => x.sortino.toFixed(2)), row('Max drawdown', (x) => pct(x.maxDD, 1)), row('Worst 21 days', (x) => pct(x.worst21, 1)),
    row('Worst 1% of days (avg)', (x) => pct(x.cvar1, 2)),
    { cells: ['Avg exposure', '100%', pct(B.avgExposure, 0)] }, { cells: ['Turnover / cost a year', '–', `${B.turnoverPerYear.toFixed(2)}× / ${pct(B.costPerYear, 2)}`] },
  ]) + `<p class="note">${fmtDate(sr.dates[0])} to ${fmtDate(sr.dates[sr.dates.length - 1])}. The decision at each close uses that day's forecast; the return is earned the next day. Target = the portfolio's own long-run volatility measured up to that day.</p>`;
  const uniq = [...new Map(state.trials.map((t) => [t.sig, t])).values()];
  $('trials').innerHTML = tbl(['#', 'Subject', 'Model', 'Cost', 'Band', 'Max', 'Δ Sharpe', 'p (single test)'],
    uniq.map((t, i) => ({ cls: t.sig === trialSig() ? 'sel' : '', cells: [i + 1, esc(t.name), MODELS.find((m) => m.id === t.model).short, `${t.bt.costBps} bp`, `${Math.round(t.bt.band * 100)}`, `${t.bt.maxLev.toFixed(2)}×`, (t.d.est >= 0 ? '+' : '') + t.d.est.toFixed(3), pv(t.p)] })))
    + '<p class="note">Changing the subject, the model or any setting above counts as a new trial. <button class="linkbtn" id="reset-trials">Reset trials</button></p>';
  $('reset-trials').onclick = () => { state.trials = []; state.resSig = null; run(); };
}
function syncLab() { for (const [k, , , , , fmt] of LAB_CTL) { const i = document.querySelector(`[data-bt="${k}"]`); if (!i) continue; i.value = state.bt[k]; document.querySelector(`[data-btv="${k}"]`).textContent = fmt(state.bt[k]); } }

// ---------------- check a range ----------------
function renderCheckIdle() {
  const f = $('check-form');
  if (f.dataset.bound) { if (f.dataset.sig !== subjectKey()) { f.dataset.sig = subjectKey(); f.requestSubmit(); } return; }
  f.dataset.bound = 1;
  f.dataset.sig = subjectKey();
  setTimeout(() => f.requestSubmit(), 0);
  fitAll(f);
  f.addEventListener('input', (e) => { if (e.target.classList.contains('fit')) fitWidth(e.target); });
  f.addEventListener('change', (e) => {
    if (e.target.classList.contains('fit')) fitWidth(e.target);
    if (e.target.name === 'mode') setTimeout(() => fitAll(f), 0);
    if (e.target.name === 'mode') f.querySelectorAll('[data-mode]').forEach((row) => { row.hidden = row.dataset.mode !== e.target.value; });
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    let lo, hi;
    const h = +fd.get('h'), promised = +fd.get('promised');
    if (fd.get('mode') === 'range') { lo = +fd.get('lo') / 100; hi = +fd.get('hi') / 100; }
    else { const mu = +fd.get('mu') / 100, sd = +fd.get('sd') / 100, z = +fd.get('z'); const k = h / 252; lo = mu * k - z * sd * Math.sqrt(k); hi = mu * k + z * sd * Math.sqrt(k); }
    if (!(hi > lo)) { $('check-out').innerHTML = '<div class="card"><p class="err">The high end has to be above the low end.</p></div>'; return; }
    const subj = subjectDesc(); if (!subj) { $('check-out').innerHTML = '<div class="card"><p class="err">Pick a portfolio or imported series on the left first.</p></div>'; return; }
    if (!$('check-out').innerHTML) $('check-out').innerHTML = '<p class="loading"><span class="spin"></span> Replaying every start date…</p>';
    $('check-out').classList.add('is-busy');
    try {
      const a = await call('audit', subj, { lo, hi, h, promised });
      $('check-out').classList.remove('is-busy');
      renderCheck(a);
    } catch (err) { $('check-out').innerHTML = `<div class="card"><p class="err">${esc(err.message)}</p></div>`; }
  });
}
function renderCheck(a) {
  const per = { 21: 'month', 63: 'quarter', 252: 'year' }[a.h];
  const promisedMiss = 1 - a.promised;
  const worse = a.missRate > promisedMiss * 1.25;
  const k = a.kupiec, A = planAmount();
  $('check-out').innerHTML = `
    <div class="ck-lead">
      <div class="ck-num">
        <p class="ck-k">${esc(subjectName())}, ${spct(a.lo)} to ${spct(a.hi)} over a ${per}, every start from ${fmtDate(a.from)} to ${fmtDate(a.to)}</p>
        <p class="ck-big ${worse ? 'hot' : 'cool'}">${pct(a.missRate, 0)}</p>
        <p class="ck-say">of ${per}s landed outside the range. The promise implied about ${pct(promisedMiss, 0)}.</p>
        <p class="verdict-line">${k.p < 0.05 ? `A statistically clear mismatch: on ${a.nonOverlap} separate ${per}s the miss rate ${k.rate > promisedMiss ? 'is above' : 'is below'} the promise (Kupiec p = ${pv(k.p)}).` : `Not statistically distinguishable from the promise on ${a.nonOverlap} separate ${per}s (Kupiec p = ${pv(k.p)}). With ${a.nonOverlap < 60 ? 'this few independent periods that is weak evidence either way' : 'this much data that is reassuring, but check when the misses happen'}.`}</p>
        <dl class="ck-dl">
          <div><dt>Fell below the low end</dt><dd>${pct(a.belowRate, 0)}</dd></div>
          <div><dt>Rose above the high end</dt><dd>${pct(a.aboveRate, 0)}</dd></div>
          <div><dt>Missed, starting in a recession</dt><dd class="${a.recessionMissRate > promisedMiss * 1.5 ? 'hot' : ''}">${Number.isFinite(a.recessionMissRate) ? pct(a.recessionMissRate, 0) : '–'}</dd></div>
          <div><dt>Worst ${per}, from ${fmtDate(a.worst.date)}</dt><dd class="hot">${pct(a.worst.R, 0)}</dd><dd class="lab">${smoney(A * a.worst.R)} on $${A.toLocaleString('en-US')}</dd></div>
        </dl>
      </div>
      <figure class="ck-visual">
        <div class="legend"><span><i class="sw band-ref"></i>The range you were told</span><span><i class="mk hit"></i>Inside</span><span><i class="mk x-both"></i>Outside</span></div>
        <div id="check-chart" class="chart"></div>
        <figcaption class="note">Each mark is one separate ${per}. Rates above use every trading day as a start date.</figcaption>
      </figure>
    </div>
    <div class="grid2">
      <section class="sec"><h3>Share of ${per}s inside the range, by decade</h3><div id="check-dec" class="chart"></div></section>
      <section class="sec"><h3>Why it breaks</h3>
        ${a.worstStreak.len > 1 ? `<p class="note">Longest run of start dates that all ended below the range: ${a.worstStreak.len} trading days, ${fmtDate(a.worstStreak.from)} to ${fmtDate(a.worstStreak.to)}. Misses arrive in clusters, which is when the range matters most.</p>` : ''}
        <p class="note">A fixed range ignores that risk changes over time. Isobar's forecast ranges move with it, for 21-day horizons; see the Forecast and Report card tabs. To see what a range means for money you will need on a date, use <a href="#/plan">Plan savings</a>.</p>
      </section>
    </div>`;
  outcomeChart($('check-chart'), a.outcomes, a.lo, a.hi, { h: $('check-chart').clientWidth > 560 ? 420 : 300 });
  coverageBars($('check-dec'), a.byDecade.map((d) => ({ name: `${d.dec}s`, v: 1 - d.rate, cls: 'b-main', n: d.n })), a.promised, { label: 'Coverage by decade' });
}

// ---------------- save / share / export ----------------
function saveAnalysis() {
  if (!state.res) return;
  const r = state.res;
  const s = {
    id: uid(), name: `${subjectName()} · ${MODELS.find((m) => m.id === state.model).short}`, created: new Date().toISOString(),
    subject: state.subject === 'upload' ? { type: 'upload', uploadId: state.uploadId } : { type: 'mix', raw: { ...state.raw }, preset: state.preset },
    model: state.model, alpha: state.alpha, bt: { ...state.bt },
    headline: { date: r.now.date, range: r.now.intervals.aci, textbook: r.now.intervals.textbook, textbookMiss: 1 - r.coverage.textbook.all.coverage, isobarMiss: 1 - r.coverage.aci.all.coverage, vol: r.now.sigma[state.model], sharpeDiff: r.backtest.sharpeDiff.est },
    spark: r.series.sigma[state.model].filter((_, i) => i % 63 === 0).map((v) => +v.toFixed(4)),
  };
  try { saved.add(s); updateCounts(); toast('Saved. Find it under Saved.'); } catch (err) { toast(err.message); }
}
async function shareLink() {
  const url = `${location.origin}${location.pathname}#/${state.route}?${encodeParams()}`;
  try { await navigator.clipboard.writeText(url); toast(state.subject === 'upload' ? 'Link copied. Imported data stays on this device, so it only opens here.' : 'Link copied. It opens this exact mix and settings.'); }
  catch { prompt('Copy this link', url); }
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const fileBase = () => `isobar-${subjectName().replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40)}`;
function exportCSV() {
  const r = state.res; if (!r) return; document.querySelector('.export').open = false;
  const s = r.series, head = ['date', 'next21_return', 'next21_realized_vol', ...MODELS.map((m) => `vol_${m.id}`), ...METHODS.flatMap((m) => [`${m.id}_lo`, `${m.id}_hi`])];
  const f = (v) => (Number.isFinite(v) ? +v.toFixed(6) : '');
  const lines = [head.join(',')];
  for (let i = 0; i < s.dates.length; i++) lines.push([s.dates[i], f(s.R[i]), f(s.y[i]), ...MODELS.map((m) => f(s.sigma[m.id][i])), ...METHODS.flatMap((m) => [f(s.lo[m.id][i]), f(s.hi[m.id][i])])].join(','));
  download(`${fileBase()}-forecasts.csv`, lines.join('\n'), 'text/csv');
  toast('CSV downloaded: one row per trading day, every model and range.');
}
function exportJSON() {
  const r = state.res; if (!r) return; document.querySelector('.export').open = false;
  const { series, ...rest } = r;
  const out = { app: 'isobar', generated: new Date().toISOString(), subject: subjectName(), weights: state.subject === 'mix' ? weights() : null, settings: { model: state.model, alpha: state.alpha, bt: state.bt }, results: { ...rest, backtest: { ...rest.backtest, series: undefined } } };
  download(`${fileBase()}-results.json`, JSON.stringify(out, null, 1), 'application/json');
}
function printReport() {
  // render every workspace pane so the printout is a complete report
  document.body.classList.add('printing');
  const prev = state.route;
  for (const p of ['forecast', 'report', 'lab']) { state.route = p; renderWorkspace(); }
  state.route = prev;
  document.querySelectorAll('.pane').forEach((p) => { p.dataset.wasHidden = p.hidden; if (p.dataset.pane !== 'check') p.hidden = false; });
  setTimeout(() => {
    window.print();
    document.body.classList.remove('printing');
    document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.dataset.wasHidden === 'true'; });
    renderWorkspace();
  }, 300);
}

// ---------------- saved page ----------------
function renderSaved() {
  const list = saved.list();
  $('saved-list').innerHTML = list.length ? `<div class="saved-grid">${list.map((s) => {
    const h = s.headline;
    return `<article class="saved-card" data-id="${s.id}">
      <input class="saved-name" value="${esc(s.name)}" aria-label="Name" />
      <p class="fine">Saved ${new Date(s.created).toLocaleDateString()} · data to ${fmtDate(h.date)} · ${pct(1 - s.alpha, 0)} ranges</p>
      <div class="saved-range"><b>${spct(h.range[0])} to ${spct(h.range[1])}</b><span>next 21 days (Isobar)</span></div>
      <div class="saved-spark" data-spark="${s.id}"></div>
      <dl><div><dt>Textbook missed</dt><dd>${pct(h.textbookMiss, 0)}</dd></div><div><dt>Isobar missed</dt><dd>${pct(h.isobarMiss, 0)}</dd></div><div><dt>Forecast vol</dt><dd>${pct(h.vol, 0)}</dd></div></dl>
      <div class="saved-actions"><button class="btn sm" data-open="${s.id}">Open</button><button class="linkbtn danger" data-del="${s.id}">Delete</button></div>
    </article>`;
  }).join('')}</div>` : `<div class="saved-empty"><p class="se-say">Nothing saved yet. Press <b>Save analysis</b> in the workspace and it appears here, on this device only. Three places to start:</p>
    <nav class="se-rows" aria-label="Start an analysis">
      <a href="#/plan"><b>Plan savings</b><span>Type an amount and when you need it. See what each mix did, after inflation.</span></a>
      <a href="#/forecast?w=MKT:60,BOND10:40"><b>A 60/40 portfolio</b><span>Next month's range, and how often the textbook range broke since 1974.</span></a>
      <a href="#/check"><b>Check a range you were shown</b><span>Type in what an adviser or calculator told you.</span></a>
    </nav></div>`;
  list.forEach((s) => { const el = document.querySelector(`[data-spark="${s.id}"]`); if (el && s.spark) sparkline(el, s.spark); });
  $('saved-list').onclick = (e) => {
    const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
    if (o) {
      const s = saved.list().find((x) => x.id === o.dataset.open);
      if (!s) return;
      if (s.subject.type === 'upload') { if (!uploads.get(s.subject.uploadId)) { toast('That imported series was deleted.'); return; } state.subject = 'upload'; state.uploadId = s.subject.uploadId; }
      else { state.subject = 'mix'; state.raw = s.subject.raw; state.preset = s.subject.preset; }
      state.model = s.model; state.alpha = s.alpha; state.bt = { ...s.bt };
      location.hash = `#/forecast?${encodeParams()}`;
    }
    if (d && confirm('Delete this saved analysis?')) { saved.remove(d.dataset.del); renderSaved(); updateCounts(); }
  };
  $('saved-list').onchange = (e) => { if (e.target.classList.contains('saved-name')) saved.rename(e.target.closest('[data-id]').dataset.id, e.target.value); };
  const ups = uploads.list();
  $('upload-manage').innerHTML = ups.length ? tbl(['Name', 'Range', 'Days', 'Source column', ''], ups.map((u) => ({ cells: [`<input class="saved-name sm" data-un="${u.id}" value="${esc(u.name)}" aria-label="Name" />`, `${fmtDate(u.dates[0])} – ${fmtDate(u.dates[u.dates.length - 1])}`, u.dates.length.toLocaleString(), esc(u.column || ''), `<button class="linkbtn" data-uopen="${u.id}">Analyze</button> · <button class="linkbtn danger" data-udel="${u.id}">Delete</button>`] }))) : '<p class="note">No imported series. <a href="#/import">Import one</a>.</p>';
  $('upload-manage').onclick = (e) => {
    const o = e.target.closest('[data-uopen]'), d = e.target.closest('[data-udel]');
    if (o) { state.subject = 'upload'; state.uploadId = o.dataset.uopen; location.hash = `#/forecast?${encodeParams()}`; }
    if (d && confirm('Delete this series and any analyses saved from it?')) { uploads.remove(d.dataset.udel); if (state.uploadId === d.dataset.udel) { state.subject = 'mix'; state.uploadId = null; } renderSaved(); updateCounts(); }
  };
  $('upload-manage').onchange = (e) => { if (e.target.dataset.un) uploads.rename(e.target.dataset.un, e.target.value); };
  $('backup-btn').onclick = () => download(`isobar-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup()), 'application/json');
  $('restore').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = restore(JSON.parse(await f.text())); toast(`Restored ${n.saved} analyses and ${n.uploads} series.`); renderSaved(); updateCounts(); }
    catch (err) { toast(err.message.includes('JSON') ? 'That file is not valid JSON.' : err.message); }
    e.target.value = '';
  };
}

// ---------------- import page ----------------
let parsed = null;
function renderImportIdle() {
  const drop = $('drop');
  if (drop.dataset.bound) return;
  drop.dataset.bound = 1;
  drop.onclick = () => $('file').click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) readFile(f); };
  $('file').onchange = (e) => { const f = e.target.files[0]; if (f) readFile(f); e.target.value = ''; };
  $('paste-go').onclick = () => handleText($('paste').value, 'Pasted series');
  $('sample-go').onclick = async () => { const t = await fetch('samples/sample-fund-prices.csv').then((r) => r.text()); handleText(t, 'Sample fund (70% tech / 30% Treasuries)'); };
}
async function readFile(f) {
  if (f.size > 20e6) { showImportError('That file is over 20 MB. Isobar expects one daily series.'); return; }
  handleText(await f.text(), f.name.replace(/\.(csv|txt)$/i, ''));
}
function showImportError(msg) { $('import-out').innerHTML = `<div class="sec error-card"><h3>Could not use that data</h3><p>${esc(msg)}</p><p class="note">Expected: a header row, a date column (YYYY-MM-DD, MM/DD/YYYY or DD/MM/YYYY) and one price or return column, one row per trading day.</p></div>`; }
function handleText(text, name) {
  try { parsed = { ...parseSeriesCSV(text), name }; }
  catch (err) { showImportError(err.message); return; }
  const p = parsed, n = p.returns.length;
  let s2 = 0; for (const v of p.returns) s2 += v * v;
  const vol = Math.sqrt((s2 / n) * 252);
  let w = 1; const wealth = p.returns.map((v) => (w *= 1 + v));
  $('import-out').innerHTML = `
    <div class="sec import-preview">
      <div class="sec-head"><h3>Read ${n.toLocaleString()} daily returns. Check it looks right.</h3></div>
      <label class="field">Name<input id="imp-name" value="${esc(name)}" maxlength="80" /></label>
      <dl class="kv"><div><dt>Period</dt><dd>${fmtDate(p.dates[0])} – ${fmtDate(p.dates[n - 1])} (${p.years.toFixed(1)} years)</dd></div>
        <div><dt>Read from</dt><dd>"${esc(p.column)}" as ${p.kind === 'price' ? 'prices' : 'returns'}</dd></div>
        <div><dt>Volatility</dt><dd>${pct(vol, 1)} a year</dd></div><div><dt>Growth of $1</dt><dd>$${wealth[n - 1].toFixed(2)}</dd></div></dl>
      ${p.warnings.map((x) => `<p class="warn">${esc(x)}</p>`).join('')}
      <div id="imp-chart" class="chart"></div>
      <button class="btn" id="imp-go">Save and analyze</button>
    </div>`;
  lineChart($('imp-chart'), p.dates, [{ name: name, ys: wealth, cls: 's-main', glow: true }], { logY: true, h: 260, yFmt: (v) => `$${v.toFixed(2)}`, label: 'Imported series, growth of $1', stride: Math.max(1, Math.floor(n / 1500)) });
  $('imp-go').onclick = () => {
    const u = { id: uid(), name: $('imp-name').value.trim() || name, created: new Date().toISOString(), dates: p.dates, returns: p.returns.map((v) => +v.toFixed(7)), column: p.column, kind: p.kind };
    try { uploads.add(u); } catch (err) { showImportError(err.message); return; }
    state.subject = 'upload'; state.uploadId = u.id; state.resSig = null;
    location.hash = `#/forecast?u=${u.id}`;
  };
}

// ---------------- boot ----------------
buildComposer();
route();
document.fonts?.ready.then(() => document.querySelectorAll('.fit, #plan-amt, #plan-h, #fc-amt').forEach((n) => fitWidth(n)));
