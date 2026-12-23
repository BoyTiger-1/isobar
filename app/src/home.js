import { loadSummary } from './main.js';
import './home.css';

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day = (d) => `${MON[Math.floor(d / 100) % 100 - 1]} ${d % 100}, ${Math.floor(d / 1e4)}`;
const pc = (v, s = false) => `${v < 0 ? '−' : s ? '+' : ''}${Math.abs(v * 100).toFixed(1)}%`;
const P0 = (v) => `${Math.round(v * 100)}%`;

export async function renderHome(host) {
  if (host.dataset.done) return;
  host.dataset.done = 1;
  host.innerHTML = `
  <canvas class="sky" id="sky" aria-hidden="true"></canvas>
  <div class="scene s-open" data-scene="open">
    <h1>Your risk range breaks when you need it.</h1>
    <div class="open-foot">
      <p>52 years of a 60/40 portfolio, month by month. The pipe is the textbook range investors are usually shown. The light is the range Isobar forecast. Red marks are months that landed outside the pipe.</p>
      <a class="go" href="#/forecast?w=MKT:60,BOND10:40">Try it on a portfolio</a>
    </div>
  </div>
  <div class="scene s-case" data-scene="case"><div class="case-text" id="case"></div></div>
  <div class="scene s-after" data-scene="after"><div class="case-text" id="after"></div></div>
  <div class="scene s-count" data-scene="count"><div id="count"></div></div>
  <div class="s-tools">
    <h2>Now test the range you were given.</h2>
    <nav class="rows" aria-label="Tools">
      <a href="#/plan"><b>Plan savings</b><span>Type an amount and when you need it. See what each mix did to that money since 1962, after inflation.</span></a>
      <a href="#/check"><b>Check a range</b><span>Type in what an adviser or calculator told you. See how often history broke it.</span></a>
      <a href="#/forecast"><b>Forecast</b><span>Pick any mix of US stocks, industries, Treasuries and cash. Get next month's range.</span></a>
      <a href="#/import"><b>Use your own fund</b><span>Drop in a price file. It is read in your browser and never uploaded.</span></a>
      <a href="#/report"><b>Report card</b><span>Every model and method, scored, including the ones that failed.</span></a>
      <a href="#/lab"><b>Decision lab</b><span>Try to act on the forecast, with costs. Every setting you try counts against you.</span></a>
    </nav>
  </div>
  <div class="scrub" id="scrub">
    <output id="read" for="year"></output>
    <canvas id="ticks" aria-hidden="true"></canvas>
    <input id="year" type="range" min="0" value="0" step="1" aria-label="Move through the months from 1974 to 2026" />
  </div>
  <div class="pin" id="pin" aria-hidden="true"><i></i><span></span></div>`;

  const $ = (id) => host.querySelector('#' + id);
  const data = await (await fetch(`${import.meta.env.BASE_URL}data/hero.json`)).json();
  const pts = data.s6040.points, n = pts.length;
  const idx = pts.findIndex((p) => p[0] === 20080911), c = pts[idx], a = pts[idx + 1], a2 = pts[idx + 2];

  $('case').innerHTML = `<h2>${day(c[0]).replace(/ \d+,/, '')}</h2>
    <p>The textbook said a 60/40 portfolio would land between ${pc(c[2])} and ${pc(c[3], true)} over the next month.</p>
    <p class="hit">It lost ${pc(Math.abs(c[1]))}.</p>
    <p>Isobar's range, ${pc(c[4])} to ${pc(c[5], true)}, missed that month too.</p>`;
  $('after').innerHTML = `<h2>One month later</h2>
    <p>The textbook range had barely moved: ${pc(a[2])} to ${pc(a[3], true)}.</p>
    <p>Isobar's had opened to ${pc(a[4])} to ${pc(a[5], true)}, and by ${day(a2[0]).replace(/ \d+,/, '')} to ${pc(a2[4])} to ${pc(a2[5], true)}.</p>`;
  loadSummary().then(({ summary: S }) => {
    const t = S.coverage.textbook, o = S.coverage.aci;
    $('count').innerHTML = `<h2>A 90% range should hold in 90% of months.</h2>
      <table><caption>Share of months each range held, average of ${S.nPortfolios} portfolios, ${String(S.period.intervalFrom).slice(0, 4)} to ${String(S.period.to).slice(0, 4)}</caption>
      <thead><tr><td></td><th scope="col">Textbook</th><th scope="col">Isobar</th></tr></thead><tbody>
      ${[['All months', t.coverage, o.coverage], ['Recessions', t.recession, o.recession], ['COVID crash', t.crises.covid, o.crises.covid]].map(([l, x, y]) => `<tr><th scope="row">${l}</th><td class="${x < 0.8 ? 'low' : ''}">${P0(x)}</td><td class="${y < 0.8 ? 'low' : ''}">${P0(y)}</td></tr>`).join('')}
      </tbody></table><p>Isobar's ranges are ${P0(o.width / t.width - 1)} wider on average. That is the price of being right about the odds.</p>`;
  }).catch(() => {});

  // ---- timeline ----
  const input = $('year'), ticks = $('ticks'); input.max = n - 1;
  function drawTicks() {
    const w = ticks.clientWidth, h = ticks.clientHeight, d = Math.min(2, devicePixelRatio); ticks.width = w * d; ticks.height = h * d;
    const x = ticks.getContext('2d'); x.scale(d, d); const mid = h / 2;
    pts.forEach((p, i) => { const out = p[1] < p[2] || p[1] > p[3], X = i / (n - 1) * w; x.fillStyle = out ? '#ff5c33' : 'rgba(205,224,242,.42)'; const y = -p[1] * h * 2.6; x.fillRect(X, Math.min(mid, mid + y), out ? 1.6 : 1, Math.max(1, Math.abs(y))); });
  }
  function readout(i) {
    const p = pts[i], out = p[1] < p[2] || p[1] > p[3];
    $('read').innerHTML = `<b>${day(p[0]).replace(/ \d+,/, '')}</b> textbook ${pc(p[2])} to ${pc(p[3], true)}, next month ${out ? '<em>' : ''}${pc(p[1], true)}${out ? ' missed</em>' : ' held'}`;
    input.style.setProperty('--p', i / (n - 1)); input.value = i; input.setAttribute('aria-valuetext', $('read').textContent);
  }
  drawTicks(); const start = idx - 11; readout(start);

  // ---- space ----
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let sc; try { const { createScene } = await import('./scene.js'); sc = createScene($('sky'), pts); } catch { host.classList.add('no-gl'); return; }
  const narrow = () => innerWidth < innerHeight;
  const V = {
    open: (m) => ({ m, x: narrow() ? -13 : -17, y: 7.5, back: 9, lx: narrow() ? -1 : -5, ly: narrow() ? -1 : 2.6, ahead: 26, far: 120 }),
    case: () => ({ m: idx, x: -15, y: 0.5, back: 9, lx: narrow() ? 0 : -5.5, ly: narrow() ? -7 : -3.5, ahead: 3, far: 80 }),
    after: () => ({ m: idx + 3, x: 17, y: 2, back: 17, lx: narrow() ? 0 : 6, ly: narrow() ? -7 : -5.5, ahead: 1, far: 95 }),
    count: () => ({ m: n * 0.5, x: narrow() ? 330 : 176, y: 8, back: 0, lx: 0, ly: narrow() ? -40 : -6, ahead: 0, far: 420 }),
  };
  let sceneName = 'open', m = start, live = true;
  sc.aim(V.open(m), true);
  if (!still) { sc.aim(V.open(m - 46), true); sc.aim(V.open(m)); }
  input.addEventListener('input', () => { m = +input.value; readout(m); if (sceneName !== 'open') scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' }); sc.aim(V.open(m), still); wake(); });
  const secs = [...host.querySelectorAll('.scene')];
  function onScroll() {
    const y = innerHeight * 0.55; let name = 'open'; for (const s of secs) if (s.getBoundingClientRect().top < y) name = s.dataset.scene;
    const end = secs.at(-1).getBoundingClientRect().bottom; host.classList.toggle('past', end < innerHeight * 0.5);
    if (name !== sceneName) { sceneName = name; host.dataset.at = name; sc.aim(name === 'open' ? V.open(m) : V[name](), still); }
    wake();
  }
  host.dataset.at = 'open';
  const pin = $('pin'); let raf = 0, last = 0;
  function tick(t) {
    raf = 0; if (document.body.dataset.route !== 'home') return;
    const more = sc.frame(Math.min(0.05, (t - last) / 1000 || 0.016)); last = t;
    if (sceneName === 'case') { const p = sc.project(idx); pin.style.transform = `translate(${p.x}px,${p.y}px)`; pin.querySelector('span').textContent = pc(c[1]); pin.classList.toggle('on', p.ok); pin.classList.toggle('flip', p.x > innerWidth - 170); } else pin.classList.remove('on');
    if (more) wake();
  }
  function wake() { if (!raf && !document.hidden) { raf = requestAnimationFrame(tick); } }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => { sc.size(); drawTicks(); if (sceneName !== 'open') sc.aim(V[sceneName]()); wake(); });
  addEventListener('hashchange', () => { if (document.body.dataset.route === 'home') { sc.size(); wake(); } });
  if (!still) addEventListener('pointermove', (e) => { sc.pointer(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1); wake(); }, { passive: true });
  onScroll(); wake();
}
