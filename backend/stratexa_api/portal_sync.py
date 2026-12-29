"""Central portal sync: poll each customer's portal server (read-only,
token-authenticated) and persist snapshots, minute intraday P&L and
notifications so the central dashboard shows real, fresh customer data.

Targets come from the environment only:
  PORTAL_SYNC_TARGETS=Krishna=https://krishna.stratexa.in,Sandip=https://sandip.stratexa.in
  PORTAL_SYNC_TOKEN_KRISHNA=...   (mirrored in /root/.stratexa-central-sync-token
  PORTAL_SYNC_TOKEN_SANDIP=...     on that customer's server, chmod 600)

No orders are placed here. Settings write-back and square-off are explicit
customer actions forwarded by main.py through the same token channel.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import httpx

IST = ZoneInfo("Asia/Kolkata")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def ist_iso(dt: datetime | None = None) -> str:
    return (dt or datetime.now(IST)).isoformat(timespec="seconds")


def parse_targets(raw: str) -> dict[str, dict]:
    """'Krishna=https://host,Sandip=https://host' -> {username: {url, token}}."""
    targets: dict[str, dict] = {}
    for part in (raw or "").split(","):
        part = part.strip()
        if not part or "=" not in part:
            continue
        username, url = part.split("=", 1)
        username, url = username.strip(), url.strip().rstrip("/")
        if not username or not url.startswith("https://"):
            continue
        token = os.getenv(f"PORTAL_SYNC_TOKEN_{re.sub(r'[^A-Za-z0-9]', '_', username).upper()}", "")
        targets[username] = {"url": url, "token": token}
    return targets


def market_open(now_ist: datetime | None = None) -> bool:
    now_ist = now_ist or datetime.now(IST)
    if now_ist.weekday() >= 5:
        return False
    minutes = now_ist.hour * 60 + now_ist.minute
    return 9 * 60 + 10 <= minutes <= 15 * 60 + 40


# --------------------------------------------------------------------------
# Persistence
# --------------------------------------------------------------------------
def _snapshot_for_strategy(strat: dict, account: dict, payload_as_of: str) -> dict:
    """Flatten one synced strategy into the snapshot shape the dashboard and
    detail endpoints already read, keeping every real field available."""
    today = strat.get("today") or {}
    open_legs = strat.get("open_legs") or []
    closed_legs = strat.get("closed_legs") or []
    session_date = strat.get("session_date")
    is_today = session_date == datetime.now(IST).strftime("%Y-%m-%d")
    pnl = today.get("pnl_inr")
    label = ("Today P&L" if is_today else f"P&L · {session_date}") if pnl is not None else "P&L unavailable"
    capital = {
        "capital_inr": account.get("capital_inr"),
        "capital_source": account.get("capital_source"),
        "margin_available_inr": account.get("margin_available_inr"),
        "margin_used_inr": account.get("margin_used_inr"),
        "peak_margin_inr": account.get("peak_margin_inr"),
        "scope": "account_shared",
        "as_of": account.get("as_of") or payload_as_of,
        "available": account.get("available"),
        "error": account.get("error"),
    }
    return {
        "pnl_inr": pnl,
        "today_pnl_inr": pnl if is_today else None,
        "pnl_label": label,
        "as_of": strat.get("as_of") or payload_as_of,
        "session_date": session_date,
        "is_today": is_today,
        "status": strat.get("status"),
        "mode": strat.get("mode"),
        "spot": strat.get("spot"),
        "open_positions": len(open_legs),
        "closed_positions_count": sum(1 for l in closed_legs if l.get("status") == "closed"),
        "rejected_positions_count": sum(1 for l in closed_legs if l.get("status") == "rejected"),
        "position_value_inr": strat.get("position_value_inr"),
        "positions": open_legs,
        "closed_positions": closed_legs,
        "orders": strat.get("orders") or [],
        "today": today,
        "realised_inr": today.get("realised_inr"),
        "unrealised_inr": today.get("unrealised_inr"),
        "wins_today": today.get("wins"),
        "losses_today": today.get("losses"),
        "capital": capital,
        "capital_inr": account.get("capital_inr"),
        "margin_available_inr": account.get("margin_available_inr"),
        "margin_used_inr": account.get("margin_used_inr"),
        "greeks": None,
        "greeks_reason": "Greeks are not provided by the strategy feed yet.",
        "trades": strat.get("trades") or [],
        "history": strat.get("trades") or [],
        "daily_pnl": strat.get("daily_pnl") or [],
        "backtests": strat.get("backtests") or [],
        "reports": strat.get("reports") or strat.get("backtests") or [],
        "backtest_quota": strat.get("backtest_quota"),
        "alerts": strat.get("notifications") or [],
        "notifications": strat.get("notifications") or [],
        "settings_current": (strat.get("settings") or {}).get("current") or {},
        "settings_editable": bool((strat.get("settings") or {}).get("editable")),
        "settings_write_back": (strat.get("settings") or {}).get("write_back"),
        "settings_reason": (strat.get("settings") or {}).get("reason"),
        "config_public": strat.get("config_public") or {},
        "lots": strat.get("lots"),
        "lot_size": strat.get("lot_size"),
        "deploy_date": strat.get("deploy_date"),
        "basis": "Gross, before charges",
        "source": "central_portal_sync",
        "sync_as_of": payload_as_of,
    }


def store_payload(db, customer_id: int, payload: dict) -> dict:
    """Persist one portal payload. Idempotent: snapshots replace, intraday
    minutes upsert, notifications insert-or-ignore by event id."""
    payload_as_of = payload.get("as_of") or ist_iso()
    account = payload.get("account") or {}
    # Never let a null/unavailable account feed erase last known capital/margin.
    _prev_acct = db.one("SELECT payload_json FROM portal_account_snapshots WHERE customer_id=?", (customer_id,))
    if _prev_acct:
        try: _old_acct = json.loads(_prev_acct["payload_json"] or "{}")
        except Exception: _old_acct = {}
        account = {**_old_acct, **{k: v for k, v in account.items() if v is not None and v != []}}
    stored = {"strategies": 0, "notifications": 0, "intraday_points": 0}
    now_ist = datetime.now(IST)
    with db.tx() as conn:
        for strat in payload.get("strategies") or []:
            key = strat.get("strategy_key")
            if not key:
                continue
            snapshot = _snapshot_for_strategy(strat, account, payload_as_of)
            # Preserve final session: after close portals roll to next-day
            # WAITING with null PnL; that must not erase today's final data.
            _prev = conn.execute("SELECT snapshot_json FROM customer_strategies WHERE customer_id=? AND strategy_key=?", (customer_id, key)).fetchone()
            if _prev:
                try: _old = json.loads(_prev[0] or "{}")
                except Exception: _old = {}
                _today = now_ist.strftime("%Y-%m-%d")
                _incoming_future = bool(snapshot.get("session_date") and snapshot["session_date"] > _today)
                _incoming_blank = snapshot.get("pnl_inr") is None and not snapshot.get("positions") and not snapshot.get("closed_positions")
                if _old.get("pnl_inr") is not None and (_incoming_future or _incoming_blank):
                    snapshot = {**_old, "sync_as_of": payload_as_of,
                                "settings_current": snapshot.get("settings_current") or _old.get("settings_current") or {},
                                "daily_pnl": snapshot.get("daily_pnl") or _old.get("daily_pnl") or [],
                                "trades": snapshot.get("trades") or _old.get("trades") or [],
                                "history": snapshot.get("history") or _old.get("history") or []}
            conn.execute(
                """INSERT INTO portal_snapshots(customer_id,strategy_key,as_of,payload_json,updated_at)
                   VALUES(?,?,?,?,?)
                   ON CONFLICT(customer_id,strategy_key) DO UPDATE SET
                     as_of=excluded.as_of, payload_json=excluded.payload_json,
                     updated_at=excluded.updated_at""",
                (customer_id, key, payload_as_of, json.dumps(strat), iso(now_utc())))
            # Only enrich strategies already assigned to this customer; sync
            # never creates assignments or touches another customer's rows.
            cur = conn.execute(
                """UPDATE customer_strategies
                   SET snapshot_json=?, mode=COALESCE(?,mode), updated_at=?
                   WHERE customer_id=? AND strategy_key=?""",
                (json.dumps(snapshot), strat.get("mode"), iso(now_utc()), customer_id, key))
            if cur.rowcount:
                stored["strategies"] += 1
                # Settings current values mirror the portal config (read-only
                # display); a pending customer edit is not overwritten.
                settings_current = snapshot.get("settings_current") or {}
                if settings_current:
                    conn.execute(
                        """UPDATE customer_strategies SET settings_json=?
                           WHERE customer_id=? AND strategy_key=?
                             AND settings_status<>'pending_portal_sync'""",
                        (json.dumps(settings_current), customer_id, key))
            today = strat.get("today") or {}
            session_date = strat.get("session_date")
            if session_date and today.get("pnl_inr") is not None:
                minute = now_ist.hour * 60 + now_ist.minute
                if session_date == now_ist.strftime("%Y-%m-%d") and market_open(now_ist):
                    conn.execute(
                        """INSERT INTO portal_intraday
                           (customer_id,strategy_key,date,minute,mtm,realised,unrealised,updated_at)
                           VALUES(?,?,?,?,?,?,?,?)
                           ON CONFLICT(customer_id,strategy_key,date,minute) DO UPDATE SET
                             mtm=excluded.mtm, realised=excluded.realised,
                             unrealised=excluded.unrealised, updated_at=excluded.updated_at""",
                        (customer_id, key, session_date, minute, float(today["pnl_inr"]),
                         float(today.get("realised_inr") or 0),
                         float(today.get("unrealised_inr") or 0), iso(now_utc())))
                    stored["intraday_points"] += 1
        for note in payload.get("notifications") or []:
            event_id = note.get("event_id")
            if not event_id:
                continue
            cur = conn.execute(
                """INSERT OR IGNORE INTO portal_notifications
                   (customer_id,strategy_key,event_id,time_ist,level,title,message,created_at)
                   VALUES(?,?,?,?,?,?,?,?)""",
                (customer_id, note.get("strategy_key"), event_id, note.get("time_ist"),
                 note.get("level") or "info", (note.get("title") or "")[:200],
                 (note.get("message") or "")[:1000], iso(now_utc())))
            stored["notifications"] += cur.rowcount or 0
        conn.execute(
            """INSERT INTO portal_account_snapshots(customer_id,as_of,payload_json,updated_at)
               VALUES(?,?,?,?)
               ON CONFLICT(customer_id) DO UPDATE SET as_of=excluded.as_of,
                 payload_json=excluded.payload_json, updated_at=excluded.updated_at""",
            (customer_id, payload_as_of, json.dumps(account), iso(now_utc())))
    return stored


def record_sync_state(db, customer_id: int, *, ok: bool, error: str | None = None):
    ts = iso(now_utc())
    with db.tx() as conn:
        if ok:
            conn.execute(
                """INSERT INTO portal_sync_state(customer_id,last_attempt_at,last_success_at,last_error,status)
                   VALUES(?,?,?,NULL,'ok')
                   ON CONFLICT(customer_id) DO UPDATE SET last_attempt_at=excluded.last_attempt_at,
                     last_success_at=excluded.last_success_at, last_error=NULL, status='ok'""",
                (customer_id, ts, ts))
        else:
            conn.execute(
                """INSERT INTO portal_sync_state(customer_id,last_attempt_at,last_success_at,last_error,status)
                   VALUES(?,?,NULL,?,'error')
                   ON CONFLICT(customer_id) DO UPDATE SET last_attempt_at=excluded.last_attempt_at,
                     last_error=excluded.last_error, status='error'""",
                (customer_id, ts, (error or "sync failed")[:300]))


def prune(db, *, intraday_days: int = 370, notification_days: int = 180):
    cutoff_date = (datetime.now(IST) - timedelta(days=intraday_days)).strftime("%Y-%m-%d")
    cutoff_ts = iso(now_utc() - timedelta(days=notification_days))
    with db.tx() as conn:
        conn.execute("DELETE FROM portal_intraday WHERE date<?", (cutoff_date,))
        conn.execute("DELETE FROM portal_notifications WHERE created_at<?", (cutoff_ts,))


# --------------------------------------------------------------------------
# Fetching
# --------------------------------------------------------------------------
def _headers(target: dict) -> dict:
    return {"X-Stratexa-Sync-Token": target["token"], "Accept": "application/json"}


def fetch_payload(target: dict, timeout: float = 20.0) -> dict:
    with httpx.Client(timeout=timeout) as client:
        response = client.get(target["url"] + "/api/central-sync", headers=_headers(target))
        response.raise_for_status()
        payload = response.json()
    if not isinstance(payload, dict) or payload.get("schema_version") != 1:
        raise ValueError("Unexpected sync payload")
    return payload


def post_action(target: dict, path: str, body: dict, timeout: float = 20.0):
    with httpx.Client(timeout=timeout) as client:
        response = client.post(target["url"] + path, headers=_headers(target), json=body)
    try:
        data = response.json()
    except Exception:
        data = {"status": "error", "message": "Portal returned an unreadable response"}
    return response.status_code, data


def fetch_file(target: dict, file_id: str, timeout: float = 60.0):
    with httpx.Client(timeout=timeout) as client:
        response = client.get(target["url"] + "/api/central-sync/file",
                              headers=_headers(target), params={"file_id": file_id})
        response.raise_for_status()
        return response.content, response.headers.get("content-type", "application/octet-stream"), \
            response.headers.get("content-disposition", "")


def sync_customer(db, username: str, target: dict) -> dict:
    row = db.one("SELECT id FROM customers WHERE lower(username)=lower(?)", (username,))
    if not row:
        return {"username": username, "ok": False, "error": "customer not provisioned"}
    customer_id = row["id"]
    try:
        if not target.get("token"):
            raise ValueError("sync token not configured")
        payload = fetch_payload(target)
        stored = store_payload(db, customer_id, payload)
        record_sync_state(db, customer_id, ok=True)
        return {"username": username, "ok": True, "as_of": payload.get("as_of"), **stored}
    except Exception as exc:
        # Sanitized: class + short message, never tokens or portal internals.
        message = re.sub(r"[\r\n]+", " ", f"{type(exc).__name__}: {exc}")[:200]
        record_sync_state(db, customer_id, ok=False, error=message)
        return {"username": username, "ok": False, "error": message}


class PortalSyncPoller:
    """Background thread: 20s in market hours, 5min outside (configurable)."""

    def __init__(self, db, targets: dict, market_interval: int = 20, off_interval: int = 300):
        self.db = db
        self.targets = targets
        self.market_interval = max(10, market_interval)
        self.off_interval = max(60, off_interval)
        self._stop = threading.Event()
        self._thread = None
        self.last_results: list[dict] = []

    def start(self):
        if self._thread or not self.targets:
            return
        self._thread = threading.Thread(target=self._run, name="portal-sync", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()

    def run_once(self):
        self.last_results = [sync_customer(self.db, username, target)
                             for username, target in self.targets.items()]
        try:
            prune(self.db)
        except Exception:
            pass
        return self.last_results

    def _run(self):
        while not self._stop.is_set():
            try:
                self.run_once()
            except Exception:
                pass
            interval = self.market_interval if market_open() else self.off_interval
            self._stop.wait(interval)
