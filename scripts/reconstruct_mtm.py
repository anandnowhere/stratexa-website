#!/usr/bin/env python3
"""Reconstruct intraday MTM for recent sessions from Fyers 1-minute option prices.

Historical report CSVs record leg instrument/expiry/side/qty/entry price and
exit timestamp/price, but no entry time and no MTM snapshots. Entry price is
the open of the entry-minute candle in the backtest data, so entry minute is
recovered by matching recorded entry price to candle opens (chronological,
batch-grouped). Minute MTM = realised P&L of exited legs + unrealised P&L of
open legs at candle close. Final point reconciles to recorded session P&L.

Run on OVH with the Historical Data venv (pandas + fyers_apiv3):
  ~/Historical Data/.venv/bin/python scripts/reconstruct_mtm.py \
      --summary public/portal_summary.json \
      --reports-dir /var/lib/stratexa-api/private/reports \
      --historical-dir "$HOME/Historical Data"
Cached parquet candles are used first; missing contracts are fetched via the
existing Fyers client (auto-refreshing token) and cached as parquet. No orders.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
WEEKLY_CODE = {1: "1", 2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "O", 11: "N", 12: "D"}

# Strategy code -> private report CSV (exit timestamps per leg).
REPORT_FILES = {
    "APEX": "Stratexa_BankNifty_Intraday_Scalper_Trades.csv",
    "PULSE": "Stratexa_Sensex_Intraday_Scalper_Trades.csv",
    "RANGER": "Stratexa_Nifty_Range_Breakout_Trades.csv",
    "CALM": "Stratexa_Sensex_Adaptive_Scalper_Trades.csv",
    "STEADY": "Stratexa_Low_Vol_1000_Straddle_Trades.csv",
    "DAWN": "Stratexa_Institutional_0930_Straddle_Trades.csv",
    "SCALP": "Stratexa_Nifty_Intraday_Scalper_Trades.csv",
    "CREST": "Stratexa_Systematic_Call_Sell_Trades.csv",
    "VECTOR-S": "Stratexa_AI_Tactical_Selling_Trades.csv",
    "VECTOR-B": "Stratexa_AI_Tactical_Buying_Trades.csv",
    "DECAY": "Stratexa_10AM_Decay_Momentum_Trades.csv",
    "SHIELD": "Stratexa_Nifty_Trend_Shield_Short_Trades.csv",
    "SURGE": "Stratexa_Nifty_Trend_Momentum_Buying_Trades.csv",
}


def symbol_candidates(instrument: str, expiry: str) -> list[str]:
    m = re.fullmatch(r"(\w+)(?: \d{4}-\d{2}-\d{2})? (\d+) (CE|PE)", instrument.strip())
    if not m:
        return []
    und, strike, typ = m.groups()
    y, mo, d = (int(x) for x in expiry.split("-"))
    ex = "BSE" if und == "SENSEX" else "NSE"
    monthly = f"{ex}:{und}{str(y)[2:]}{MONTHS[mo - 1]}{strike}{typ}"
    weekly = f"{ex}:{und}{str(y)[2:]}{WEEKLY_CODE[mo]}{d:02d}{strike}{typ}"
    # Monthly expiries fall in the last week; earlier dates are weekly
    # contracts (monthly symbol would be a different, later expiry).
    return [monthly, weekly] if d >= 25 else [weekly, monthly]


class CandleStore:
    """date -> {minute_of_day: (open, close)} per contract, cache + Fyers."""

    def __init__(self, historical: Path, date_from: str, date_to: str):
        self.hist = historical
        self.date_from, self.date_to = date_from, date_to
        self.cache: dict[str, dict[str, dict[int, tuple[float, float]]]] = {}
        self._client = None
        self.fetched = 0
        self.cached = 0

    def _parquet_path(self, symbol: str, expiry: str) -> Path | None:
        und = re.search(r":([A-Z]+)", symbol).group(1)
        fname = symbol.replace(":", "_") + ".parquet"
        for root in (self.hist / "options", self.hist / "data" / "options"):
            p = root / und / "1m" / f"expiry={expiry}" / fname
            if p.is_file():
                return p
        return None

    def _load_parquet(self, path: Path):
        import pandas as pd

        df = pd.read_parquet(path, columns=["datetime", "open", "close"])
        out: dict[str, dict[int, tuple[float, float]]] = defaultdict(dict)
        for ts, o, c in zip(df["datetime"], df["open"], df["close"]):
            d = ts.strftime("%Y-%m-%d")
            if self.date_from <= d <= self.date_to:
                out[d][ts.hour * 60 + ts.minute] = (float(o), float(c))
        return out

    def _fetch(self, symbol: str):
        if self._client is None:
            sys.path.insert(0, str(self.hist))
            from client import FyersClient

            self._client = FyersClient()
        res = self._client.get_fno_history(symbol, self.date_from, self.date_to, resolution="1")
        candles = res.get("candles") or []
        out: dict[str, dict[int, tuple[float, float]]] = defaultdict(dict)
        for row in candles:
            dt = datetime.fromtimestamp(int(row[0]), IST)
            out[dt.strftime("%Y-%m-%d")][dt.hour * 60 + dt.minute] = (float(row[1]), float(row[4]))
        if out:
            self.fetched += 1
            self._save_parquet(symbol, candles)
        return out

    def _save_parquet(self, symbol: str, candles):
        try:
            import pandas as pd

            und = re.search(r":([A-Z]+)", symbol).group(1)
            # Expiry unknown from symbol alone here; caller sets _save_expiry.
            expiry = getattr(self, "_save_expiry", None)
            if not expiry:
                return
            path = self.hist / "options" / und / "1m" / f"expiry={expiry}" / (symbol.replace(":", "_") + ".parquet")
            if path.exists():
                return
            path.parent.mkdir(parents=True, exist_ok=True)
            df = pd.DataFrame(
                {
                    "datetime": [datetime.fromtimestamp(int(r[0]), IST) for r in candles],
                    "timestamp": [int(r[0]) for r in candles],
                    "open": [float(r[1]) for r in candles],
                    "high": [float(r[2]) for r in candles],
                    "low": [float(r[3]) for r in candles],
                    "close": [float(r[4]) for r in candles],
                    "volume": [int(r[5]) if len(r) > 5 else 0 for r in candles],
                }
            )
            df.to_parquet(path, index=False)
        except Exception as exc:  # cache is best-effort
            print(f"cache save failed {symbol}: {exc}", file=sys.stderr)

    def get(self, instrument: str, expiry: str):
        """Return (symbol, candles) for first candidate with data, else (None, {})."""
        for symbol in symbol_candidates(instrument, expiry):
            if symbol in self.cache:
                if self.cache[symbol]:
                    return symbol, self.cache[symbol]
                continue
            path = self._parquet_path(symbol, expiry)
            data = self._load_parquet(path) if path else {}
            if data:
                self.cached += 1
            else:
                self._save_expiry = expiry
                try:
                    data = self._fetch(symbol)
                except Exception as exc:
                    print(f"fetch failed {symbol}: {exc}", file=sys.stderr)
                    data = {}
            self.cache[symbol] = data
            if data:
                return symbol, data
        return None, {}


def exit_times(reports: Path, code: str, iso_date: str, positions: list[dict]) -> list[int | None]:
    """Per-leg exit minute from private CSV, matched in row order."""
    fname = REPORT_FILES.get(code)
    if not fname or not (reports / fname).is_file():
        return [None] * len(positions)
    rows = []
    with open(reports / fname, newline="") as fh:
        for r in csv.DictReader(fh):
            ts = str(r.get("Timestamp") or "")
            if iso_date not in ts:
                continue
            t = re.search(r"(\d{1,2}):(\d{2})", ts)
            rows.append(
                {
                    "instrument": str(r.get("Instrument") or "").strip(),
                    "entry": float(str(r.get("Entry Price") or 0).replace(",", "")),
                    "exit": float(str(r.get("Exit Price") or 0).replace(",", "")),
                    "mins": int(t.group(1)) * 60 + int(t.group(2)) if t else None,
                    "used": False,
                }
            )
    out = []
    for p in positions:
        hit = None
        for r in rows:
            if r["used"] or r["instrument"] != p["instrument"]:
                continue
            if abs(r["entry"] - p["entry_price"]) < 0.011 and abs(r["exit"] - p["exit_price"]) < 0.011:
                hit = r
                break
        if hit:
            hit["used"] = True
            out.append(hit["mins"])
        else:
            out.append(None)
    return out


def infer_entry_times(candidates: list[list[int]]) -> list[int] | None:
    """Non-decreasing entry minutes, preferring shared batches and early entry."""
    if any(not c for c in candidates):
        return None
    # DP over legs; state = chosen minute for current leg.
    dp = {t: (t / 10000.0, [t]) for t in candidates[0]}
    for cands in candidates[1:]:
        nxt = {}
        for t in cands:
            best = None
            for pt, (cost, path) in dp.items():
                if pt > t:
                    continue
                c = cost + (0 if pt == t else 10 + (t - pt) / 1000.0)
                if best is None or c < best[0]:
                    best = (c, path + [t])
            if best:
                nxt[t] = best
        if not nxt:
            return None
        dp = nxt
    return min(dp.values(), key=lambda x: x[0])[1]


def reconstruct(store: CandleStore, reports: Path, code: str, sess: dict):
    positions = sess.get("positions") or []
    date = sess["iso_date"]
    exits = exit_times(reports, code, date, positions)
    legs = []
    for p, exit_mins in zip(positions, exits):
        symbol, candles = store.get(p["instrument"], p["expiry"])
        day = candles.get(date) or {}
        if not day or exit_mins is None:
            return None, f"no candles/exit time for {p['instrument']}"
        cands = sorted(t for t, (o, _c) in day.items() if abs(o - p["entry_price"]) < 0.011 and t <= exit_mins)
        if not cands:  # some backtests record entry at candle close
            cands = sorted(t for t, (_o, c) in day.items() if abs(c - p["entry_price"]) < 0.011 and t <= exit_mins)
        legs.append({**p, "symbol": symbol, "day": day, "exit_mins": exit_mins, "cands": cands})
    entries = infer_entry_times([l["cands"] for l in legs])
    if entries is None:
        bad = [legs[i]["instrument"] for i, c in enumerate([l["cands"] for l in legs]) if not c]
        return None, f"entry minute not found for {bad or 'chronology'}"
    for leg, entry in zip(legs, entries):
        leg["entry_mins"] = entry
    # Validate exit candle close vs recorded exit price.
    max_exit_diff = 0.0
    for leg in legs:
        close = (leg["day"].get(leg["exit_mins"]) or (None, None))[1]
        if close is not None:
            max_exit_diff = max(max_exit_diff, abs(close - leg["exit_price"]))
    first, last = min(entries), max(l["exit_mins"] for l in legs)
    series = []
    last_close: dict[int, float] = {}
    for t in range(555, last + 1):
        total = 0.0
        for i, leg in enumerate(legs):
            if t >= leg["exit_mins"]:
                total += leg["pnl"]
            elif t >= leg["entry_mins"]:
                close = (leg["day"].get(t) or (None, None))[1]
                if close is not None:
                    last_close[i] = close
                close = last_close.get(i, leg["entry_price"])
                sign = 1 if leg["order_type"].upper().startswith("BUY") else -1
                total += sign * (close - leg["entry_price"]) * leg["qty"]
        if t == 555 or t % 5 == 0 or t in entries or t == last:
            series.append([t, round(total, 2)])
    if abs(series[-1][1] - sess["pnl"]) > 0.011:
        return None, f"final {series[-1][1]} != recorded {sess['pnl']}"
    info = {"entries": entries, "max_exit_diff": round(max_exit_diff, 2), "points": len(series)}
    return series, info


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--summary", required=True)
    ap.add_argument("--output")
    ap.add_argument("--reports-dir", required=True)
    ap.add_argument("--historical-dir", required=True)
    args = ap.parse_args()
    summary_path = Path(args.summary)
    data = json.loads(summary_path.read_text())
    dates = [s["iso_date"] for st in data["strategies"] for s in st.get("recent_sessions") or []]
    store = CandleStore(Path(args.historical_dir).expanduser(), min(dates), max(dates))
    report = {}
    for strat in data["strategies"]:
        for sess in strat.get("recent_sessions") or []:
            if strat.get("currency") == "USD":
                continue
            series, info = reconstruct(store, Path(args.reports_dir), strat["code"], sess)
            key = f"{strat['code']} {sess['iso_date']}"
            if series:
                sess["mtm_series"] = series
                sess["mtm_source"] = "Reconstructed from historical market prices"
                report[key] = {"ok": True, **info}
            else:
                sess.pop("mtm_series", None)
                sess.pop("mtm_source", None)
                report[key] = {"ok": False, "reason": info}
            print(key, report[key])
    Path(args.output or summary_path).write_text(json.dumps(data, separators=(",", ":")))
    ok = sum(1 for v in report.values() if v["ok"])
    print(json.dumps({"ok": ok, "total": len(report), "fetched": store.fetched, "cached": store.cached}))


if __name__ == "__main__":
    main()
