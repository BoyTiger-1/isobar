"""Download public data and build the daily asset panel used by the app.

Sources (all free, no key):
  - Kenneth R. French Data Library: daily Fama-French factors (market, RF)
    and 12 value-weighted industry portfolios.
  - FRED (Federal Reserve Bank of St. Louis): DGS10 (10y Treasury yield),
    DTB3 (3m T-bill), USREC (NBER recession indicator).

Output: app/public/data/market.json plus research/data/manifest.json with
SHA-256 hashes of every raw file, so a rerun can tell whether upstream data
changed since the published results.

Usage: python research/build_data.py [--refresh]
"""
from __future__ import annotations

import hashlib
import io
import json
import sys
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "research" / "data" / "raw"
OUT = ROOT / "app" / "public" / "data" / "market.json"
MANIFEST = ROOT / "research" / "data" / "manifest.json"

KF = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/{}.zip"
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"
KF_FILES = {
    "factors": "F-F_Research_Data_Factors_daily_CSV",
    "industries": "12_Industry_Portfolios_Daily_CSV",
}
FRED_SERIES = ["DGS10", "DTB3", "USREC"]
START = 19620102

INDUSTRY_NAMES = {
    "NoDur": "Consumer non-durables",
    "Durbl": "Consumer durables",
    "Manuf": "Manufacturing",
    "Enrgy": "Energy",
    "Chems": "Chemicals",
    "BusEq": "Business equipment (tech)",
    "Telcm": "Telecom",
    "Utils": "Utilities",
    "Shops": "Retail & wholesale",
    "Hlth": "Healthcare",
    "Money": "Finance",
    "Other": "Other",
}


def fetch(url: str, dest: Path, refresh: bool) -> Path:
    if refresh or not dest.exists():
        req = urllib.request.Request(url, headers={"User-Agent": "research-script/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            dest.write_bytes(r.read())
    return dest


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def read_kf_block(zpath: Path, header_hint: str | None = None) -> pd.DataFrame:
    """Parse the first daily table in a Ken French CSV zip (value-weighted block)."""
    with zipfile.ZipFile(zpath) as z:
        text = z.read(z.namelist()[0]).decode("latin-1")
    lines = text.splitlines()
    start = None
    for i, ln in enumerate(lines):
        if ln.startswith(",") and (header_hint is None or header_hint in ln):
            start = i
            break
    if start is None:
        raise ValueError(f"no table header in {zpath}")
    rows = []
    for ln in lines[start + 1:]:
        parts = [p.strip() for p in ln.split(",")]
        if not parts[0].isdigit() or len(parts[0]) != 8:
            break
        rows.append(parts)
    cols = [c.strip() for c in lines[start].split(",")][1:]
    df = pd.DataFrame(rows, columns=["date"] + cols)
    df["date"] = df["date"].astype(int)
    df = df.set_index("date").astype(float)
    df[df <= -99.99] = np.nan
    return df / 100.0  # percent -> decimal


def read_fred(p: Path) -> pd.Series:
    df = pd.read_csv(p)
    df.columns = ["date", "v"]
    df["v"] = pd.to_numeric(df["v"], errors="coerce")
    df["date"] = pd.to_datetime(df["date"])
    return df.set_index("date")["v"].dropna()


def bond_returns(y: np.ndarray, dates: pd.DatetimeIndex, maturity: float = 10.0) -> np.ndarray:
    """Approximate daily total return of a constant-maturity 10y par bond.

    r_t = carry + price change, with price change from modified duration and
    convexity of a semi-annual par bond at yesterday's yield (second-order
    Taylor expansion). Carry accrues yesterday's yield over calendar days.
    """
    out = np.zeros_like(y)
    days = np.diff(dates.values).astype("timedelta64[D]").astype(float)
    for t in range(1, len(y)):
        y0, y1 = y[t - 1], y[t]
        n = 2 * maturity
        disc = (1 + y0 / 2) ** (-n)
        dur = (1 - disc) / y0
        conv = 2 / y0 ** 2 * (1 - disc) - 2 * maturity / (y0 * (1 + y0 / 2) ** (n + 1))
        dy = y1 - y0
        out[t] = y0 * days[t - 1] / 365.0 - dur * dy + 0.5 * conv * dy * dy
    return out


def main(refresh: bool = False) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    files = {}
    for key, name in KF_FILES.items():
        files[key] = fetch(KF.format(name), RAW / f"{name}.zip", refresh)
    for s in FRED_SERIES:
        files[s] = fetch(FRED.format(s), RAW / f"{s}.csv", refresh)

    fac = read_kf_block(files["factors"])
    ind = read_kf_block(files["industries"])  # first block = value weighted
    df = fac.join(ind, how="inner")
    df = df[df.index >= START].dropna()
    dates = pd.to_datetime(df.index.astype(str), format="%Y%m%d")

    dgs10 = read_fred(files["DGS10"]).reindex(dates, method="ffill") / 100.0
    dtb3 = read_fred(files["DTB3"]).reindex(dates, method="ffill") / 100.0
    rec = read_fred(files["USREC"]).resample("D").ffill().reindex(dates, method="ffill")

    mkt = (df["Mkt-RF"] + df["RF"]).values
    bond = bond_returns(dgs10.values, dates)
    bond[0] = 0.0

    assets = [
        {"id": "MKT", "name": "US stock market", "group": "Broad"},
        {"id": "BOND10", "name": "10y US Treasury (constructed)", "group": "Broad"},
        {"id": "CASH", "name": "T-bills (cash)", "group": "Broad"},
    ] + [{"id": k, "name": v, "group": "Industry"} for k, v in INDUSTRY_NAMES.items()]

    rets = {"MKT": mkt, "BOND10": bond, "CASH": df["RF"].values}
    for k in INDUSTRY_NAMES:
        rets[k] = df[k].values

    out = {
        "meta": {
            "start": int(df.index[0]),
            "end": int(df.index[-1]),
            "n": int(len(df)),
            "units": "daily simple total returns, decimal",
            "sources": {
                "Ken French Data Library": "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html",
                "FRED": "https://fred.stlouisfed.org/",
            },
        },
        "dates": [int(d) for d in df.index],
        "assets": assets,
        "returns": {k: [round(float(x), 7) for x in v] for k, v in rets.items()},
        "macro": {
            "y10": [round(float(x), 5) for x in dgs10.values],
            "y3m": [round(float(x), 5) for x in dtb3.values],
            "recession": [int(x) for x in rec.fillna(0).values],
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    MANIFEST.write_text(json.dumps({
        "files": {p.name: sha256(p) for p in files.values()},
        "panel": {"start": out["meta"]["start"], "end": out["meta"]["end"], "n": out["meta"]["n"]},
        "panel_sha256": sha256(OUT),
    }, indent=2))
    ann = lambda r: (np.prod(1 + r) ** (252 / len(r)) - 1, np.std(r) * np.sqrt(252))
    for k in ["MKT", "BOND10", "CASH", "BusEq", "Utils"]:
        g, v = ann(rets[k])
        print(f"{k:7s} CAGR {g:6.2%}  vol {v:6.2%}")
    print(f"wrote {OUT} ({OUT.stat().st_size/1e6:.1f} MB), {len(df)} days {df.index[0]}..{df.index[-1]}")


if __name__ == "__main__":
    main(refresh="--refresh" in sys.argv)
