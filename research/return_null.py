"""The negative control: can the same features and the same walk-forward boosted
trees predict the DIRECTION of the next 21-day return? If they could, a risk tool
that only forecasts volatility would be leaving something on the table. They can't,
which is why Isobar forecasts risk and never returns.

Writes research/results/return_null.json
"""
import json
import os

os.environ.setdefault("OMP_NUM_THREADS", "2")
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score

from features import FEATURES, H, ROOT, WARMUP, load_market, market_features, portfolio_features, portfolio_returns
from train_gbm import N_TRAIN_PORTS, REFIT_YEARS, SEED, STRIDE, random_portfolios

m = load_market(); dates = np.asarray(m["dates"]); mf = market_features(m)


def fwd(r):
    lr = np.log1p(r); c = np.concatenate([[0], np.cumsum(lr)])
    out = np.full(len(r), np.nan)
    out[: len(r) - H] = np.expm1(c[H + 1:] - c[1:len(r) - H + 1])
    return out


def build(ports, stride):
    Xs, ys, ts = [], [], []
    for w in ports:
        r = portfolio_returns(m, w); X = portfolio_features(r, mf); y = fwd(r)
        idx = np.arange(WARMUP, len(r), stride)
        Xs.append(X[idx]); ys.append(y[idx]); ts.append(idx)
    return np.vstack(Xs), np.concatenate(ys), np.concatenate(ts)


Xtr, ytr, ttr = build(random_portfolios(N_TRAIN_PORTS, SEED), STRIDE)
test_ports = [{"MKT": 1.0}, {"MKT": 0.6, "BOND10": 0.4}, {"BusEq": 1.0}, {"Enrgy": 1.0}, {"BOND10": 1.0}]
Xte, yte, tte = build(test_ports, H)  # non-overlapping test months
probs = np.full(len(yte), np.nan)
for k, year in enumerate(REFIT_YEARS):
    T = int(np.searchsorted(dates, year * 10000 + 101))
    end = int(np.searchsorted(dates, REFIT_YEARS[k + 1] * 10000 + 101)) if k + 1 < len(REFIT_YEARS) else len(dates)
    ok = (ttr + H <= T - 1) & np.isfinite(ytr)
    clf = HistGradientBoostingClassifier(max_iter=150, learning_rate=0.05, max_leaf_nodes=7, min_samples_leaf=5000,
                                         early_stopping=False, random_state=0).fit(Xtr[ok], ytr[ok] > 0)
    sel = (tte >= T) & (tte < end) & np.isfinite(yte)
    probs[sel] = clf.predict_proba(Xte[sel])[:, 1]
ok = np.isfinite(probs)
y, p = yte[ok] > 0, probs[ok]
auc = roc_auc_score(y, p)
rng = np.random.default_rng(0)
boots = []
for _ in range(1000):
    i = rng.integers(0, len(y), len(y))
    if y[i].min() != y[i].max():
        boots.append(roc_auc_score(y[i], p[i]))
hit = float(np.mean((p > 0.5) == y)); base = float(max(y.mean(), 1 - y.mean()))
out = {"auc": auc, "auc_ci95": [float(np.percentile(boots, 2.5)), float(np.percentile(boots, 97.5))],
       "hit_rate": hit, "always_up_hit_rate": base, "n_months": int(ok.sum()), "portfolios": test_ports,
       "note": "Non-overlapping 21-day periods 1972-2026, walk-forward refits every 5 years, same features as v1 model."}
(ROOT / "research" / "results" / "return_null.json").write_text(json.dumps(out, indent=1))
(ROOT / "app" / "public" / "data" / "return_null.json").write_text(json.dumps(out))
print(json.dumps(out, indent=1))
