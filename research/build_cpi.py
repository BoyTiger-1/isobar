"""Consumer prices for the savings planner's "after inflation" view.

Downloads CPI-U, all items, U.S. city average, seasonally adjusted (BLS series CUSR0000SA0, the
same series FRED publishes as CPIAUCSL) from the public BLS API, no key, in 10-year requests.
Writes app/public/data/cpi.json with one value per month. Kept apart from build_data.py so it
never touches the market panel that every model result is computed from.
"""
import hashlib
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "research" / "data" / "raw" / "bls_CUSR0000SA0.json"
OUT = ROOT / "app" / "public" / "data" / "cpi.json"
API = "https://api.bls.gov/publicAPI/v2/timeseries/data/"
SERIES = "CUSR0000SA0"


def fetch_all(first: int, last: int) -> dict:
    rows = {}
    for y0 in range(first, last + 1, 10):
        body = json.dumps({"seriesid": [SERIES], "startyear": str(y0), "endyear": str(min(last, y0 + 9))}).encode()
        req = urllib.request.Request(API, data=body, headers={"Content-Type": "application/json", "User-Agent": "research-script/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            res = json.load(r)
        if res.get("status") != "REQUEST_SUCCEEDED":
            raise RuntimeError(res.get("message"))
        for d in res["Results"]["series"][0]["data"]:
            if d["period"].startswith("M") and d["period"] != "M13" and d["value"] not in ("-", ""):
                rows[f"{d['year']}-{d['period'][1:]}"] = float(d["value"])
    return dict(sorted(rows.items()))


def main(refresh: bool = False) -> None:
    if refresh or not RAW.exists():
        RAW.write_text(json.dumps(fetch_all(1962, 2026)))
    rows = json.loads(RAW.read_text())
    # months BLS did not publish (October 2025, lapse in appropriations) are filled log-linearly
    y, mth = map(int, next(iter(rows)).split("-"))
    last = list(rows)[-1]
    filled, full = [], {}
    while True:
        k = f"{y}-{mth:02d}"
        if k in rows:
            full[k] = rows[k]
        else:
            filled.append(k)
            full[k] = None
        if k == last:
            break
        y, mth = (y + 1, 1) if mth == 12 else (y, mth + 1)
    keys = list(full)
    for i, k in enumerate(keys):
        if full[k] is None:
            a = max(j for j in range(i) if full[keys[j]] is not None)
            b = min(j for j in range(i + 1, len(keys)) if full[keys[j]] is not None)
            full[k] = round(full[keys[a]] * (full[keys[b]] / full[keys[a]]) ** ((i - a) / (b - a)), 3)
    rows = full
    out = {
        "source": "U.S. Bureau of Labor Statistics, CPI-U all items, U.S. city average, seasonally adjusted (CUSR0000SA0 = FRED CPIAUCSL)",
        "units": "index 1982-84=100, monthly",
        "start": keys[0], "end": keys[-1],
        "values": [rows[k] for k in keys],
        "filled": filled,
        "sha256_raw": hashlib.sha256(RAW.read_bytes()).hexdigest(),
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print(f"CPI {out['start']}..{out['end']} ({len(keys)} months) -> {OUT}")


if __name__ == "__main__":
    main()
