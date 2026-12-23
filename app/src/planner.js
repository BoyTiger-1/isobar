// "Plan savings": what happened to money left in each mix for as long as you will leave it.
// Pure history from the public data; no model, no recommendation.
import { HORIZONS, PLAN_MIXES } from './engine/plan.js';
import { el, showTip, hideTip, lin, niceTicks } from './charts.js';
import { fitWidth } from './glow.js';

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthYear = (d) => `${MON[Math.floor(d / 100) % 100 - 1]} ${Math.floor(d / 1e4)}`;
const shortMY = (d) => `${MON[Math.floor(d / 100) % 100 - 1].slice(0, 3)} ${Math.floor(d / 1e4)}`;
const money = (v) => `${v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
const P0 = (v) => `${Math.round(v * 100)}%`;
const months = (days) => Math.max(1, Math.round(days / 21));
const inWords = (k) => (k === 1 ? 'one' : k);

const plan = { amount: 10000, h: 252, mix: 's6040', real: true, res: null, sig: null };
try { const a = +localStorage.getItem('isobar.amount'); if (a > 0) plan.amount = a; } catch {}

export function planParams() {
  return `amt=${plan.amount}&h=${plan.h}&mix=${plan.mix}${plan.real ? '' : '&real=0'}`;
}
function applyPlanParams(q) {
  const p = new URLSearchParams(q || '');
  if (+p.get('amt') > 0) plan.amount = Math.min(1e9, Math.round(+p.get('amt')));
  if (HORIZONS.find((x) => x.h === +p.get('h'))) plan.h = +p.get('h');
  if (p.get('mix')) plan.mix = p.get('mix');
  if (p.get('real') === '0') plan.real = false; else if (p.get('real') === '1') plan.real = true;
}
export const planAmount = () => plan.amount;
export function setPlanAmount(v) { if (v > 0) { plan.amount = Math.round(v); try { localStorage.setItem('isobar.amount', plan.amount); } catch {} } }

let ctx = null;
export function renderPlan(host, query, { call, toast, customMix }) {
  ctx = { call, toast, customMix, host };
  applyPlanParams(query);
  if (!host.dataset.built) build(host);
  sync();
  run();
}

function build(host) {
  host.dataset.built = 1;
  host.innerHTML = `
  <div class="plan-top">
  <form class="plan-q" id="plan-form" onsubmit="return false">
    <h1>I have <label class="money-in"><span aria-hidden="true">$</span><input id="plan-amt" inputmode="numeric" autocomplete="off" aria-label="Amount in dollars" /></label>
      that I will need in <label class="sel-in"><select id="plan-h" aria-label="When you will need it">${HORIZONS.map((x) => `<option value="${x.h}">${x.name}</option>`).join('')}</select></label>.</h1>
    <div class="plan-opts" role="group" aria-label="Count money as">
      <span>Count it</span>
      <button type="button" data-real="1">after inflation</button>
      <button type="button" data-real="0">in dollars on paper</button>
    </div>
  </form>
  <p class="plan-lede" id="plan-lede" aria-live="polite"></p>
  </div>
  <div class="beams-wrap">
    <div class="beams" id="beams"></div>
    <div class="beam-axis" id="beam-axis" aria-hidden="true"></div>
    <p class="plan-key"><span><i class="k-beam"></i>Where the money ended, brighter where more start dates landed (middle 98%)</span><span><i class="k-med"></i>Typical result</span><span><i class="k-worst"></i>Worst start date</span><span><i class="k-in"></i>What you put in</span></p>
  </div>
  <section class="replay">
    <h2 id="replay-h">Live through the worst of it</h2>
    <p class="replay-sub" id="replay-sub"></p>
    <div class="crises" id="crises"></div>
  </section>
  <section class="takeaway">
    <h2>Keep this.</h2>
    <div class="take-row">
      <button class="btn" id="plan-print">Print this page</button>
      <button class="btn ghost" id="plan-link">Copy a link to it</button>
      <a class="btn ghost" id="plan-open" href="#/forecast">See next month's range for this mix</a>
    </div>
    <p class="take-note">The link opens these exact numbers for anyone. Nothing you typed is stored anywhere but this browser.</p>
  </section>
  <section class="limits" id="plan-limits"></section>`;
  const $ = (id) => host.querySelector('#' + id);
  const amt = $('plan-amt');
  amt.addEventListener('input', () => {
    const v = +amt.value.replace(/[^0-9.]/g, '');
    fitWidth(amt);
    if (v > 0) { setPlanAmount(Math.min(1e9, v)); syncUrl(); draw(); }
  });
  amt.addEventListener('blur', () => { amt.value = plan.amount.toLocaleString('en-US'); fitWidth(amt); });
  $('plan-h').onchange = (e) => { plan.h = +e.target.value; fitWidth(e.target); syncUrl(); run(); };
  host.querySelector('.plan-opts').onclick = (e) => { const b = e.target.closest('[data-real]'); if (!b) return; plan.real = b.dataset.real === '1'; sync(); syncUrl(); run(); };
  $('beams').onclick = (e) => { const b = e.target.closest('[data-mix]'); if (!b) return; plan.mix = b.dataset.mix; syncUrl(); draw(); };
  $('plan-print').onclick = () => { document.body.classList.add('printing-plan'); setTimeout(() => { window.print(); document.body.classList.remove('printing-plan'); }, 120); };
  $('plan-link').onclick = async () => {
    const url = `${location.origin}${location.pathname}#/plan?${planParams()}`;
    try { await navigator.clipboard.writeText(url); ctx.toast('Link copied. It opens this amount, time and mix.'); } catch { prompt('Copy this link', url); }
  };
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (document.body.dataset.route === 'plan') draw(); }, 150); });
}

