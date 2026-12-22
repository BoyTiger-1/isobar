// Parses a daily price or return history from CSV text (broker exports, fund NAV downloads,
// spreadsheet copies). Returns { dates:int[], returns:number[], kind, column, warnings } or throws
// an Error with a message written for the user.

const PRICE_COLS = ['adj close', 'adj_close', 'adjclose', 'adjusted close', 'close', 'nav', 'price', 'value', 'last', 'close/last'];
const RET_COLS = ['return', 'returns', 'ret', 'daily return', 'pct change', 'change %', 'change'];

function splitLine(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === sep && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseNumber(s) {
  if (s == null) return NaN;
  let t = String(s).trim().replace(/[$€£\s]/g, '');
  let pct = false;
  if (t.endsWith('%')) { pct = true; t = t.slice(0, -1); }
  if (/^\(.*\)$/.test(t)) t = '-' + t.slice(1, -1);
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else t = t.replace(/,/g, '');
  const v = t === '' || t === '-' || t.toLowerCase() === 'null' ? NaN : Number(t);
  return pct ? v / 100 : v;
}

// Returns a function string -> yyyymmdd int, choosing the format that fits every row.
function dateParser(samples) {
  const fmts = [
    [/^(\d{4})-(\d{1,2})-(\d{1,2})/, (m) => [m[1], m[2], m[3]]],
    [/^(\d{4})\/(\d{1,2})\/(\d{1,2})/, (m) => [m[1], m[2], m[3]]],
    [/^(\d{4})(\d{2})(\d{2})$/, (m) => [m[1], m[2], m[3]]],
    [/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/, (m) => [m[3], m[1], m[2]], 'mdy'],
    [/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/, (m) => [m[3], m[2], m[1]], 'dmy'],
  ];
  const valid = (y, mo, d) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2100;
  for (const [re, pick] of fmts) {
    const ok = samples.every((s) => { const m = re.exec(s); if (!m) return false; const [y, mo, d] = pick(m).map(Number); return valid(y, mo, d); });
    if (ok) return (s) => { const m = re.exec(s); const [y, mo, d] = pick(m).map(Number); return y * 10000 + mo * 100 + d; };
  }
  // ISO with time or month names: let Date try
  if (samples.every((s) => !Number.isNaN(Date.parse(s)))) {
    return (s) => { const d = new Date(Date.parse(s)); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
  }
  return null;
}

export function parseSeriesCSV(text, { minYears = 4 } = {}) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim().length);
  if (lines.length < 3) throw new Error('The file has fewer than 3 rows.');
  const sep = [',', ';', '\t'].map((s) => [s, splitLine(lines[0], s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const head = splitLine(lines[0], sep).map((h) => h.toLowerCase().replace(/^"|"$/g, ''));
  const rows = lines.slice(1).map((l) => splitLine(l, sep));
  let dateCol = head.findIndex((h) => /date|time|day/.test(h));
  if (dateCol < 0) dateCol = 0;
  let col = -1, kind = 'price';
  for (const name of PRICE_COLS) { col = head.indexOf(name); if (col >= 0) break; }
  if (col < 0) for (const name of RET_COLS) { const k = head.indexOf(name); if (k >= 0) { col = k; kind = 'return'; break; } }
  if (col < 0) {
    // fall back to the last numeric column
    for (let k = head.length - 1; k >= 0; k--) if (k !== dateCol && rows.slice(0, 20).every((r) => Number.isFinite(parseNumber(r[k])))) { col = k; break; }
  }
  if (col < 0) throw new Error('Could not find a price or return column. Name it "Close", "Adj Close", "NAV", "Price" or "Return".');
  const parse = dateParser(rows.slice(0, 200).map((r) => r[dateCol]).filter(Boolean));
  if (!parse) throw new Error(`Could not read the dates in column "${head[dateCol]}". Use YYYY-MM-DD.`);
  const warnings = [];
  let pts = [];
  for (const r of rows) {
    if (!r[dateCol]) continue;
    const d = parse(r[dateCol]), v = parseNumber(r[col]);
    if (Number.isFinite(d) && Number.isFinite(v)) pts.push([d, v]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  const dedup = [];
  for (const p of pts) { if (dedup.length && dedup[dedup.length - 1][0] === p[0]) dedup[dedup.length - 1] = p; else dedup.push(p); }
  pts = dedup;
  if (pts.length < 300) throw new Error(`Only ${pts.length} usable rows. Isobar needs daily data covering at least ${minYears} years.`);
  if (kind === 'price' && pts.some((p) => p[1] <= 0)) {
    if (pts.every((p) => Math.abs(p[1]) < 1)) kind = 'return';
    else throw new Error('Prices must be positive. If this column holds returns, name it "Return".');
  }
  let dates, returns;
  if (kind === 'price') {
    dates = pts.slice(1).map((p) => p[0]);
    returns = pts.slice(1).map((p, i) => p[1] / pts[i][1] - 1);
    if (head[col] === 'close') warnings.push('Used "Close". If dividends matter for this asset, an "Adj Close" column is more accurate.');
  } else {
    dates = pts.map((p) => p[0]);
    returns = pts.map((p) => p[1]);
    const big = returns.filter((x) => Math.abs(x) > 1).length;
    if (big > returns.length * 0.01) { returns = returns.map((x) => x / 100); warnings.push('Returns looked like percentages; divided by 100.'); }
  }
  // cadence check: daily data has a median gap of 1-3 calendar days
  const gaps = [];
  for (let i = 1; i < dates.length; i++) gaps.push((toTime(dates[i]) - toTime(dates[i - 1])) / 864e5);
  gaps.sort((a, b) => a - b);
  const med = gaps[Math.floor(gaps.length / 2)];
  if (med > 4) throw new Error(`These look like ${med >= 25 ? 'monthly' : 'weekly'} observations. Isobar's models need daily data.`);
  const years = (toTime(dates[dates.length - 1]) - toTime(dates[0])) / (365.25 * 864e5);
  if (years < minYears) throw new Error(`The history covers ${years.toFixed(1)} years. Isobar needs at least ${minYears}: one to warm up, one to fit, two to test.`);
  const extreme = returns.filter((x) => Math.abs(x) > 0.25).length;
  if (extreme) warnings.push(`${extreme} day(s) moved more than 25%. Check for splits or bad rows if this is not expected.`);
  return { dates, returns, kind, column: head[col], warnings, years };
}

function toTime(d) { return Date.UTC(Math.floor(d / 10000), Math.floor((d % 10000) / 100) - 1, d % 100); }
