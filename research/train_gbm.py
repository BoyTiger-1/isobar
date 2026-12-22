"""Walk-forward training of the pooled gradient-boosted volatility model.

One model is fit every 5 years (1972, 1977, ..., 2022) on all data that would
have been known at the time, and is used only for the next 5 years. Training
rows come from 120 random portfolios drawn from a Dirichlet distribution over
the 14 risky assets (plus a random cash sleeve). The preset portfolios shown in
the app and the held-out evaluation portfolios are never part of training.

Target: (future 21-day RV / trailing 22-day RV)^2, fit with gamma deviance
(= 2 x QLIKE) and a log link, so exp(raw score) is the forecast variance ratio.
Feature set and hyperparameters were chosen in dev_select.py using the
1972-1989 development period only (variant G). Version 1 of this model
(all 14 features, squared error on log-vol) lost to HAR and EWMA; see README.

Writes app/public/data/gbm.json (trees in a compact array format that the
browser evaluates) and research/results/gbm_training.json.
"""
from __future__ import annotations

import json
import os
import time

os.environ.setdefault("OMP_NUM_THREADS", "2")

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

from features import (FEATURES, H, RISKY, ROOT, WARMUP, load_market, market_features,
                      portfolio_features, portfolio_returns, target_rv)

SEED = 20261216
N_TRAIN_PORTS = 120
STRIDE = 5
REFIT_YEARS = list(range(1972, 2027, 5))
PARAMS = dict(loss="gamma", max_iter=150, learning_rate=0.05, max_leaf_nodes=7, min_samples_leaf=5000,
              l2_regularization=1.0, early_stopping=False, random_state=0)
USE = ["lrv5", "lrv22", "lrv66", "lrv252", "lewma", "lsemi22", "lmrv22", "lmrv252"]
KEEP = [FEATURES.index(f) for f in USE]


def random_portfolios(n: int, seed: int) -> list[dict]:
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(n):
        w = rng.dirichlet(np.full(len(RISKY), 0.3))
        cash = rng.uniform(0, 0.3) if rng.uniform() < 0.5 else 0.0
        w = w * (1 - cash)
        d = {k: float(x) for k, x in zip(RISKY, w)}
        d["CASH"] = float(cash)
        out.append(d)
    return out


def export_tree(pred) -> dict:
    nodes = pred.nodes
    return {
        "f": [int(x) if not leaf else -1 for x, leaf in zip(nodes["feature_idx"], nodes["is_leaf"])],
        "t": [float(x) for x in nodes["num_threshold"]],
        "m": [int(x) for x in nodes["missing_go_to_left"]],
        "l": [int(x) for x in nodes["left"]],
        "r": [int(x) for x in nodes["right"]],
        "v": [float(x) for x in nodes["value"]],
    }


def tree_predict(model_json: dict, x: np.ndarray) -> float:
    """Reference traversal identical to the JS evaluator."""
    s = model_json["base"]
    for tr in model_json["trees"]:
        i = 0
        while tr["f"][i] >= 0:
            v = x[tr["f"][i]]
            go_left = tr["m"][i] == 1 if np.isnan(v) else v <= tr["t"][i]
            i = tr["l"][i] if go_left else tr["r"][i]
        s += tr["v"][i]
    return s


def main() -> None:
    t0 = time.time()
    m = load_market()
    dates = np.asarray(m["dates"])
    mf = market_features(m)
    ports = random_portfolios(N_TRAIN_PORTS, SEED)
    Xs, ys, ts = [], [], []
    for w in ports:
        r = portfolio_returns(m, w)
        X = portfolio_features(r, mf)
        y = (np.maximum(target_rv(r), 1e-4) / np.exp(X[:, 1])) ** 2
        idx = np.arange(WARMUP, len(r), STRIDE)
        Xs.append(X[idx][:, KEEP]); ys.append(y[idx]); ts.append(idx)
    X = np.vstack(Xs); y = np.concatenate(ys); t = np.concatenate(ts)
    print(f"pooled rows {len(y):,} from {N_TRAIN_PORTS} portfolios ({time.time()-t0:.1f}s)")

    models, log = [], []
    for k, year in enumerate(REFIT_YEARS):
        T = int(np.searchsorted(dates, year * 10000 + 101))  # first trading day of year
        ok = (t + H <= T - 1) & np.isfinite(y)
        Xtr, ytr = X[ok], y[ok]
        s2 = 0.0  # unused with the gamma/log-link model (kept for the JSON schema)
        est = HistGradientBoostingRegressor(**PARAMS).fit(Xtr, ytr)
        mj = {
            "year": year, "fromIndex": T,
            "trainedThrough": int(dates[T - 1]),
            "base": float(est._baseline_prediction.ravel()[0]),
            "s2": s2,
            "trees": [export_tree(p[0]) for p in est._predictors],
        }
        # parity check of exported trees against sklearn on 200 rows
        chk = Xtr[:: max(1, len(Xtr) // 200)][:200]
        err = max(abs(np.exp(tree_predict(mj, row)) - p) / p for row, p in zip(chk, est.predict(chk)))
        assert err < 1e-9, err
        models.append(mj)
        log.append({"year": year, "rows": int(ok.sum()), "s2": s2, "export_max_abs_err": err})
        print(f"{year}: {ok.sum():>7,} rows, {len(mj['trees'])} trees, export rel err {err:.1e}")

    out = {"features": USE, "featureIndex": KEEP, "link": "log-variance-ratio", "horizon": H, "params": PARAMS, "seed": SEED,
           "nTrainPortfolios": N_TRAIN_PORTS, "stride": STRIDE, "models": models}
    p = ROOT / "app" / "public" / "data" / "gbm.json"
    p.write_text(json.dumps(out, separators=(",", ":")))
    res = ROOT / "research" / "results"
    res.mkdir(parents=True, exist_ok=True)
    (res / "gbm_training.json").write_text(json.dumps({"models": log, "params": PARAMS,
                                                        "train_portfolios": ports}, indent=1))
    print(f"wrote {p} ({p.stat().st_size/1e6:.1f} MB) in {time.time()-t0:.0f}s")


if __name__ == "__main__":
    main()
