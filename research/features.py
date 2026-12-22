"""Feature and target definitions. Mirrored exactly in app/src/engine/features.js
(tests/test_parity.py checks the two implementations agree).

Convention: index t is a trading day. A forecast made at the close of day t may
use returns r[0..t] only. The target is realized volatility over the next
H = 21 trading days, r[t+1..t+21], annualized.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

H = 21
LAMBDA = 0.94
WARMUP = 251  # first index with all features defined
FLOOR = 1e-4
FEATURES = [
    "lrv5", "lrv22", "lrv66", "lrv252", "lewma", "lsemi22",
    "ret22", "ret252", "dd252", "lmrv22", "lmrv252", "sbcorr66", "term", "y10",
]
RISKY = ["MKT", "BOND10", "NoDur", "Durbl", "Manuf", "Enrgy", "Chems", "BusEq",
         "Telcm", "Utils", "Shops", "Hlth", "Money", "Other"]

ROOT = Path(__file__).resolve().parents[1]


def load_market() -> dict:
    m = json.loads((ROOT / "app" / "public" / "data" / "market.json").read_text())
    m["R"] = {k: np.asarray(v, dtype=float) for k, v in m["returns"].items()}
    return m


def portfolio_returns(m: dict, weights: dict) -> np.ndarray:
    r = np.zeros(m["meta"]["n"])
    for k, w in weights.items():
        if w:
            r = r + w * m["R"][k]
    return r


def _rolling_sum(x: np.ndarray, n: int) -> np.ndarray:
    """out[t] = sum x[t-n+1..t] (nan for t < n-1), computed with a plain loop
    order (running sum with subtraction) identical to the JS version."""
    out = np.full(len(x), np.nan)
    s = 0.0
    for t in range(len(x)):
        s += x[t]
        if t >= n:
            s -= x[t - n]
        if t >= n - 1:
            out[t] = s
    return out


def _log(x):
    return np.log(np.maximum(x, FLOOR))


def rv(r: np.ndarray, n: int) -> np.ndarray:
    return np.sqrt(np.maximum(_rolling_sum(r * r, n), 0.0) * 252.0 / n)


def ewma_vol(r: np.ndarray, lam: float = LAMBDA) -> np.ndarray:
    s2 = float(np.mean(r[:22] ** 2))
    out = np.empty(len(r))
    for t in range(len(r)):
        s2 = lam * s2 + (1 - lam) * r[t] * r[t]
        out[t] = np.sqrt(252.0 * s2)
    return out


def target_rv(r: np.ndarray) -> np.ndarray:
    """y[t] = annualized RV of r[t+1..t+H]; nan where not fully observed."""
    s = _rolling_sum(r * r, H)  # s[t] = sum r[t-H+1..t]
    y = np.full(len(r), np.nan)
    y[: len(r) - H] = np.sqrt(np.maximum(s[H:], 0.0) * 252.0 / H)
    return y


def market_features(m: dict) -> np.ndarray:
    """Columns: lmrv22, lmrv252, sbcorr66, term, y10 (shared by all portfolios)."""
    mk, bd = m["R"]["MKT"], m["R"]["BOND10"]
    n = 66
    sx, sy = _rolling_sum(mk, n), _rolling_sum(bd, n)
    sxx, syy, sxy = _rolling_sum(mk * mk, n), _rolling_sum(bd * bd, n), _rolling_sum(mk * bd, n)
    cov = sxy / n - (sx / n) * (sy / n)
    vx = np.maximum(sxx / n - (sx / n) ** 2, 1e-12)
    vy = np.maximum(syy / n - (sy / n) ** 2, 1e-12)
    corr = cov / np.sqrt(vx * vy)
    y10 = np.asarray(m["macro"]["y10"], float)
    y3 = np.asarray(m["macro"]["y3m"], float)
    return np.column_stack([_log(rv(mk, 22)), _log(rv(mk, 252)), corr, y10 - y3, y10])


def portfolio_features(r: np.ndarray, mf: np.ndarray) -> np.ndarray:
    T = len(r)
    neg = np.minimum(r, 0.0)
    semi = np.sqrt(np.maximum(_rolling_sum(2 * neg * neg, 22), 0.0) * 252.0 / 22)
    lr = np.log1p(r)
    c22, c252 = _rolling_sum(lr, 22), _rolling_sum(lr, 252)
    wealth = np.cumsum(lr)
    dd = np.full(T, np.nan)
    for t in range(251, T):
        dd[t] = np.exp(wealth[t] - wealth[t - 251:t + 1].max()) - 1.0
    X = np.column_stack([
        _log(rv(r, 5)), _log(rv(r, 22)), _log(rv(r, 66)), _log(rv(r, 252)),
        _log(ewma_vol(r)), _log(semi), np.expm1(c22), np.expm1(c252), dd, mf,
    ])
    X[:WARMUP] = np.nan
    return X
