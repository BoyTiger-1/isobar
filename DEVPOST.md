# Devpost submission: Isobar

**Project name:** Isobar

**Tagline (≤200 chars):** The risk ranges investors are shown miss far more often than they claim, worst in crises. Isobar audits them on 52 years of history and builds calibrated ones with ML and conformal prediction.

**Links**
- Repository: https://github.com/BoyTiger-1/isobar
- Live demo: https://boytiger-1.github.io/isobar/
- Video: optional, not included

---

## Inspiration

When you open a brokerage or robo-adviser account, it shows you a risk range: "in a typical year this portfolio might return between −10% and +22%." Fund fact sheets and retirement calculators do the same. I wanted to know how often those ranges are actually right.

Nobody seems to check. The SEC's 2021 risk alert on robo-advisers found many firms were not testing whether their advice matched client objectives, and FINRA's digital-advice report found a sample 60%-equity portfolio exceeded the drawdown its own risk score said investors would tolerate. So I tested it myself. On 48 portfolios from 1974 to 2026, a textbook "90%" monthly range covered 86% of months overall, 64% in recessions, and 36% in the COVID crash. The range is wrong most often in the months when people decide whether to panic-sell.

The same question has a plainer version for anyone with savings: if I need this money in two years, what could happen to it? The usual answer is a label ("conservative", "safe"). I wanted the answer in dollars, from real history, with inflation counted.

## What it does

Isobar is a browser app with eight connected views:

- Plan savings: type an amount and when you need it. See what that money did in cash, bonds, a cautious mix, a 60/40 mix and all stocks, starting on every trading day since 1962, after inflation or in dollars on paper. Pick a mix and live through six real crises in dollars: the low point and how many months until the money was back. Print it or share the link.
- Forecast: next month's calibrated range for any mix, in percent and in dollars on your amount, next to the textbook range, with every month since 1974 marked as a hit or a miss.
- Report card: calibration from 50% to 99%, coverage in six named crises, in recessions and by decade, six interval methods and six volatility models scored with proper statistical tests, a 1990-2026 holdout, and a negative control.
- Decision lab: test one decision a volatility forecast can support (hold less when forecast risk is high) with trading costs, bootstrap confidence intervals and a deflated Sharpe ratio that counts every setting you try.
- Check a range: type in the range an adviser gave you as a sentence and see how often history broke it.
- Import data: upload a CSV of daily prices or returns for any fund or account. Isobar validates it and runs the whole analysis on it.
- Saved and export: keep analyses, back them up, export CSV, JSON or a printed report, and share links.

Some things the planner shows: held for one year, cash lost buying power to inflation in 40% of start dates, and in 43% of 10-year periods, while never losing a dollar on paper. A 60/40 mix lost buying power over one year in 27% of start dates; put in the day before the 2008 crisis window, $10,000 fell to $6,939 in today's money and took 36 months to come back. It never predicts direction and never tells anyone what to buy or sell.

## How we built it

Daily returns from July 1962 to October 2026 (16,317 trading days): the US market and 12 value-weighted industry portfolios from the Kenneth R. French Data Library, T-bills from the same library, and a 10-year Treasury total-return series constructed from FRED's DGS10 yield with a duration-convexity approximation. NBER recession dates come from FRED, and monthly CPI from the BLS public API. Python scripts download everything and record SHA-256 hashes.

The target is realized volatility over the next 21 trading days. Five models are refit on a fixed schedule using only past data: RiskMetrics EWMA, GARCH(1,1) by quasi-maximum likelihood (my own Nelder-Mead in JavaScript, 10-year rolling window), HAR regression, and gradient-boosted trees (scikit-learn) trained every five years on 120 random portfolios with gamma deviance, which equals 2 × QLIKE. The trees are exported to JSON and evaluated in the browser by a 20-line tree walker. The default is the equal-weight combination of HAR, GARCH and trees.

