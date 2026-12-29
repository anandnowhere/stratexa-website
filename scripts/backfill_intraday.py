#!/usr/bin/env python3
"""Backfill today's elapsed intraday MTM minutes into intraday_mtm.

Uses real leg entry/exit times/prices from the dashboard feed plus 1-minute
historical market prices (same candle store as reconstruct_mtm.py) to rebuild
minute MTM (realised of exited legs + unrealised of open legs at candle
close) from 09:15 to the feed minute. Stored as source='reconstructed';
genuinely recorded points are never overwritten. Strategies whose legs lack
candles/times are skipped and reported, never fabricated.

Run on OVH with the Historical Data venv:
  ~/Historical\\ Data/.venv/bin/python scripts/backfill_intraday.py \
      --db /var/lib/stratexa-api/stratexa.db --historical-dir "$HOME/Historical Data"
"""
from __future__ import annotations

import argparse
import json
import re
import sqlite3
import sys
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
from reconstruct_mtm import CandleStore  # noqa: E402

IST = ZoneInfo("Asia/Kolkata")
FEED_TO_STRATEGY = {
    "strategy_1": "strat_1", "strategy_2": "strat_2", "strategy_3": "strat_3",
    "strategy_4a": "strat_4a", "strategy_4b": "strat_4b", "strategy_5": "strat_5",
    "strategy_6": "strat_6", "strategy_7": "strat_7", "strategy_8": "strat_7b",
    "strategy_9": "strat_8", "strategy_10": "strat_9", "strategy_11": "strat_10",
    "strategy_12": "strat_11", "strategy_btc": "strat_btc",
}
MONTHS = {m: i + 1 for i, m in enumerate(
    ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"])}


def parse_instrument(tsym: str):
    """BANKNIFTY29DEC26C63200 -> ('BANKNIFTY 63200 CE', '2026-12-29', None)
    SENSEX26DEC82400CE (monthly, no day) -> (None, None, 'BSE:SENSEX26DEC82400CE')"""
    text = str(tsym or "").strip()
    m = re.fullmatch(r"([A-Z]+)(\d{2})([A-Z]{3})(\d{2})([CP])(\d+(?:\.\d+)?)", text)
    if m:
        und, dd, mon, yy, cp, strike = m.groups()
        expiry = f"20{yy}-{MONTHS[mon]:02d}-{int(dd):02d}"
        return f"{und} {strike} {'CE' if cp == 'C' else 'PE'}", expiry, None
    m = re.fullmatch(r"([A-Z]+)(\d{2})([A-Z]{3})(\d+(?:\.\d+)?)(CE|PE)", text)
    if m:
        und = m.group(1)
        ex = "BSE" if und == "SENSEX" else "NSE"
        return None, None, f"{ex}:{text}"
    return None, None, None


def minute_of(ts: str):
    m = re.search(r"(\d{1,2}):(\d{2})", str(ts or ""))
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None


def build_series(store, sd, date_iso, end_minute):
    legs = []
    for p in sd.get("closed_positions") or []:
        if str(p.get("exit_time") or "")[:10] != date_iso:
            continue
        legs.append({"tsym": p.get("instrument"), "side": p.get("order_type") or "SELL",
                     "qty": float(p.get("qty") or 0), "entry": float(p.get("entry_price") or 0),
                     "entry_min": minute_of(p.get("entry_time")),
                     "exit_min": minute_of(p.get("exit_time")),
                     "pnl": float(p.get("pnl") or 0)})
    if str(sd.get("status") or "").upper() != "CLOSED_FOR_DAY":
        for p in sd.get("positions") or []:
            if p.get("active") is False:
                continue
            if str(p.get("entry_time") or "")[:10] != date_iso:
                continue
            legs.append({"tsym": p.get("tsym") or p.get("symbol"), "side": p.get("side") or "SELL",
                         "qty": float(p.get("qty") or 0), "entry": float(p.get("entry_price") or 0),
                         "entry_min": minute_of(p.get("entry_time")), "exit_min": None, "pnl": None})
    if not legs:
        return [], "no legs today"
    for leg in legs:
        if leg["entry_min"] is None or (leg["pnl"] is not None and leg["exit_min"] is None):
            return [], f"missing leg times {leg['tsym']}"
        instrument, expiry, direct = parse_instrument(leg["tsym"])
        if direct:
            if direct not in store.cache:
                try:
                    store.cache[direct] = store._fetch(direct)
                except Exception as exc:
                    print(f"fetch failed {direct}: {exc}", file=sys.stderr)
                    store.cache[direct] = {}
            candles = store.cache[direct]
        elif instrument:
            _sym, candles = store.get(instrument, expiry)
        else:
            return [], f"unparseable instrument {leg['tsym']}"
        day = candles.get(date_iso) or {}
        if not day:
            return [], f"no candles for {leg['tsym']}"
        leg["day"] = day
    points = []
    last_close: dict[int, float] = {}
    for t in range(555, end_minute + 1):
        realized = unrealized = 0.0
        for i, leg in enumerate(legs):
            if leg["exit_min"] is not None and t >= leg["exit_min"]:
                realized += leg["pnl"]
                continue
            if t < leg["entry_min"]:
                continue
            candle = leg["day"].get(t)
            if candle is not None:
                last_close[i] = candle[1]
            price = last_close.get(i, leg["entry"])
            sign = -1.0 if str(leg["side"]).upper() == "SELL" else 1.0
            unrealized += sign * (price - leg["entry"]) * leg["qty"]
        points.append({"minute": t, "mtm": round(realized + unrealized, 2),
                       "realized": round(realized, 2), "unrealized": round(unrealized, 2)})
    return points, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="/var/lib/stratexa-api/stratexa.db")
    ap.add_argument("--historical-dir", required=True)
    ap.add_argument("--feed-url", default="https://dashboard.stratexa.in/api/status")
    ap.add_argument("--feed-file", default="")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if args.feed_file:
        feed = json.loads(Path(args.feed_file).read_text())
    else:
        req = urllib.request.Request(args.feed_url, headers={
            "Accept": "application/json", "User-Agent": "StratexaIntradayBackfill/1.0"})
        with urllib.request.urlopen(req, timeout=15) as r:
            feed = json.load(r)
    stamp = str(feed.get("last_update") or "")
    date_iso, end_minute = stamp[:10], minute_of(stamp)
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_iso) or end_minute is None:
        raise SystemExit(f"bad feed stamp {stamp!r}")
    store = CandleStore(Path(args.historical_dir), date_iso, date_iso)
    conn = sqlite3.connect(args.db)
    conn.execute("""CREATE TABLE IF NOT EXISTS intraday_mtm(
        strategy_id TEXT NOT NULL, date TEXT NOT NULL, minute INTEGER NOT NULL,
        mtm REAL NOT NULL, realized REAL NOT NULL DEFAULT 0, unrealized REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'recorded',
        updated_at TEXT NOT NULL, PRIMARY KEY(strategy_id,date,minute))""")
    now_iso = datetime.now(IST).isoformat()
    for feed_key, strategy_id in FEED_TO_STRATEGY.items():
        sd = feed.get(feed_key)
        if not isinstance(sd, dict):
            continue
        points, error = build_series(store, sd, date_iso, end_minute)
        live_total = round(float(sd.get("realized_pnl") or 0) + float(sd.get("pnl") or 0), 2)
        if error:
            print(f"{strategy_id}: skipped ({error}) live_total={live_total}")
            continue
        if not args.dry_run:
            conn.executemany(
                """INSERT INTO intraday_mtm(strategy_id,date,minute,mtm,realized,unrealized,status,source,updated_at)
                   VALUES(?,?,?,?,?,?,?,'reconstructed',?)
                   ON CONFLICT(strategy_id,date,minute) DO UPDATE SET
                     mtm=excluded.mtm, realized=excluded.realized, unrealized=excluded.unrealized,
                     source='reconstructed', updated_at=excluded.updated_at
                   WHERE intraday_mtm.source!='recorded'""",
                [(strategy_id, date_iso, p["minute"], p["mtm"], p["realized"], p["unrealized"],
                  str(sd.get("status") or ""), now_iso) for p in points])
            conn.commit()
        last = points[-1]["mtm"] if points else None
        print(f"{strategy_id}: {len(points)} reconstructed points 09:15-{end_minute // 60:02d}:{end_minute % 60:02d} "
              f"last={last} live_total={live_total} diff={round(last - live_total, 2) if last is not None else None}")
    conn.close()


if __name__ == "__main__":
    main()
