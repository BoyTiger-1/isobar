# Running Isobar

Requires Node 18+ (tested on Node 26).

```bash
cd app
npm install
npm run dev
```

Open http://localhost:5102/

Production build (what GitHub Pages would serve):

```bash
cd app
npm run build
npm run preview      # serves app/dist on http://localhost:5102/
```

The built site in `app/dist` is fully static and works from any sub-path.

## Checks

```bash
cd app && npm test                 # 17 engine and planner tests
cd app && npm run evaluate         # regenerates RESULTS.md (about 40 s)
.venv/bin/python -m pytest research/tests -q   # 10 parity / no-lookahead tests (needs the venv, see reproduce.sh)
```

## Full rebuild from raw data

```bash
./reproduce.sh            # uses cached raw files if present
./reproduce.sh --refresh  # re-downloads Ken French + FRED files
```

`research/data/manifest.json` stores SHA-256 hashes of the raw files used for the published results. If the
upstream libraries revise their data, the hashes will differ and numbers may move slightly.

## Demo path for judges

1. Plan savings: change the amount and "1 year" to "5 years"; switch between "after inflation" and "in dollars on paper"; click "All stocks" and scroll to the six crises. Print the page or copy the link.
2. Home → "Try it on a portfolio". Forecast tab: next-month range, the audit, the month-by-month chart. Try the 2008 and 2020 zoom chips.
3. Report card: calibration gap, coverage in crises, model scoreboard with Diebold-Mariano tests.
4. Decision lab: move "Trading cost" and watch the trial counter and the deflated Sharpe.
5. Check a range: it runs on the default −12% / +22% per year; edit the numbers in the sentence and press "Check it".
6. Import data → "Load the sample fund" → "Save and analyze". Then Save analysis, and open Saved.
