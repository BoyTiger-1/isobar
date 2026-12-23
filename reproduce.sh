#!/usr/bin/env bash
# Rebuilds every artifact the app ships and re-runs every check.
# About 3 minutes on a laptop; single-threaded, under 1 GB of memory.
set -euo pipefail
cd "$(dirname "$0")"
export OMP_NUM_THREADS=2

python3 -m venv .venv
.venv/bin/pip install -q -r research/requirements.txt

# 1. Download Ken French + FRED files (cached in research/data/raw), build app/public/data/market.json
.venv/bin/python research/build_data.py "$@"
.venv/bin/python research/build_cpi.py
# 2. Model selection for the boosted trees, 1972-1989 only (documents the choice; not needed for step 3)
.venv/bin/python research/dev_select.py
# 3. Walk-forward training of the boosted trees -> app/public/data/gbm.json (deterministic)
.venv/bin/python research/train_gbm.py
# 4. Negative control: can the same model predict return direction?
.venv/bin/python research/return_null.py

cd app
npm ci --silent
npm test                       # engine unit tests (stats, conformal, CSV import, uploads)
npm run evaluate               # 48-portfolio study -> RESULTS.md, research/results/*.json
cd ..
.venv/bin/python -m pytest research/tests -q   # JS engine vs independent Python code, no-lookahead test
echo "Done. Start the app with: cd app && npm run dev"
