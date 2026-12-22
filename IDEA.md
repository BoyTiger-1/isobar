# Idea selection

Hackathon: AI in Finance: Investing & Financial Decisions (Devpost, deadline Jan 10 2027).
Judging: Technical depth 25, Rigor & reproducibility 25, Financial relevance & honesty 25, Project quality 25.

## The problem I kept coming back to

Almost every investor gets shown a "risk range" for their portfolio: robo-advisers, target-date fund fact sheets,
risk-tolerance questionnaires, Monte Carlo retirement calculators. "In a typical year this portfolio could move
between -X% and +Y%." These ranges are nearly always a normal distribution around a long-run historical volatility.
Nobody publishes how often the range was actually wrong, and in particular whether the misses cluster in exactly
the months when people panic-sell.

The SEC's 2021 risk alert on robo-advisers found that many advisers were not testing whether the advice their
platforms generated matched clients' objectives. FINRA's 2016 digital-advice report found a sample 60%-equity
portfolio exceeded the drawdown that investors at that risk score say they can tolerate. In both cases the risk
numbers shown to the client were never checked against what happened.

## Candidates (scored 1-5 on each judging axis, plus uniqueness)

| # | Idea | Depth | Rigor | Relevance/honesty | Quality feasible | Unique | Notes |
|---|------|------:|------:|------:|------:|------:|------|
| 1 | **Isobar: audit the risk ranges investors are shown, and replace them with calibrated ones that carry a public 54-year track record** | 5 | 5 | 5 | 4 | 5 | Chosen. See below. |
| 2 | Backtest-overfitting detector for "finfluencer" strategy claims (deflated Sharpe, PBO, haircut Sharpe) | 4 | 5 | 4 | 5 | 2 | Owner's AlphaLab already has a validation gauntlet with PBO/deflated Sharpe; DSR calculators exist (e.g. QuantConnect, mlfinlab). Too close. |
| 3 | Sequence-of-returns retirement withdrawal stress tester with regime-switching bootstrap | 3 | 4 | 5 | 5 | 1 | FIRECalc, cFIREsim, Portfolio Visualizer Monte Carlo already do this well. |
| 4 | Pump-and-dump detector for crypto Telegram/Discord groups | 4 | 3 | 4 | 3 | 3 | Data permission is shaky (scraped private chats); published academic datasets exist but the app would be a classifier demo. |
| 5 | Fee-drag and fund-overlap X-ray for 401(k) menus | 2 | 3 | 5 | 5 | 2 | Morningstar X-ray, many calculators. Little ML. |
| 6 | News-sentiment vs. returns event study with in-browser FinBERT | 4 | 3 | 3 | 4 | 2 | Common hackathon trope; honest answer is "no tradable signal", which is fine but well-trodden. |
| 7 | LLM "advisor" grader: score chatbot financial answers against a rubric | 3 | 3 | 4 | 3 | 3 | Needs paid LLM APIs to be convincing; rules discourage advice-like output. |

## Existence check (web searches, Dec 16 2026)

- "conformal prediction portfolio volatility interval web app coverage backtest": only academic papers
  (Temporal Conformal Prediction, arXiv 2507.05470; Conformal Predictive Portfolio Selection, arXiv 2410.16333;
  Conformal risk control for VaR, arXiv 2602.03903). No public tool for an arbitrary portfolio, no app.
- "robo-advisor risk range calibration audit": found the SEC 2021 risk alert and the FINRA comparison, but no
  published audit of how often stated ranges were breached.
- "devpost portfolio volatility forecast GARCH": closest is "Stocky" (single-stock LSTM+GARCH price forecaster,
  no calibration audit, no out-of-sample coverage statistics). Not the same thing.
- Devpost gallery for this hackathon returned 403 to automated fetch; could not inspect directly.
- Owner's own repos (AlphaLab, budget-ai, FinQuest-AI, ProsperityEmpire): AlphaLab has Monte Carlo VaR and a
  strategy validation gauntlet but no forecast calibration audit, no conformal intervals, no DM/MCS model tests.

## Why Isobar

What it does: pick any mix of US stocks (market or 12 industries), 10-year Treasuries and cash. Isobar
1. shows the textbook range most tools would show you, and audits it over 1972-2026: how often the next month
   landed outside it, and when those misses happened (they bunch into 1974, 1987, 2008, 2020);
2. forecasts next-month volatility with five models (trailing-vol baseline, RiskMetrics EWMA, GARCH(1,1),
   HAR, and a gradient-boosted model trained walk-forward on 120 random portfolios), all refit using only
   past data;
3. wraps the forecast in a conformal prediction interval with adaptive conformal inference, so the stated
   90% range really covers about 90% of outcomes, including in recessions;
4. tests everything properly: QLIKE loss, Diebold-Mariano with Newey-West errors and Holm correction,
   Kupiec and Christoffersen coverage tests on non-overlapping windows, interval (Winkler) scores;
5. turns the forecast into one decision and checks it honestly: volatility-targeted exposure vs. buy-and-hold
   with costs, bootstrap confidence intervals, and a deflated Sharpe ratio that counts every setting the user tries.

Who benefits: roughly 160 million US adults hold stocks directly or through retirement accounts (Gallup 2024:
about 62% of adults). Most see a risk number at onboarding and never again. The people hurt most by a
mis-stated range are new investors who sell at the bottom of a drawdown they were told was "unlikely".
Secondary users: students learning risk, and anyone building a robo-adviser who needs a free, reproducible
calibration audit of their own disclosures.

Why judges probably haven't seen it: hackathon finance projects tend to predict prices or run a chatbot.
This one predicts the thing that actually is predictable (volatility), states its uncertainty with a coverage
guarantee, and publishes a 54-year out-of-sample report card, including the parts that fail.

Honesty constraints built in: no return forecasts, no recommendations, every number has a test period and a
baseline, limits page lists the failure cases (single-day crashes like Oct 1987, regime breaks, survivorship in
the industry data, constructed bond returns).