function sync() {
  const $ = (id) => ctx.host.querySelector('#' + id);
  const amt = $('plan-amt'); if (document.activeElement !== amt) { amt.value = plan.amount.toLocaleString('en-US'); fitWidth(amt); }
  $('plan-h').value = String(plan.h); fitWidth($('plan-h'));
  ctx.host.querySelectorAll('[data-real]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.real === '1') === plan.real)));
}
function syncUrl() { if (document.body.dataset.route === 'plan') history.replaceState(null, '', `#/plan?${planParams()}`); }

function mixes() {
  const list = PLAN_MIXES.map((m) => ({ ...m }));
  const c = ctx.customMix && ctx.customMix();
  if (c && !list.some((m) => JSON.stringify(m.w) === JSON.stringify(c.w))) list.push({ id: 'yours', name: 'Your mix', sub: c.name, w: c.w });
  return list;
}

async function run() {
  const ms = mixes();
  const sig = JSON.stringify([plan.h, plan.real, ms.map((m) => m.w)]);
  if (plan.sig === sig && plan.res) { draw(); return; }
  const host = ctx.host;
  host.classList.add('is-busy');
  if (!plan.res) host.querySelector('#plan-lede').textContent = 'Replaying every start date since 1962…';
  try {
    const res = await ctx.call('plan', { type: 'mix' }, { mixes: ms, h: plan.h, real: plan.real });
    plan.res = res; plan.sig = sig;
  } catch (err) {
    host.querySelector('#plan-lede').innerHTML = `<span class="err">Could not load the history: ${err.message}. Reload the page to try again.</span>`;
    host.classList.remove('is-busy'); return;
  }
  host.classList.remove('is-busy');
  draw();
}

function draw() {
  const res = plan.res; if (!res) return;
  const host = ctx.host, $ = (id) => host.querySelector('#' + id);
  const A = plan.amount, rows = res.rows;
  if (!rows.find((r) => r.id === plan.mix)) plan.mix = 's6040';
  const sel = rows.find((r) => r.id === plan.mix), o = sel.out;
  const hz = HORIZONS.find((x) => x.h === plan.h).name;
  const lossWord = plan.real ? 'less buying power than it started with' : 'fewer dollars than it started with';
  const tm = plan.real ? ' in today’s money' : '';
  const y0 = Math.floor(o.from / 1e4);
  const cash = rows.find((r) => r.id === 'cash');
  $('plan-lede').innerHTML = `Put ${money(A)} into <b>${sel.name.toLowerCase()}</b> and leave it for ${hz}. Of the ${o.n.toLocaleString()} trading days since ${y0} you could have started on, 9 in 10 ended between <b>${money(A * (1 + o.p5))}</b> and <b>${money(A * (1 + o.p95))}</b>${tm}. <span class="loss">${P0(o.pLoss)}</span> ended with ${lossWord}. The worst start, ${monthYear(o.worst.date)}, left ${money(A * (1 + o.worst.R))}.`
    + (plan.real && cash && sel.id !== 'cash' && cash.out.pLoss > 0.2 ? ` <span class="aside">Cash is not free of this: held for ${hz}, it lost buying power to inflation ${P0(cash.out.pLoss)} of the time.</span>` : '');

  // shared scale in ending dollars
  const W = $('beams').clientWidth;
  const narrow = W < 640;
  const bw = narrow ? W : Math.max(200, W - 260 - 200);
  let lo = Infinity, hi = -Infinity;
  for (const r of rows) { lo = Math.min(lo, r.out.worst.R, r.out.q[1]); hi = Math.max(hi, r.out.q[99]); }
  lo = Math.min(lo, -0.02); hi = Math.max(hi, 0.02);
  const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
  const x = lin(lo, hi, 6, bw - 6);
  $('beams').innerHTML = rows.map((r) => `<button class="beam ${r.id === plan.mix ? 'on' : ''}" data-mix="${r.id}" aria-pressed="${r.id === plan.mix}">
      <span class="b-name"><b>${r.name}</b><small>${r.sub}</small></span>
      <span class="b-viz" data-viz="${r.id}"></span>
      <span class="b-loss"><b class="${r.out.pLoss > 0.15 ? 'hot' : ''}">${P0(r.out.pLoss)}</b><small>of start dates ended with ${plan.real ? 'less buying power' : 'fewer dollars'}</small></span>
    </button>`).join('');
  for (const r of rows) {
    const host2 = host.querySelector(`[data-viz="${r.id}"]`), H = r.id === plan.mix ? 74 : 46, mid = r.id === plan.mix ? 28 : H / 2;
    const svg = el('svg', { viewBox: `0 0 ${bw} ${H}`, width: bw, height: H, role: 'img', 'aria-label': `${r.name}: 9 in 10 ended between ${money(A * (1 + r.out.p5))} and ${money(A * (1 + r.out.p95))}; worst ${money(A * (1 + r.out.worst.R))}` }, host2);
    const q = r.out.q;
    // density: narrow gaps between neighbouring percentiles mean many start dates landed there
    const dens = []; for (let k = 1; k < 99; k++) dens.push(0.01 / Math.max(1e-6, q[k + 1] - q[k]));
    const sm = dens.map((_, k) => { let a = 0, c = 0; for (let j = Math.max(0, k - 3); j <= Math.min(dens.length - 1, k + 3); j++) { a += dens[j]; c++; } return a / c; });
    const dmax = Math.max(...sm);
    const g = el('g', { class: 'beam-g' }, svg);
    for (let k = 1; k < 99; k++) {
      const x0 = x(q[k]), x1 = Math.max(x(q[k + 1]), x0 + 0.6), a = Math.sqrt(sm[k - 1] / dmax);
      el('rect', { x: x0, width: x1 - x0, y: mid - 11, height: 22, class: 'beam-cell', 'fill-opacity': (0.12 + 0.88 * a).toFixed(3) }, g);
    }
    el('rect', { x: x(q[1]), width: Math.max(1, x(q[99]) - x(q[1])), y: mid - 11, height: 22, class: 'beam-bloom' }, svg);
    el('line', { x1: x(0), x2: x(0), y1: 0, y2: H, class: 'beam-in' }, svg);
    el('line', { x1: x(r.out.median), x2: x(r.out.median), y1: mid - 14, y2: mid + 14, class: 'beam-med' }, svg);
    const wx = x(r.out.worst.R);
    if (r.out.worst.R < 0) el('circle', { cx: wx, cy: mid, r: 10, class: 'halo' }, svg);
    el('circle', { cx: wx, cy: mid, r: 3.6, class: r.out.worst.R < 0 ? 'beam-worst' : 'beam-worst ok' }, svg);
    if (r.id === plan.mix) {
      const lab = (v, t, anchor) => { el('text', { x: x(v), y: mid + 34, 'text-anchor': anchor, class: 'beam-lab' }, svg).textContent = t; };
      lab(r.out.p5, money(A * (1 + r.out.p5)), 'end');
      lab(r.out.median, money(A * (1 + r.out.median)), 'middle');
      lab(r.out.p95, money(A * (1 + r.out.p95)), 'start');
    }
    svg.addEventListener('mousemove', (evt) => showTip(`<b>${r.name}, ${hz}</b><div class="tip-sub">${r.out.n.toLocaleString()} start dates, ${r.out.nonOverlap} separate ${hz} periods${plan.real ? ', after inflation' : ''}</div>
      <div class="tip-row"><span>1 in 20 did worse than</span><b>${money(A * (1 + r.out.p5))}</b></div>
      <div class="tip-row"><span>Typical</span><b>${money(A * (1 + r.out.median))}</b></div>
      <div class="tip-row"><span>1 in 20 did better than</span><b>${money(A * (1 + r.out.p95))}</b></div>
      <div class="tip-row"><span>Worst (${shortMY(r.out.worst.date)})</span><b>${money(A * (1 + r.out.worst.R))}</b></div>
      <div class="tip-row"><span>Ended below ${money(A)}</span><b>${P0(r.out.pLoss)}</b></div>`, evt));
    svg.addEventListener('mouseleave', hideTip);
  }
  // axis in ending dollars
  const ax = $('beam-axis'); ax.innerHTML = '';
  ax.style.marginLeft = narrow ? '0' : '260px';
  const asv = el('svg', { viewBox: `0 0 ${bw} 26`, width: bw, height: 26 }, ax);
  const ticks = niceTicks(A * (1 + lo), A * (1 + hi), narrow ? 4 : 7);
  for (const t of ticks) el('text', { x: x(t / A - 1), y: 16, 'text-anchor': 'middle', class: 'axis' }, asv).textContent = money(t);

  // crisis replay for the selected mix
  const cr = sel.crises;
  $('replay-h').textContent = `${sel.name}, through six real crises`;
  $('replay-sub').textContent = `${money(A)} put in the day before each one began${plan.real ? ', counted in money of that day (after inflation)' : ''}. The low is the lowest point inside the crisis window; then we follow the money until it is back. Each line runs from the start to that day, so the time spans differ; the height scale is shared.`;
  $('crises').innerHTML = cr.map((c) => `<article class="crisis">
      <h3>${c.name}</h3>
      <div class="c-viz" data-c="${c.id}"></div>
      <p class="c-low">${c.neverDown ? `<span class="calm">Never below ${money(A)}</span>` : `Low <b>${money(A * (1 + c.trough))}</b> in ${shortMY(c.troughDate)}`}</p>
      <p class="c-back">${c.neverDown ? 'Nothing to wait for.' : c.recovered ? `Back to ${money(A)} after ${inWords(months(c.daysToRecover))} month${months(c.daysToRecover) === 1 ? '' : 's'}, in ${shortMY(c.recoverDate)}.` : `<span class="hot">Not back yet</span> after ${months(c.daysToRecover)} months (data ends ${shortMY(res.dataEnd)}).`}</p>
    </article>`).join('');
  const yLo = Math.min(0.98, ...cr.flatMap((c) => c.path)), yHi = Math.max(1.02, ...cr.map((c) => Math.min(1.3, Math.max(...c.path))));
  for (const c of cr) miniPath(host.querySelector(`[data-c="${c.id}"]`), c.path, yLo, yHi);
  const w = sel.w;
  $('plan-open').href = `#/forecast?w=${Object.entries(w).map(([k, v]) => `${k}:${+(v * 100).toFixed(1)}`).join(',')}`;
  $('plan-limits').innerHTML = `<h2>What this cannot tell you</h2><ul>
    <li>It is the past: United States, start dates from ${y0} to ${Math.floor(o.to / 1e4)}. What comes next can be worse than anything here.</li>
    <li>The data holds only ${o.nonOverlap} separate periods of ${hz}. Every trading day is used as a start, so neighbouring starts share most of their path; the worst cases rest on a handful of real events.</li>
    <li>No fees, taxes or fund tracking error. Mixes are rebalanced every day. Bonds are a constructed 10-year Treasury; cash is 3-month Treasury bills.${plan.real ? ' Inflation is the US consumer price index (BLS CPI-U).' : ''}</li>
    <li>It does not know your goals, your other money or your job. It is not advice to buy or sell anything.</li></ul>`;
}

function miniPath(host, path, yLo, yHi) {
  const W = Math.max(180, host.clientWidth), H = 92;
  host.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, 'aria-hidden': 'true' }, host);
  const lo = yLo, hi = Math.max(yHi, ...path);
  const x = lin(0, path.length - 1, 1, W - 1), y = lin(lo, hi, H - 4, 4);
  const d = path.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const clip = `c${Math.random().toString(36).slice(2, 7)}`;
  el('rect', { x: 0, y: y(1), width: W, height: H - y(1) }, el('clipPath', { id: clip }, el('defs', {}, svg)));
  el('path', { d: `${d}L${x(path.length - 1)},${y(1)}L${x(0)},${y(1)}Z`, class: 'c-under', 'clip-path': `url(#${clip})` }, svg);
  el('line', { x1: 0, x2: W, y1: y(1), y2: y(1), class: 'beam-in' }, svg);
  el('path', { d, class: 'ln ln-glow s-main' }, svg);
  el('path', { d, class: 'ln s-main' }, svg);
}