Split conformal prediction on standardized returns (each past month's return divided by the forecast made before it), using only outcomes that had fully happened, then adaptive conformal inference (Gibbs & Candès 2021) with 21-day delayed feedback.

QLIKE loss, Diebold-Mariano tests with Newey-West errors (21 lags, because monthly targets overlap) and Holm correction; Kupiec and Christoffersen coverage tests on non-overlapping months; Winkler interval scores; reliability across confidence levels; a 48-portfolio study (8 presets plus 40 random mixes never used for training); and a negative control that tries and fails to predict direction (AUC 0.518, CI includes 0.5).

The planner is deliberately model-free: compounded returns over every holding window, deflated by CPI interpolated from mid-month values, with the count of non-overlapping periods printed next to every rate.

Vite with vanilla JavaScript, a Web Worker for the engine (a full 52-year walk-forward analysis takes about 0.6 s), hash routing, localStorage persistence, hand-written SVG charts, a three.js landing scene, print CSS, and a mobile layout.

17 JavaScript unit tests (statistics against known values, conformal coverage on synthetic data, CSV formats, uploads end to end, the planner's holding returns, crisis recovery and inflation adjustment) and 10 Python tests that re-derive the browser's numbers independently. One test multiplies every return after a cut date by 3 and checks that no earlier forecast changes, which is a direct test for lookahead.

## Challenges we ran into

- My first machine-learning model lost. The boosted trees with 14 features, including interest-rate levels and past returns, did worse than plain HAR and even EWMA. Rows from different portfolios on the same date are near-copies, so the trees were memorizing dates through the macro features. Since I had seen that on the full period, I chose the replacement using 1972-1989 only and report 1990-2026 separately as the holdout. Switching to 8 volatility features and gamma deviance fixed it: the trees now beat trailing volatility by 27%, though not GARCH.
- Delayed truth: a 21-day outcome is only known 21 days later, so every calibration set and every adaptive update has to wait for it. Getting that right everywhere is what the no-lookahead test is for.
- Adaptive conformal can blow up. After a run of misses the adaptive level heads toward zero and the range stretches to the most extreme score ever seen. I added a floor (α/4) after seeing it on the chart. Coverage stayed at 90.2% and the interval score improved. That change is disclosed in the README.
- A missing month of inflation. The BLS never published CPI for October 2025 because of the federal funding lapse. The data script fills that one month log-linearly and records that it did.
- Honest long horizons. Sixty-four years of data hold only five separate 10-year periods. Using every day as a start makes smooth rates, but the planner has to say, next to them, how little independent evidence there is.

## Accomplishments that we're proud of

- Isobar's 90% ranges covered 90.2% of months across 48 portfolios, and the Kupiec test rejected none of them. The textbook range was rejected on 24 of 48, and its misses clustered on all 48.
- Coverage in recessions went from 64% to 89%.
- Someone who has never invested can type an amount and a date and get a dollar answer from real history in a few seconds, with inflation counted.
- The browser engine and an independent Python implementation agree to within 1e-6 or better, and the boosted-tree training reproduces byte for byte.
- I reported the parts that did not work: the first ML model, the volatility-targeting strategy that does not significantly beat buy-and-hold after correcting for multiple tests, and the direction model with no skill.

## What we learned

- Volatility is forecastable and direction is not, and the gap is huge. Building the negative control made this concrete.
- Calibration is a different question from accuracy. A forecast can have a low loss and still produce ranges that fail in exactly the wrong months.
- Pooling many portfolios looks like it multiplies your data, but rows on the same date are not independent. That one fact explained why my first model failed.
- Once you count every setting you tried, most backtest "improvements" stop being significant.
- "Safe" depends on what you count. In dollars, cash never lost; in buying power it lost about 4 times in 10.

## What's next

- More asset classes with public data (international equity indexes, corporate bonds, REITs).
- Regular contributions in the planner (adding money every month), and fees.
- Longer horizons with proper overlapping-window conformal methods, so the 1-year range checker can also offer a calibrated replacement.
- An embeddable "range audit" widget that teachers or advisers could drop next to any disclosed range.

## Built with

javascript, vite, three.js, web-workers, svg, python, scikit-learn, numpy, pandas, scipy, conformal-prediction, garch, gradient-boosting, kenneth-french-data-library, fred, bls-api, localstorage, github-pages

---

## Hackathon-specific answers

**Problem and intended users.** Retail investors and students who are shown risk ranges they cannot check, and anyone who builds or teaches risk disclosures. About six in ten US adults own stock directly or through retirement accounts.

**Data sources.** Kenneth R. French Data Library (daily market factor and 12 value-weighted industry portfolios, CRSP-based, public for education and research); FRED (DGS10, DTB3, USREC; public); BLS public API (CPI-U, CUSR0000SA0; public). No personal or private data. Uploaded files stay in the user's browser.

**AI / ML methods.** Gradient-boosted trees (scikit-learn HistGradientBoosting, gamma deviance) trained walk-forward on pooled random portfolios; GARCH(1,1) by maximum likelihood; HAR regression; forecast combination; split conformal prediction and adaptive conformal inference. A boosted-tree classifier is used as a negative control for return direction.

**Key design choices.** Forecast risk, not returns. Every model is refit on a schedule with past data only. The default combination has fixed equal weights so nothing is tuned on the test period. Everything runs client-side so users can analyze their own data privately.

**Evaluation versus a baseline.** Baselines: the textbook normal range (long-run volatility), a trailing 1-year volatility normal range, and EWMA. Test period: volatility forecasts 1972-2026 (holdout 1990-2026 for the ML model); ranges 1974-2026; 13,299 daily forecasts and 634 non-overlapping months per portfolio; 48 portfolios. Assumptions: daily rebalancing at no cost for the portfolios; in the decision lab, 5 bp per unit traded (adjustable), a 10-point rebalance band, no leverage by default, borrowing at the T-bill rate plus 1% when leverage is allowed. Full tables are in RESULTS.md.

**Limitations and risks.** Coverage is measured on 1974-2026 and can fail in a shock unlike anything in that window; every method misses October 1987. Misses still cluster somewhat in crises (66% coverage in the COVID crash). The ranges are about 30% wider than textbook ones. US industry portfolios only; individual stocks have jump risk these models ignore. Constructed Treasury returns are an approximation. Users should check the coverage for periods they care about (Report card, Named crises) and the data source and period of anything they import.

**Not financial advice.** Isobar is an educational tool. It does not forecast direction, recommend trades, or promise returns.

**Use of AI tools.** I used Claude Code (Anthropic) as a coding assistant while building the app, the statistics engine and the research scripts, and for editing the write-up. The data, results and every number in this write-up come from the code in the repository and can be regenerated with `./reproduce.sh`.

**Attribution.** Data: Kenneth R. French Data Library; FRED, Federal Reserve Bank of St. Louis. Libraries: scikit-learn, NumPy, pandas, SciPy, Vite, three.js (MIT), Fontsource (Schibsted Grotesk, SIL OFL). Methods are cited in the README and on the app's Method & limits page.
