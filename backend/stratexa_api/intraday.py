"""Recorded intraday MTM series.

A background recorder polls the public dashboard feed during market hours and
persists one point per strategy per minute (realised + unrealised MTM) in
SQLite, so strategy detail charts can draw the full session curve instead of
only the points seen since page load. Points reconstructed after the fact
from historical market prices (see scripts/backfill_intraday.py) are stored
with source='reconstructed' and are overwritten by genuinely recorded points
for the same minute. No orders are placed; the feed is read-only.
"""
from __future__ import annotations

import threading
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")
SESSION_START = 9 * 60 + 15   # 09:15 IST
SESSION_END = 15 * 60 + 40    # 15:40 IST (display axis end)
RETENTION_DAYS = 120

# Feed key -> public strategy id (mirrors portal.html / services.STRATEGY_FEED_KEYS)
FEED_TO_STRATEGY = {
    "strategy_1": "strat_1", "strategy_2": "strat_2", "strategy_3": "strat_3",
    "strategy_4a": "strat_4a", "strategy_4b": "strat_4b", "strategy_5": "strat_5",
    "strategy_6": "strat_6", "strategy_7": "strat_7", "strategy_8": "strat_7b",
    "strategy_9": "strat_8", "strategy_10": "strat_9", "strategy_11": "strat_10",
    "strategy_12": "strat_11", "strategy_btc": "strat_btc",
}
BOT_TO_STRATEGY = {
    "big_candle_itm1_h400": "strat_bc", "opt_orb30_step2010": "strat_orb",
    "short_4lot_r2_notp": "strat_4l", "hw_buy_ce": "strat_hw",
    "decay_momentum": "strat_dm",
}
KNOWN_STRATEGIES = set(FEED_TO_STRATEGY.values()) | set(BOT_TO_STRATEGY.values())


def _f(value, default=0.0):
    try:
        out = float(value)
    except (TypeError, ValueError):
        return default
    return out if out == out and abs(out) != float("inf") else default


def feed_stamp(data: dict):
    """(date_iso, minute_of_day) from feed last_update, or (None, None)."""
    raw = str((data or {}).get("last_update") or "")
    try:
        dt = datetime.strptime(raw[:16], "%Y-%m-%d %H:%M")
    except ValueError:
        return None, None
    return dt.strftime("%Y-%m-%d"), dt.hour * 60 + dt.minute


def parse_feed_points(data: dict) -> list[dict]:
    """One MTM point per strategy from a dashboard feed payload."""
    date_iso, minute = feed_stamp(data)
    if not date_iso or not (SESSION_START <= minute <= SESSION_END):
        return []
    points = []
    for feed_key, strategy_id in FEED_TO_STRATEGY.items():
        sd = data.get(feed_key)
        if not isinstance(sd, dict):
            continue
        if sd.get("realized_pnl") is not None:
            realized = _f(sd.get("realized_pnl"))
        else:
            realized = sum(_f(p.get("pnl")) for p in sd.get("closed_positions") or []
                           if str(p.get("exit_time") or "")[:10] == date_iso)
        unrealized = _f(sd.get("pnl"))
        points.append({
            "strategy_id": strategy_id, "date": date_iso, "minute": minute,
            "mtm": round(realized + unrealized, 2),
            "realized": round(realized, 2), "unrealized": round(unrealized, 2),
            "status": str(sd.get("status") or ""),
        })
    for bot in data.get("standalone_bots") or []:
        if not isinstance(bot, dict):
            continue
        strategy_id = BOT_TO_STRATEGY.get(bot.get("id"))
        if not strategy_id:
            continue
        realized = _f(bot.get("realized_today"))
        unrealized = _f(bot.get("unrealized"))
        points.append({
            "strategy_id": strategy_id, "date": date_iso, "minute": minute,
            "mtm": round(realized + unrealized, 2),
            "realized": round(realized, 2), "unrealized": round(unrealized, 2),
            "status": str(bot.get("status") or ""),
        })
    return points


