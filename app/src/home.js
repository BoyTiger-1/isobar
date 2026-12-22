import { coverageBars, pct } from './charts.js';
import { loadSummary } from './main.js';

export async function renderHome(host) {
  if (!host.dataset.done) {
    host.dataset.done = 1;
    host.innerHTML = `
    <div class="home">
      <div class="home-hero">
        <p class="eyebrow">An open audit of investment risk ranges</p>
        <h1 class="display">The range you were shown<br />was <em>wrong more often</em><br />than it said.</h1>
        <p class="lede">Fact sheets, robo-advisers and retirement calculators describe risk with a bell curve and one long-run volatility number. Isobar replays 52 years of out-of-sample history to count how often those ranges missed, and when. Then it builds ranges that hold up, using volatility models, gradient-boosted trees and conformal prediction.</p>
        <div class="cta-row">
          <a class="btn big" href="#/forecast?w=MKT:60,BOND10:40">Start with a 60/40 portfolio</a>
          <a class="btn ghost big" href="#/import">Use my own fund's history</a>
        </div>
        <p class="fine">Free. Runs entirely in your browser. Educational, not advice.</p>
      </div>
      <div class="home-evidence card" id="home-evidence"><p class="note"><span class="spin"></span> Loading the 48-portfolio study…</p></div>
      <div class="paths">
        <a class="path" href="#/forecast"><span class="pn">01</span><h3>Forecast</h3><p>Pick any mix of US stocks, 12 industries, Treasuries and cash. See next month's calibrated range next to the textbook one, and every month since 1974 marked hit or miss.</p></a>
        <a class="path" href="#/check"><span class="pn">02</span><h3>Check a range</h3><p>Type in the range an adviser or calculator gave you ("−12% to +22% in a typical year"). Isobar tells you how often history broke it and in which decades.</p></a>
        <a class="path" href="#/report"><span class="pn">03</span><h3>Report card</h3><p>Six forecasting models and six interval methods scored with proper losses, Diebold-Mariano tests, Kupiec and Christoffersen coverage tests, and a holdout period.</p></a>
        <a class="path" href="#/lab"><span class="pn">04</span><h3>Decision lab</h3><p>Test one decision a forecast supports, with costs, bootstrap confidence intervals and a deflated Sharpe ratio that counts every setting you try.</p></a>
      </div>
      <div class="how">
        <h2 class="kicker">How a range is built</h2>
        <ol>
          <li><b>Forecast volatility.</b> Five models, each refit on a schedule using only past data: RiskMetrics EWMA, GARCH(1,1), HAR, and gradient-boosted trees trained on 120 random portfolios. Their equal-weight combination is the default.</li>
          <li><b>Standardize past surprises.</b> Every past month's return divided by the volatility forecast made before it. Only months that have fully happened are used.</li>
          <li><b>Take conformal quantiles.</b> The range is the empirical 5th and 95th percentile of those surprises, scaled by today's forecast. No bell-curve assumption.</li>
          <li><b>Adapt to misses.</b> Adaptive conformal inference widens the range after misses and narrows it after hits, so long-run coverage stays near the promise even when markets change.</li>
        </ol>
      </div>
    </div>`;
  }
  try {
    const sm = await loadSummary();
    const S = sm.summary, c = S.coverage;
    const ev = document.getElementById('home-evidence');
    if (ev.dataset.done) return;
    ev.dataset.done = 1;
    ev.innerHTML = `
      <div class="ev-text">
        <p class="eyebrow">What the audit found · ${S.nPortfolios} portfolios · ${String(S.period.intervalFrom).slice(0, 4)}–${String(S.period.to).slice(0, 4)}</p>
        <p class="ev-big">Textbook 90% ranges held <b>${pct(c.textbook.coverage, 0)}</b> of the time overall, and <b class="bad">${pct(c.textbook.recession, 0)}</b> in recessions. In the COVID crash, <b class="bad">${pct(c.textbook.crises.covid, 0)}</b>.</p>
        <p class="ev-big">Isobar's ranges held <b class="good">${pct(c.aci.coverage, 0)}</b> overall and <b class="good">${pct(c.aci.recession, 0)}</b> in recessions, at the cost of ranges about ${pct(c.aci.width / c.textbook.width - 1, 0)} wider on average.</p>
        <p class="note">Coverage = share of months where the next 21 trading days landed inside a range stated in advance. Mean across 8 preset and 40 random portfolios. Regenerate with <code>npm run evaluate</code>.</p>
      </div>
      <div class="ev-chart"><div class="legend"><span><i class="sw b-main"></i>Isobar</span><span><i class="sw b-ref"></i>Textbook</span></div><div id="home-bars" class="chart"></div></div>`;
    const rows = [['All months', 'coverage'], ['Recessions', 'recession'], ['Top-10% market stress', 'highVol']].flatMap(([n, k]) => [
      { name: n, v: c.aci[k], cls: 'b-main' }, { name: '', v: c.textbook[k], cls: 'b-ref' }]);
    for (const [id, n] of [['gfc', '2008 crisis'], ['covid', 'COVID crash']]) rows.push({ name: n, v: c.aci.crises[id], cls: 'b-main' }, { name: '', v: c.textbook.crises[id], cls: 'b-ref' });
    coverageBars(document.getElementById('home-bars'), rows, 0.9, { label: 'Coverage of 90% ranges, Isobar vs textbook' });
  } catch { /* evidence panel is optional */ }
}
