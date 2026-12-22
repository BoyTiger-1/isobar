export function renderMethods(host) {
  host.innerHTML = `
  <article class="narrow">
    <p class="eyebrow">Method &amp; limits</p>
    <h1 class="page-title">How Isobar works, and where it breaks</h1>
    <nav class="toc" aria-label="On this page"><a href="#/methods" data-jump="m-data">Data</a><a href="#/methods" data-jump="m-models">Models</a><a href="#/methods" data-jump="m-ranges">Ranges</a><a href="#/methods" data-jump="m-eval">Evaluation</a><a href="#/methods" data-jump="m-lab">Decision lab</a><a href="#/methods" data-jump="m-upload">Your data</a><a href="#/methods" data-jump="m-limits">Limits</a><a href="#/methods" data-jump="m-credits">Credits</a></nav>

    <h2 id="m-data">Data</h2>
    <p>Daily total returns from 2 July 1962 to 30 October 2026, 16,317 trading days.</p>
    <ul>
      <li><b>US stock market and 12 industry portfolios</b> (value-weighted): Kenneth R. French Data Library, built from CRSP. Industry portfolios are re-formed each June, so they do not suffer from survivorship of individual stocks.</li>
      <li><b>T-bills</b>: the one-month T-bill rate in the same library.</li>
      <li><b>10-year Treasury</b>: constructed from the FRED constant-maturity yield (DGS10) as a par bond: yesterday's yield accrues as carry, and price change comes from modified duration and convexity at yesterday's yield. Annualized 5.8% return and 7.2% volatility over the sample, close to published total-return indexes, but an approximation.</li>
      <li><b>Rates and recessions</b>: 3-month T-bill (DTB3) and NBER recession dates (USREC) from FRED.</li>
    </ul>
    <p>A portfolio is a fixed-weight mix rebalanced daily. <code>research/build_data.py</code> downloads every file, records SHA-256 hashes, and rebuilds the panel.</p>

    <h2 id="m-models">Volatility models</h2>
    <p>The target is the realized volatility of the next 21 trading days, annualized. A forecast made at the close of day <i>t</i> uses returns through day <i>t</i> only. Parameters are re-estimated on a schedule with data through the previous trading day; nothing is fit on the evaluation period.</p>
    <table><thead><tr><th>Model</th><th>What it does</th><th>Refit</th></tr></thead><tbody>
      <tr><td>Trailing 1-year</td><td>Standard deviation of the last 252 days. The baseline most tools use.</td><td>daily</td></tr>
      <tr><td>RiskMetrics EWMA</td><td>Exponentially weighted variance, λ = 0.94.</td><td>none</td></tr>
      <tr><td>GARCH(1,1)</td><td>Gaussian quasi-likelihood with variance targeting, Nelder-Mead on a 10-year rolling window; 21-day forecast sums the mean-reverting path.</td><td>yearly</td></tr>
      <tr><td>HAR</td><td>Regression of log future volatility on log 5-, 22- and 66-day volatility (Corsi 2009), lognormal mean correction.</td><td>yearly, expanding</td></tr>
      <tr><td>Boosted trees</td><td>scikit-learn histogram gradient boosting with gamma deviance (equal to 2 × QLIKE) on the ratio of future to trailing variance. 8 volatility features. Trained on 120 random portfolios, sampled every 5 days.</td><td>every 5 years</td></tr>
      <tr><td>Combination</td><td>Geometric mean of HAR, GARCH and trees. Fixed equal weights, not tuned.</td><td>n/a</td></tr>
    </tbody></table>
    <p><b>A disclosed revision.</b> The first boosted-tree model used 14 features, including rate levels and past returns, and squared error on log volatility. It lost to HAR and to EWMA over 1972–2026. Because that was seen on the full period, the replacement was chosen using 1972–1989 only (<code>research/dev_select.py</code>, 8 variants). Rows from different portfolios on the same date are near-duplicates, so the trees had been memorizing dates through the macro features. 1990–2026 is reported separately as the untouched holdout.</p>

    <h2 id="m-ranges">Ranges</h2>
    <p>A range at day <i>t</i> covers the compounded return of the next 21 trading days. Six methods are compared:</p>
    <ul>
      <li><b>Textbook</b>: mean ± z·σ with σ from all history to date. This is what fact sheets show.</li>
      <li><b>Normal, 1y vol</b> and <b>Normal, forecast</b>: the same bell curve with a better σ.</li>
      <li><b>Conformal, raw</b>: empirical quantiles of past 21-day returns, no volatility model.</li>
      <li><b>Conformal</b>: split-conformal quantiles of past standardized returns (return ÷ forecast made before it) over the last 1,000 resolved forecasts, with the (n+1) finite-sample correction, scaled by today's forecast.</li>
      <li><b>Isobar (ACI)</b>: the same, but the level adapts: α<sub>t+1</sub> = α<sub>t</sub> + γ(α − miss<sub>t</sub>), γ = 0.005 (Gibbs &amp; Candès 2021). Because a 21-day outcome is only known 21 days later, feedback is delayed by 21 days.</li>
    </ul>
    <p>A calibration score enters the set only after its outcome has fully happened. A test in <code>research/tests</code> changes returns after a cut date and checks that no forecast before it moves.</p>

    <h2 id="m-eval">Evaluation</h2>
    <ul>
      <li>Forecasts from 1972 (10 years of warm-up); ranges from 1974 (conformal needs a calibration set).</li>
      <li>Loss: QLIKE, robust to noise in realized volatility (Patton 2011). Also RMSE of log volatility and Mincer-Zarnowitz R².</li>
      <li>Diebold-Mariano tests with Newey-West variance and 21 lags (targets overlap), Holm-adjusted within each comparison family.</li>
      <li>Coverage overall, in NBER recessions, in the top 10% of market stress, by decade and in six named crises. Kupiec (miss rate) and Christoffersen (clustering) tests on non-overlapping months. Interval (Winkler) score for sharpness and coverage together.</li>
      <li>Reliability across nominal levels 50–99%.</li>
      <li>A 48-portfolio study (8 presets and 40 random mixes never used in training) in <code>RESULTS.md</code>.</li>
      <li>Negative control: the same trees cannot predict the direction of the next month (AUC ≈ 0.52, CI includes 0.5).</li>
    </ul>

    <h2 id="m-lab">Decision lab</h2>
    <p>Exposure = min(max exposure, long-run vol to date ÷ forecast vol), the rest in T-bills. Rebalanced only when the target moves more than the band; costs are charged on every unit traded; leverage borrows at the T-bill rate plus 1%. Sharpe ratio differences get a 95% interval from a paired stationary bootstrap (Politis &amp; Romano 1994, mean block 21 days, 500 resamples, fixed seed). The deflated Sharpe ratio (Bailey &amp; López de Prado 2014) and a Bonferroni-adjusted p-value both count every configuration tried in the session.</p>

    <h2 id="m-upload">Your own data</h2>
    <p>An imported series is analyzed on its own calendar. Market-wide inputs (market volatility, rates) come from the public panel as of the latest date on or before each of your dates. Forecasts start once there are two years of history, and ranges two years after that, so at least four years of daily data are needed. Uploads stay in your browser's local storage; nothing is uploaded anywhere.</p>

    <h2 id="m-limits">Limits and what to verify</h2>
    <ul>
      <li><b>The past is the only teacher.</b> Coverage is measured on 1974–2026. A shock unlike anything in that window can break any range. October 19, 1987 (−17% in one day) is missed by every method.</li>
      <li><b>Calibrated on average, not every month.</b> A 90% range misses about one month in ten by design, and Isobar's misses still cluster somewhat in crises (about 85–89% coverage in recessions).</li>
      <li><b>Wider ranges are the price.</b> The adaptive range is on average about a third wider than the textbook one; plain volatility-scaled conformal is sharper with slightly lower coverage.</li>
      <li><b>US data only.</b> Industry portfolios, not individual stocks, funds with fees, or other countries. Individual stocks have jump risk (earnings, bankruptcy) that these models do not see.</li>
      <li><b>Approximate bonds.</b> The 10-year Treasury series is constructed from yields, not a traded index.</li>
      <li><b>Daily rebalancing</b> of the mix is assumed and costless; only the decision lab charges costs.</li>
      <li><b>No direction.</b> Isobar never says whether to buy or sell or whether the next month will be up.</li>
      <li><b>Verify yourself:</b> the data source and period, the coverage on periods you care about (Report card → Named crises), and whether a wider range changes what you would actually do.</li>
    </ul>
    <p>This is an educational project by a student. It is not investment advice or a recommendation.</p>

    <h2 id="m-credits">Credits</h2>
    <ul>
      <li>Data: Kenneth R. French Data Library (Fama/French, Tuck School of Business); FRED, Federal Reserve Bank of St. Louis (DGS10, DTB3, USREC).</li>
      <li>Methods: Corsi (2009) HAR; Bollerslev (1986) GARCH; J.P. Morgan RiskMetrics (1996); Vovk et al. conformal prediction; Gibbs &amp; Candès (2021) adaptive conformal inference; Patton (2011) QLIKE; Diebold &amp; Mariano (1995); Holm (1979); Kupiec (1995); Christoffersen (1998); Gneiting &amp; Raftery (2007); Politis &amp; Romano (1994); Bailey &amp; López de Prado (2012, 2014); Moreira &amp; Muir (2017) on volatility-managed portfolios.</li>
      <li>Software: scikit-learn, NumPy, pandas, SciPy (research); Vite; fonts Instrument Serif, Hanken Grotesk, JetBrains Mono (SIL Open Font License) via Fontsource. Charts are hand-written SVG.</li>
    </ul>
  </article>`;
  host.querySelector('.toc').onclick = (e) => {
    const a = e.target.closest('[data-jump]'); if (!a) return;
    e.preventDefault(); document.getElementById(a.dataset.jump).scrollIntoView({ behavior: 'smooth' });
  };
}