def store_points(db, points: list[dict], source: str = "recorded") -> int:
    """Idempotent upsert. Recorded points always win; reconstructed points
    never overwrite a recorded point for the same minute."""
    if not points:
        return 0
    now_iso = datetime.now(IST).isoformat()
    with db.tx() as c:
        for p in points:
            c.execute(
                """INSERT INTO intraday_mtm(strategy_id,date,minute,mtm,realized,unrealized,status,source,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(strategy_id,date,minute) DO UPDATE SET
                     mtm=excluded.mtm, realized=excluded.realized,
                     unrealized=excluded.unrealized, status=excluded.status,
                     source=excluded.source, updated_at=excluded.updated_at
                   WHERE excluded.source='recorded' OR intraday_mtm.source!='recorded'""",
                (p["strategy_id"], p["date"], int(p["minute"]), _f(p["mtm"]),
                 _f(p.get("realized")), _f(p.get("unrealized")),
                 str(p.get("status") or ""), source, now_iso))
    return len(points)


def get_series(db, strategy_id: str, date_iso: str) -> list[dict]:
    rows = db.all(
        """SELECT minute,mtm,realized,unrealized,status,source FROM intraday_mtm
           WHERE strategy_id=? AND date=? ORDER BY minute""",
        (strategy_id, date_iso))
    return [{
        "minute": r["minute"],
        "time": f"{r['minute'] // 60:02d}:{r['minute'] % 60:02d}",
        "mtm": r["mtm"], "realized": r["realized"], "unrealized": r["unrealized"],
        "status": r["status"], "source": r["source"],
    } for r in rows]


def latest_series_date(db, strategy_id: str, on_or_before: str):
    row = db.one(
        "SELECT MAX(date) AS d FROM intraday_mtm WHERE strategy_id=? AND date<=?",
        (strategy_id, on_or_before))
    return row["d"] if row else None


def prune(db, retention_days: int = RETENTION_DAYS):
    cutoff = (datetime.now(IST).date() - timedelta(days=retention_days)).isoformat()
    db.execute("DELETE FROM intraday_mtm WHERE date<?", (cutoff,))


def in_recording_window(now_ist: datetime) -> bool:
    if now_ist.weekday() >= 5:
        return False
    minute = now_ist.hour * 60 + now_ist.minute
    return SESSION_START - 5 <= minute <= SESSION_END + 5


class IntradayRecorder(threading.Thread):
    """Polls the dashboard feed every ~30s in market hours and records MTM."""

    def __init__(self, db, feed_urls, interval_seconds: int = 30):
        super().__init__(daemon=True, name="intraday-recorder")
        self.db = db
        self.feed_urls = tuple(feed_urls)
        self.interval = max(10, int(interval_seconds))
        self._stop = threading.Event()
        self.last_recorded_at = None
        self.last_error = None

    def stop(self):
        self._stop.set()

    def record_once(self) -> int:
        import httpx
        last_err = None
        for url in self.feed_urls:
            try:
                r = httpx.get(url, timeout=8, headers={"Accept": "application/json"})
                if r.status_code != 200:
                    last_err = f"{url}: HTTP {r.status_code}"
                    continue
                points = parse_feed_points(r.json())
                stored = store_points(self.db, points, source="recorded")
                if stored:
                    self.last_recorded_at = datetime.now(IST).isoformat()
                self.last_error = None
                return stored
            except Exception as exc:  # feed hiccup: retry next tick, never crash API
                last_err = f"{url}: {type(exc).__name__}"
        self.last_error = last_err
        return 0

    def run(self):
        last_prune_day = None
        while not self._stop.is_set():
            now_ist = datetime.now(IST)
            try:
                if in_recording_window(now_ist):
                    self.record_once()
                if last_prune_day != now_ist.date():
                    prune(self.db)
                    last_prune_day = now_ist.date()
            except Exception as exc:
                self.last_error = type(exc).__name__
            self._stop.wait(self.interval)
