// The landing's timeline, carried into every inner page: one tick per non-overlapping month,
// height = what the portfolio did, coral = the month landed outside the textbook range.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (d) => `${MON[Math.floor(d / 100) % 100 - 1]} ${Math.floor(d / 1e4)}`;
const pc = (v, s = true) => `${v < 0 ? '−' : s ? '+' : ''}${Math.abs(v * 100).toFixed(1)}%`;

export function stormStrip(host, pts, { caption = '', onPick, start } = {}) {
  host.innerHTML = `<p class="strip-read"><span class="strip-cap"></span><output></output></p><div class="strip-box"><canvas aria-hidden="true"></canvas><input type="range" min="0" max="${pts.length - 1}" step="1" /></div>`;
  const cv = host.querySelector('canvas'), inp = host.querySelector('input'), out = host.querySelector('output');
  host.querySelector('.strip-cap').textContent = caption;
  inp.setAttribute('aria-label', `${caption}. Use arrow keys to move through the months.`);
  const abs = pts.map((p) => Math.abs(p[1])).sort((a, b) => a - b);
  const top = abs[Math.floor(abs.length * 0.985)] || 0.1;
  const missed = (p) => p[1] < p[2] || p[1] > p[3];
  function draw() {
    const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(2, devicePixelRatio || 1);
    if (!w) return;
    cv.width = w * d; cv.height = h * d;
    const x = cv.getContext('2d'); x.scale(d, d);
    const mid = h / 2, k = (h / 2 - 2) / top, n = pts.length;
    pts.forEach((p, i) => {
      const out = missed(p), X = (i / Math.max(1, n - 1)) * (w - 2) + 1, y = Math.max(-mid + 1, Math.min(mid - 1, -p[1] * k));
      x.fillStyle = out ? '#ff6a43' : 'rgba(205,224,242,.45)';
      x.fillRect(X, Math.min(mid, mid + y), out ? 1.6 : 1, Math.max(1, Math.abs(y)));
    });
  }
  function read(i) {
    const p = pts[i]; if (!p) return;
    const miss = missed(p);
    out.innerHTML = `<b>${month(p[0])}</b> textbook ${pc(p[2])} to ${pc(p[3])}, next month ${miss ? '<em>' : ''}${pc(p[1])}${miss ? ' outside</em>' : ' inside'}`;
    inp.style.setProperty('--p', i / Math.max(1, pts.length - 1));
    inp.setAttribute('aria-valuetext', out.textContent);
  }
  inp.addEventListener('input', () => { read(+inp.value); onPick && onPick(pts[+inp.value], +inp.value); });
  const i0 = start != null ? start : pts.length - 1;
  inp.value = i0; read(i0);
  draw();
  if (host._ro) host._ro.disconnect();
  host._ro = new ResizeObserver(draw); host._ro.observe(cv);
  const misses = pts.filter(missed).length;
  return { misses, n: pts.length };
}

/** Non-overlapping monthly points from a workspace result: [date, R, textbook lo, textbook hi]. */
export function monthlyPoints(series, from) {
  const pts = [];
  let i0 = series.dates.findIndex((d) => d >= from);
  if (i0 < 0) return pts;
  for (let i = i0; i < series.dates.length; i += 21) {
    const R = series.R[i], lo = series.lo.textbook[i], hi = series.hi.textbook[i];
    if (Number.isFinite(R) && Number.isFinite(lo)) pts.push([series.dates[i], R, lo, hi]);
  }
  return pts;
}

/** Size an inline input or select to the text it shows, so a sentence with blanks reads as a sentence. */
let mctx = null;
export function fitWidth(node, text) {
  const cs = getComputedStyle(node);
  mctx = mctx || document.createElement('canvas').getContext('2d');
  mctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const t = text != null ? text : node.tagName === 'SELECT' ? node.options[node.selectedIndex]?.text || '' : node.value;
  const ls = parseFloat(cs.letterSpacing) || 0;
  node.style.width = `${Math.ceil(mctx.measureText(t || '0').width + ls * t.length + parseFloat(cs.fontSize) * 0.12)}px`;
}
export function fitAll(root) { root.querySelectorAll('.fit').forEach((n) => fitWidth(n)); }
