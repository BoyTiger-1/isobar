<p align="center"><img src="docs/logo.svg" width="88" alt="Isobar logo" /></p>

# Isobar

**Risk ranges, audited.** Isobar checks the "in a typical month this portfolio moves between X and Y" ranges that investors are shown against 52 years of out-of-sample history, and replaces them with ranges that hold up when markets get rough.

![Forecast view](docs/2-forecast.png)

## The problem

Fact sheets, robo-advisers, risk questionnaires and retirement calculators describe risk with a bell curve and one long-run volatility number. Nobody checks those ranges afterwards. In 2021 the SEC reported that many robo-advisers were not testing whether their advice matched clients' objectives, and FINRA found a sample 60%-equity portfolio exceeded the drawdown its own risk score said investors would tolerate.

I tested the textbook range on 48 portfolios from 1974 to 2026. A "90%" range covered 86% of months overall. In NBER recessions it covered 64%. In the COVID crash, 36%. The misses cluster in exactly the months when people decide whether to sell.

## What Isobar does

| View | What you can do |
|---|---|
| **Plan savings** | Type an amount and when you will need it (6 months to 10 years). See what that money did in cash, bonds, a cautious mix, a 60/40 mix and all stocks, from every trading day since 1962 as a start date, after inflation or in dollars on paper. Pick a mix to live through six real crises in dollars: how low it went and how long until it was back. Print it or send the link. |
| **Forecast** | Next month's range in percent and in dollars on your amount. Build a mix from the US market, 12 industries, 10-year Treasuries and T-bills, or pick one of your imported series. See next month's calibrated range beside the textbook one, and every month since 1974 marked hit or miss. |
| **Report card** | Calibration at every level from 50% to 99%, coverage in six named crises, recessions and decades, six interval methods scored with Kupiec, Christoffersen and interval scores, six volatility models scored with QLIKE and Diebold-Mariano tests, a 1990-2026 holdout, and a negative control. |
| **Decision lab** | Test one decision a forecast supports (scale down exposure when forecast risk is high) with trading costs, a rebalance band, optional leverage, paired bootstrap confidence intervals, and a deflated Sharpe ratio that counts every setting you have tried this session. |
| **Check a range** | Type in the range an adviser or calculator gave you, as a range or as mean ± volatility, for a month, quarter or year. Isobar replays every start date and tells you how often it broke, in which decades, and in recessions. |
| **Import data** | Drop a CSV of daily prices or returns (broker export, fund NAV history, Yahoo-style file, European formats). Isobar validates it, shows a preview, and analyzes it on its own calendar. A one-click sample is included. |
| **Saved** | Save analyses with their headline numbers, rename, reopen, delete, and back up or restore everything as one JSON file. |
| **Export** | Per-day CSV of every forecast and range, full JSON results, a printable PDF report, and a share link that reopens the same mix and settings. |

Everything runs in the browser. Uploaded files and saved work stay in local storage.

![Plan savings](docs/8-plan-savings.png)

## For someone deciding what to do with savings

Most people do not need a volatility model. They need to know what could happen to money they will need on a date. The planner answers that from history alone, with no model: every trading day since 1962 is a start date, and the money is followed for as long as you said you would leave it.

The numbers it shows, from the public data (US, start dates 1962 to 2025):

| Held for 1 year, after inflation | Lost buying power | Lost dollars on paper | Worst start, after inflation |
|---|---:|---:|---:|
| Cash (T-bills) | 40% of start dates | 0% | −8% |
| 10-year Treasuries | 42% | 22% | −26% |
| Cautious (30/60/10) | 29% | 12% | −24% |
| Balanced (60/40) | 27% | 18% | −36% |
| All US stocks | 27% | 22% | −49% |

Cash never lost dollars, but it lost buying power in 40% of 1-year periods, and in 43% of 10-year periods. That is the part a "safe" label hides. The planner says how thin the evidence is next to every number: there are only 63 separate 1-year periods in the data and 5 separate 10-year periods, because overlapping start dates share most of their path. It shows history and never recommends a mix.

The crisis replay puts the amount into the chosen mix the day before each of six fixed crisis windows (the same windows the report card uses) and follows it. For a 60/40 mix after inflation, $10,000 fell to $6,939 in the global financial crisis and took 36 months to get back; in 1973-74 it fell to $5,763 and took 124 months.

![Crisis replay](docs/9-crisis-replay.png)

![Report card](docs/4-report-card.png)

## How a range is built

1. **Forecast volatility for the next 21 trading days** with five models, each refit on a fixed schedule using only data available at the time: RiskMetrics EWMA, GARCH(1,1) by quasi-maximum likelihood on a 10-year rolling window, HAR (Corsi 2009), and gradient-boosted trees. The trees are trained offline on 120 random portfolios with gamma deviance, which is 2 × QLIKE, so they target the mean variance. The default forecast is the equal-weight geometric combination of HAR, GARCH and the trees.
2. **Standardize past surprises.** Each past month's return is divided by the forecast that was made before it. A score only joins the calibration set after its 21-day outcome has fully happened.
3. **Take conformal quantiles** of the last 1,000 resolved scores with the (n+1) finite-sample correction and scale by today's forecast. No normal-distribution assumption.
4. **Adapt.** Adaptive conformal inference (Gibbs & Candès 2021) moves the level after every resolved miss or hit, with 21-day delayed feedback.

## Results (48 portfolios, walk-forward, 1974-2026)

Full tables: [RESULTS.md](RESULTS.md). Regenerate with `npm run evaluate`.

