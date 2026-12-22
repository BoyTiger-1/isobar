"""Cross-checks the browser engine (JavaScript) against independent Python code.

The app computes everything client-side, so these tests make sure the numbers a
judge sees in the browser are the same ones a separate implementation produces.
Run: .venv/bin/python -m pytest research/tests -q
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from features import (FEATURES, H, WARMUP, ROOT, load_market, market_features,  # noqa: E402
                      portfolio_features, portfolio_returns, target_rv)
from train_gbm import tree_predict  # noqa: E402

PORTS = [{"MKT": 1.0}, {"MKT": 0.6, "BOND10": 0.4}, {"BusEq": 0.5, "Utils": 0.3, "CASH": 0.2}]


@pytest.fixture(scope="module")
def market():
    m = load_market()
    m["mf"] = market_features(m)
    return m


def js_dump(w, tmp_path):
    out = tmp_path / "dump.json"
    subprocess.run(["node", "scripts/dump.mjs", json.dumps(w), str(out)], cwd=ROOT / "app", check=True)
    d = json.loads(out.read_text())
    conv = lambda a: np.array([np.nan if v is None else v for v in a], float)
    d["features"] = [conv(c) for c in d["features"]]
    d["gbmRaw"] = conv(d["gbmRaw"])
    d["R"] = conv(d["R"])
    d["sigma"] = {k: conv(v) for k, v in d["sigma"].items()}
    return d


@pytest.mark.parametrize("w", PORTS)
def test_features_match(market, w, tmp_path):
    d = js_dump(w, tmp_path)
    X = portfolio_features(portfolio_returns(market, w), market["mf"])
    for j, name in enumerate(FEATURES):
        a, b = X[WARMUP:, j], d["features"][j][WARMUP:]
        assert np.allclose(a, b, rtol=1e-9, atol=1e-10, equal_nan=True), name


@pytest.mark.parametrize("w", PORTS)
def test_gbm_matches(market, w, tmp_path):
    d = js_dump(w, tmp_path)
    g = json.loads((ROOT / "app/public/data/gbm.json").read_text())
    X = portfolio_features(portfolio_returns(market, w), market["mf"])[:, g["featureIndex"]]
    rng = np.random.default_rng(0)
    for t in rng.integers(d["T0"], len(X), 300):
        k = max(i for i, mm in enumerate(g["models"]) if mm["fromIndex"] <= t)
        assert abs(tree_predict(g["models"][k], X[t]) - d["gbmRaw"][t]) < 1e-9


def test_ewma_and_hist_independent(market, tmp_path):
    """Re-derive EWMA and trailing-1y vol with pandas, a different code path."""
    import pandas as pd
    w = PORTS[1]
    d = js_dump(w, tmp_path)
    r = pd.Series(portfolio_returns(market, w))
    hist = np.sqrt((r ** 2).rolling(252).mean() * 252)
    T0 = d["T0"]
    assert np.allclose(hist[T0:].values, d["sigma"]["hist"][T0:], rtol=1e-8)
    s2 = float((r[:22] ** 2).mean())
    ew = []
    for v in r:
        s2 = 0.94 * s2 + 0.06 * v * v
        ew.append(np.sqrt(252 * s2))
    assert np.allclose(np.array(ew)[T0:], d["sigma"]["ewma"][T0:], rtol=1e-10)


def test_har_independent(market, tmp_path):
    """HAR coefficients from numpy lstsq must match the JS normal-equation solver."""
    w = PORTS[0]
    d = js_dump(w, tmp_path)
    r = portfolio_returns(market, w)
    X = portfolio_features(r, market["mf"])
    ly = np.log(np.maximum(target_rv(r), 1e-4))
    dates = np.asarray(market["dates"])
    for fit in d["harFits"][::10]:
        T = int(np.searchsorted(dates, fit["year"] * 10000 + 101))
        t = np.arange(WARMUP, T - H)
        A = np.column_stack([np.ones(len(t)), X[t, 0], X[t, 1], X[t, 2]])
        b, *_ = np.linalg.lstsq(A, ly[t], rcond=None)
        assert np.allclose(b, fit["b"], rtol=1e-6, atol=1e-8), fit["year"]


def test_forward_return_no_lookahead(market, tmp_path):
    """R[t] must equal the compounded return of days t+1..t+21 exactly."""
    w = PORTS[0]
    d = js_dump(w, tmp_path)
    r = portfolio_returns(market, w)
    for t in [300, 5000, 12000, len(r) - H - 1]:
        assert abs(np.prod(1 + r[t + 1:t + H + 1]) - 1 - d["R"][t]) < 1e-12
    assert np.isnan(d["R"][len(r) - H])


def test_no_future_leak_in_models(market, tmp_path):
    """Changing returns after day t must not change any forecast at or before t."""
    import copy
    w = {"MKT": 1.0}
    d1 = js_dump(w, tmp_path)
    mpath = ROOT / "app/public/data/market.json"
    raw = json.loads(mpath.read_text())
    cut = 15000
    shocked = copy.deepcopy(raw)
    shocked["returns"]["MKT"] = raw["returns"]["MKT"][:cut + 1] + [x * 3 for x in raw["returns"]["MKT"][cut + 1:]]
    alt = tmp_path / "market_shocked.json"
    alt.write_text(json.dumps(shocked))
    out = tmp_path / "d2.json"
    subprocess.run(["node", "-e", f"""
      import('./src/engine/run.js').then(async (run) => {{
        const fs = await import('node:fs');
        const models = await import('./src/engine/models.js');
        const m = run.prepareMarket(JSON.parse(fs.readFileSync('{alt}')));
        const gbm = JSON.parse(fs.readFileSync('public/data/gbm.json'));
        const r = run.portfolioReturns(m, {{MKT: 1}});
        const mr = models.runModels(r, m.mf, m.dates, gbm);
        const o = {{}}; for (const [k, v] of Object.entries(mr.sigma)) o[k] = Array.from(v.slice(0, {cut + 1}), x => Number.isFinite(x) ? x : null);
        fs.writeFileSync('{out}', JSON.stringify(o));
      }});"""], cwd=ROOT / "app", check=True)
    d2 = json.loads(out.read_text())
    for k, v in d2.items():
        a = np.array([np.nan if x is None else x for x in v])
        assert np.allclose(a, d1["sigma"][k][:cut + 1], equal_nan=True, rtol=0, atol=0), k
