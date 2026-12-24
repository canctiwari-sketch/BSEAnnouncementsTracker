"""
NSE's daily "PR" zip — the one free, official, daily source of market cap.

https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PRddmmyy.zip
  mcapDDMMYYYY.csv  issue size x close for every NSE stock, mainboard + SME
  pdDDMMYYYY.csv    prices incl. 52-week high / low

The main bhavcopy (used for returns in rel_strength.py) has neither field.
One ~650 KB download covers the whole exchange, so workers should prefer this
over per-company lookups. BSE-only companies are not in it.
"""
import io
import csv
import zipfile
from datetime import datetime, timedelta

import requests

PR_URL = "https://nsearchives.nseindia.com/archives/equities/bhavcopy/pr/PR{d}.zip"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36")
SEARCH_DAYS = 10     # covers long weekends + holidays
MIN_SYMBOLS = 1500   # fewer than this = truncated file, don't trust it
PD_SERIES = {"EQ", "BE", "BZ", "SM", "ST", "SZ"}


def _num(v):
    try:
        return float(str(v).replace(",", "").strip())
    except (TypeError, ValueError):
        return 0.0


def _rows(z, prefix):
    name = next(n for n in z.namelist() if n.lower().startswith(prefix) and n.lower().endswith(".csv"))
    text = z.read(name).decode("utf-8", errors="replace")
    for row in csv.DictReader(io.StringIO(text)):
        yield {(k or "").strip(): (v or "").strip() for k, v in row.items() if isinstance(v, str)}


def _parse(content):
    z = zipfile.ZipFile(io.BytesIO(content))
    mcap = {}
    for r in _rows(z, "mcap"):
        v = _num(r.get("Market Cap(Rs.)"))
        if r.get("Symbol") and v > 0:
            mcap[r["Symbol"]] = v
    hi52 = {}
    try:
        for r in _rows(z, "pd"):
            hi, lo = _num(r.get("HI_52_WK")), _num(r.get("LO_52_WK"))
            if r.get("SYMBOL") and r.get("SERIES") in PD_SERIES and hi > 0:
                hi52[r["SYMBOL"]] = (hi, lo)
    except Exception as e:
        print(f"  NSE daily: 52-week file unreadable ({e})", flush=True)
    return mcap, hi52


def load(log=print):
    """Latest trading day's {"date", "mcap": {symbol: rupees}, "hi52":
    {symbol: (high, low)}}, or None if NSE's archive is unavailable — callers
    must then keep their previous source, never blank out existing values."""
    day = datetime.utcnow() + timedelta(hours=5, minutes=30)   # IST
    for _ in range(SEARCH_DAYS):
        if day.weekday() < 5:
            try:
                r = requests.get(PR_URL.format(d=day.strftime("%d%m%y")),
                                 headers={"User-Agent": UA}, timeout=30)
                if r.status_code == 200 and r.content[:2] == b"PK":
                    mcap, hi52 = _parse(r.content)
                    if len(mcap) >= MIN_SYMBOLS:
                        log(f"NSE daily file {day:%Y-%m-%d}: {len(mcap)} market caps, {len(hi52)} 52-week ranges")
                        return {"date": day.strftime("%Y-%m-%d"), "mcap": mcap, "hi52": hi52}
                    log(f"NSE daily file {day:%Y-%m-%d}: only {len(mcap)} symbols — ignoring")
            except Exception as e:
                log(f"NSE daily file {day:%Y-%m-%d} error: {e}")
        day -= timedelta(days=1)
    log("::warning::NSE daily market-cap file unavailable — keeping previous market caps")
    return None