| 90% range method | Coverage | In recessions | In top-10% market stress | Kupiec rejects | Christoffersen rejects |
|---|---:|---:|---:|---:|---:|
| Textbook (normal, long-run vol) | 86.1% | 64.4% | 71.6% | 24 / 48 | 48 / 48 |
| Normal with forecast vol | 87.8% | 77.5% | 91.9% | 19 / 48 | 3 / 48 |
| Conformal, volatility-scaled | 89.5% | 84.8% | 92.0% | 1 / 48 | 0 / 48 |
| **Isobar (conformal + ACI)** | **90.2%** | **88.6%** | **94.9%** | **0 / 48** | **1 / 48** |

- Over the 1990-2026 holdout the combination had the lowest QLIKE on 31 of 48 portfolios and GARCH on the other 17. The combination beat EWMA significantly (Diebold-Mariano, Newey-West, Holm-adjusted) on 35 of 48. On their own, the boosted trees beat the trailing-volatility baseline by 27% but did not beat GARCH.
- Calibration costs width. Isobar's ranges are about 30% wider than the textbook ones on average. Plain volatility-scaled conformal has the best interval score; the adaptive version trades some sharpness for coverage in crises.
- Volatility targeting raised the Sharpe ratio on 46 of 48 portfolios by an average of 0.04, but that was significant on only 1 of 48 at the 5% level and on 0 of 48 after a Bonferroni correction. Max drawdown was shallower on all 48 (by 15 points on average). So: smaller drawdowns, and no proven extra return.
- Negative control: the same walk-forward trees and features cannot predict whether the next month is up: AUC 0.518 (95% CI 0.499-0.537), hit rate below "always guess up". So Isobar never forecasts direction.

![Decision lab](docs/5-decision-lab.png)

## Rigor and reproducibility

- No lookahead, and it is tested: `research/tests/test_parity.py` multiplies every return after a cut date by 3 and checks that no forecast before the cut changes, for every model.
- The browser engine is JavaScript. Python tests recompute features, the boosted-tree predictions, EWMA, trailing volatility, HAR coefficients and forward returns independently and agree to within 1e-6 or better.
- Training is seeded; retraining reproduces `gbm.json` byte for byte. Bootstraps use a fixed-seed PRNG.
- Two changes were made after seeing results, and both are in the git history. (1) The first boosted-tree model, with 14 features including rate levels and past returns, lost to HAR and EWMA over 1972-2026. Rows from different portfolios on the same date are near-duplicates, so the trees memorized dates through the macro features. The replacement was selected on 1972-1989 only (`research/dev_select.py`), and 1990-2026 is reported separately as its holdout. (2) After looking at the forecast chart, I added a floor of α/4 to the adaptive level, because a run of misses could push the range to the most extreme score ever seen. Coverage was unchanged (90.2%), and the interval score improved.
- `research/build_data.py` downloads every raw file and writes SHA-256 hashes to `research/data/manifest.json`.
- `./reproduce.sh` rebuilds the data, models, tests and RESULTS.md (about 3 minutes, under 1 GB of memory).

## Limits and what to verify

- Coverage is measured on 1974-2026. A shock unlike anything in that window can break any range. Every method misses October 1987 (−17% in one day).
- A 90% range misses about one month in ten by design, and Isobar's misses still bunch up somewhat in crises (88.6% coverage in recessions, 66% in the COVID crash).
- US data only: the market, 12 industry portfolios and constructed Treasury returns. Individual stocks have jump risk that these models do not see, and funds have fees.
- The 10-year Treasury series is built from yields with a duration-convexity approximation, not a traded index.
- Portfolios are rebalanced daily at no cost; only the decision lab charges costs.
- For imported series, market-wide inputs come from the public panel, which ends 30 October 2026. Later dates reuse the last values and the app warns.
- The planner is plain history: no fees, taxes or fund tracking error, daily rebalancing, and few independent long periods (5 separate 10-year periods). Inflation is the BLS CPI-U, monthly, interpolated to days; October 2025 was never published (federal funding lapse) and is filled log-linearly, which the data file records.
- This is an educational project, not investment advice. It never tells anyone to buy or sell.

## Running it

```bash
cd app
npm install
npm run dev        # http://localhost:5102/
```

Details, tests and the judge demo path: [RUN.md](RUN.md).

## Project layout

```
app/                 Vite web app (vanilla JS, hand-written SVG charts)
  src/engine/        features, models, conformal intervals, statistics, backtest, savings planner, CSV import (shared by browser and Node)
  src/               views, router, local storage, worker
  public/data/       market panel, trained trees, study summary, monthly CPI
  scripts/           npm test (unit tests) and npm run evaluate (48-portfolio study)
research/            Python: data download (build_data.py, build_cpi.py), model selection, training, negative control, parity tests
RESULTS.md           generated results
reproduce.sh         rebuild everything
```

## Data and credits

- Kenneth R. French Data Library (Fama/French factors and 12 industry portfolios, daily, from CRSP). Used with attribution for education and research.
- FRED, Federal Reserve Bank of St. Louis: DGS10, DTB3, USREC.
- U.S. Bureau of Labor Statistics public API: CPI-U all items, seasonally adjusted (CUSR0000SA0, the series FRED calls CPIAUCSL), for the planner's after-inflation view.
- Methods: Corsi (2009); Bollerslev (1986); RiskMetrics (1996); Vovk, Gammerman & Shafer conformal prediction; Gibbs & Candès (2021); Patton (2011); Diebold & Mariano (1995); Holm (1979); Kupiec (1995); Christoffersen (1998); Gneiting & Raftery (2007); Politis & Romano (1994); Bailey & López de Prado (2012, 2014); Moreira & Muir (2017).
- Libraries: scikit-learn, NumPy, pandas, SciPy, Vite, three.js (MIT), Fontsource (Schibsted Grotesk, SIL OFL).
- Built with help from Claude Code (Anthropic) as a coding assistant.

License: MIT for the code. Data remains subject to its providers' terms.
