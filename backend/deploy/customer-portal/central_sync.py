#!/usr/bin/env python3
"""Stratexa central-dashboard sync endpoint for a customer portal server.

Installed beside dashboard_server.py on the customer's own server and
registered with two lines:

    from central_sync import register_central_sync
    register_central_sync(app)

Security model
--------------
* Every route requires header ``X-Stratexa-Sync-Token`` matching the token in
  /root/.stratexa-central-sync-token (chmod 600, generated on the server,
  mirrored only into the OVH API env file). Comparison is constant-time.
* Read routes never place orders, never log in to the broker (an existing
  shared session token is reused read-only for limits/positions/order book;
  if it is missing/expired the account block reports unavailable instead of
  performing a fresh TOTP login that could disturb the running bots).
* Write routes are limited to (a) allow-listed strategy settings on Krishna
  (the same config files the portal settings UI already writes) and
  (b) the existing emergency-exit state flag, optionally per strategy.
  Sandip settings live in env/config.py and need a bot restart, so settings
  write-back returns 409 there.
* Broker/internal names and client ids are stripped from every string, and
  Spot In/Out fields are dropped, before anything leaves this server.
"""
from __future__ import annotations

import csv
import datetime
import hashlib
import hmac
import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse

TOKEN_FILE = Path("/root/.stratexa-central-sync-token")
# Server-local config (never committed): {"configured_capital_inr": ...,
# "deploy_dates": {"<strategy_key>": "YYYY-MM-DD"}}
def _local_config():
    try:
        return json.loads(Path("/root/.stratexa-central-sync.json").read_text())
    except Exception:
        return {}
AUDIT_LOG = Path("/root/central_sync_audit.log")
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))

_BROKER_RE = re.compile(r"\b(shoonya|finvasia|fyers)\b", re.IGNORECASE)
_CLIENT_ID_RE = re.compile(r"\b(?:C-)?FN\d{5,}\b")
_SPOT_KEYS = {"spotin", "spotout", "entry_spot", "exit_spot", "spot_entry", "spot_exit",
              "entry_spot_price", "exit_spot_price"}


def _clean(value, key=""):
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if re.sub(r"[^a-z_]", "", str(k).lower()) in _SPOT_KEYS:
                continue
            out[_clean(str(k))] = _clean(v, str(k))
        return out
    if isinstance(value, (list, tuple)):
        return [_clean(v, key) for v in value]
    if isinstance(value, str):
        text = _CLIENT_ID_RE.sub("", value)
        text = re.sub(r"\[\s*linked broker\s*\]", "", _BROKER_RE.sub("linked broker", text), flags=re.I)
        text = re.sub(r"\s{2,}", " ", text).strip(" |")
        if key.lower() in {"broker", "broker_name", "source", "route"} and text.lower() == "linked broker":
            return "Linked broker"
        return text
    return value


def _num(value, default=None):
    try:
        if value is None or value == "":
            return default
        return float(str(value).replace(",", "").replace("₹", "").strip())
    except (TypeError, ValueError):
        return default


def _r2(value):
    return round(float(value), 2) if value is not None else None


def _now_ist():
    return datetime.datetime.now(IST)


def _iso(dt=None):
    return (dt or _now_ist()).isoformat(timespec="seconds")


def _read_json(path, default=None):
    try:
        return json.loads(Path(path).read_text())
    except Exception:
        return {} if default is None else default


def _read_csv(path):
    try:
        with open(path, newline="") as fh:
            return [dict(r) for r in csv.DictReader(fh)]
    except Exception:
        return []


def _atomic_write_json(path, data):
    path = Path(path)
    tmp = path.with_suffix(".tmp-central")
    tmp.write_text(json.dumps(data, indent=2))
    tmp.replace(path)


def _audit(action, detail=""):
    try:
        with open(AUDIT_LOG, "a") as fh:
            fh.write(f"{_iso()} {action} {detail}\n")
    except Exception:
        pass


def _check_token(request: Request):
    try:
        expected = TOKEN_FILE.read_text().strip()
    except Exception:
        expected = ""
    supplied = request.headers.get("x-stratexa-sync-token", "")
    if not expected:
        raise HTTPException(503, "Central sync is not configured on this server")
    if not supplied or not hmac.compare_digest(supplied, expected):
        raise HTTPException(401, "Unauthorized")


# --------------------------------------------------------------------------
# Broker read-only account snapshot (existing shared session only, no login)
# --------------------------------------------------------------------------
_broker_cache = {"at": 0.0, "data": None}
_broker_lock = threading.Lock()


def _broker_snapshot(bot_dir: Path, configured_capital=None):
    now = time.time()
    with _broker_lock:
        if _broker_cache["data"] is not None and now - _broker_cache["at"] < 20:
            return _broker_cache["data"]
    result = {
        "available": False, "source": "unavailable", "as_of": _iso(),
        "capital_inr": configured_capital,
        "capital_source": "configured" if configured_capital else None,
        "cash_inr": None, "margin_available_inr": None, "margin_used_inr": None,
        "peak_margin_inr": None, "premium_inr": None, "brokerage_today_inr": None,
        "realised_pnl_today_inr": None, "unrealised_pnl_inr": None,
        "open_positions_count": None, "position_value_inr": None,
        "error": None, "positions": [], "orders": [],
    }
    session_file = bot_dir / "shoonya_session.json"
    if not session_file.exists():
        result["error"] = "Broker session is not shared with the dashboard; live margin is unavailable."
        with _broker_lock:
            _broker_cache.update(at=now, data=result)
        return result

    def fetch():
        import sys
        if str(bot_dir) not in sys.path:
            sys.path.insert(0, str(bot_dir))
        import config as bot_config  # customer's own config (user id only)
        from NorenRestApiPy.NorenApi import NorenApi

        sess = _read_json(session_file)
        api = NorenApi(host=sess.get("host", "https://api.shoonya.com/NorenWClientAPI/"),
                       websocket="wss://api.shoonya.com/NorenWSTP/")
        api.set_session(userid=bot_config.USER_ID, password="",
                        usertoken=sess.get("usertoken", ""))
        return api.get_limits(), api.get_positions(), api.get_order_book()

    box = {}

    def run():
        try:
            box["value"] = fetch()
        except Exception as exc:  # never leak broker internals
            box["error"] = type(exc).__name__

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(timeout=10)
    if thread.is_alive() or "value" not in box:
        result["error"] = "Broker account read timed out or failed; showing last strategy data."
        with _broker_lock:
            _broker_cache.update(at=now, data=result)
        return result

    limits, positions, orders = box["value"]
    if not isinstance(limits, dict) or limits.get("stat") != "Ok":
        result["error"] = "Broker session expired; live margin is unavailable until the next login."
        with _broker_lock:
            _broker_cache.update(at=now, data=result)
        return result

    cash = _num(limits.get("cash"))
    margin_avail = _num(limits.get("mr_der_a"))
    pos_rows = []
    realised = unrealised = position_value = 0.0
    open_count = 0
    for row in positions or []:
        if not isinstance(row, dict):
            continue
        net_qty = int(_num(row.get("netqty"), 0) or 0)
        ltp = _num(row.get("lp"))
        rpnl = _num(row.get("rpnl"), 0.0) or 0.0
        urmtom = _num(row.get("urmtom"), 0.0) or 0.0
        realised += rpnl
        unrealised += urmtom
        if net_qty:
            open_count += 1
            if ltp is not None:
                position_value += abs(net_qty * ltp)
        pos_rows.append({
            "instrument": row.get("tsym"), "net_qty": net_qty,
            "avg_price": _r2(_num(row.get("netavgprc"))), "ltp": _r2(ltp),
            "realised_inr": _r2(rpnl), "unrealised_inr": _r2(urmtom),
            "product": row.get("prd"), "exchange": row.get("exch"),
            "status": "open" if net_qty else "closed",
        })
    order_rows = []
    for row in orders or []:
        if not isinstance(row, dict):
            continue
        order_rows.append({
            "order_id": row.get("norenordno"), "instrument": row.get("tsym"),
            "side": {"B": "Buy", "S": "Sell"}.get(row.get("trantype"), row.get("trantype")),
            "qty": int(_num(row.get("qty"), 0) or 0),
            "filled_qty": int(_num(row.get("fillshares"), 0) or 0),
            "price": _r2(_num(row.get("prc"))), "avg_price": _r2(_num(row.get("avgprc"))),
            "status": row.get("status"), "reason": (row.get("rejreason") or "").strip() or None,
            "time": row.get("norentm") or row.get("exch_tm"),
            "product": row.get("prd"), "order_type": row.get("prctyp"),
        })
    result.update({
        "available": True, "source": "broker_limits", "error": None,
        "capital_inr": _r2(cash), "capital_source": "broker_cash_balance",
        "cash_inr": _r2(cash), "margin_available_inr": _r2(margin_avail),
        # The limits API does not return margin used; peak margin is real.
        "margin_used_inr": None, "peak_margin_inr": _r2(_num(limits.get("peak_mar"))),
        "premium_inr": _r2(_num(limits.get("premium"))),
        "brokerage_today_inr": _r2(_num(limits.get("brokerage"))),
        "realised_pnl_today_inr": _r2(realised), "unrealised_pnl_inr": _r2(unrealised),
        "open_positions_count": open_count, "position_value_inr": _r2(position_value),
        "positions": pos_rows, "orders": order_rows,
    })
    with _broker_lock:
        _broker_cache.update(at=now, data=result)
    return result


# --------------------------------------------------------------------------
# Shared payload builders
# --------------------------------------------------------------------------
def _leg(instrument, option_type, strike, side, qty, entry, ltp, pnl, *,
         status="open", entry_time=None, exit_price=None, exit_time=None,
         exit_reason=None, order_id=None, sl_price=None, expiry=None, pnl_points=None):
    return {
        "instrument": instrument, "option_type": option_type,
        "strike": _r2(_num(strike)), "side": side, "qty": qty,
        "lots": abs(qty) // 65 if qty else 0,
        "entry_price": _r2(_num(entry)), "ltp": _r2(_num(ltp)),
        "current_price": _r2(_num(ltp)),
        "exit_price": _r2(_num(exit_price)), "entry_time": entry_time,
        "exit_time": exit_time, "exit_reason": exit_reason,
        "pnl_inr": _r2(_num(pnl)), "pnl_points": _r2(_num(pnl_points)),
        "status": status, "order_id": str(order_id) if order_id else None,
        "sl_price": _r2(_num(sl_price)), "expiry": expiry,
        "position_value_inr": _r2(abs(qty * _num(ltp, 0))) if qty and _num(ltp) is not None else None,
    }


def _option_type(symbol, fallback=None):
    if fallback in ("CE", "PE"):
        return fallback
    m = re.search(r"(CE|PE)$|[CP](\d{4,6})$", str(symbol or "").upper())
    if m and m.group(1):
        return m.group(1)
    m = re.search(r"\d{2}[A-Z]{3}\d{2}([CP])\d+$", str(symbol or "").upper())
    return {"C": "CE", "P": "PE"}.get(m.group(1)) if m else None


def _strike_of(symbol, fallback=None):
    if _num(fallback) is not None:
        return _num(fallback)
    m = re.search(r"[CP](\d{4,6})$", str(symbol or "").upper())
    return float(m.group(1)) if m else None


def _daily_from_trades(trades):
    by_date = {}
    for t in trades:
        day, pnl = t.get("date"), _num(t.get("pnl_inr"))
        if day and pnl is not None:
            by_date[day] = by_date.get(day, 0.0) + pnl
    return [{"date": d, "pnl": _r2(by_date[d])} for d in sorted(by_date)]


def _file_meta(path: Path, kind: str):
    return {
        "file_id": hashlib.sha256(str(path).encode()).hexdigest()[:16],
        "name": path.name, "kind": kind, "size_bytes": path.stat().st_size,
        "generated_at": datetime.datetime.fromtimestamp(path.stat().st_mtime, IST).isoformat(timespec="seconds"),
        "_path": str(path),
    }


def _backtest_entries(results_dir: Path, strategy_key: str, limit=12):
    entries = []
    if not results_dir.exists():
        return entries
    metas = sorted(results_dir.glob("meta_*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    for meta_path in metas[:limit]:
        meta = _read_json(meta_path)
        run_id = meta.get("run_id") or meta_path.stem.replace("meta_", "")
        files = []
        for name, kind in ((meta.get("pdf_file"), "pdf"), (meta.get("csv_file"), "csv")):
            if name and (results_dir / Path(name).name).exists():
                files.append(_file_meta(results_dir / Path(name).name, kind))
        for candidate, kind in ((f"report_{run_id}.pdf", "pdf"), (f"trades_{run_id}.csv", "csv")):
            if (results_dir / candidate).exists() and all(f["name"] != candidate for f in files):
                files.append(_file_meta(results_dir / candidate, kind))
        summary = {k: meta.get(k) for k in (
            "from_date", "to_date", "total_trades", "traded_days", "total_trading_days",
            "winning_trades", "win_trades", "losing_trades", "loss_trades", "win_rate_pct",
            "win_rate", "net_pnl_inr", "net_pnl_pts", "net_points", "profit_factor",
            "max_drawdown_inr", "max_drawdown_pct", "avg_trade_inr", "sharpe_ratio",
            "sortino_ratio", "gross_profit_inr", "gross_loss_inr", "lots", "timeframe_minutes",
        ) if meta.get(k) is not None}
        entries.append({
            "id": run_id, "strategy_key": strategy_key, "kind": "backtest",
            "title": f"Backtest {meta.get('from_date', '')} to {meta.get('to_date', '')}".strip(),
            "generated_at": datetime.datetime.fromtimestamp(meta_path.stat().st_mtime, IST).isoformat(timespec="seconds"),
            "summary": summary, "files": files,
        })
    return entries


def _notification(event_id, time_ist, level, title, message, strategy_key=None):
    return {"event_id": event_id, "time_ist": time_ist, "level": level,
            "title": title, "message": message, "strategy_key": strategy_key}


# --------------------------------------------------------------------------
# Krishna
# --------------------------------------------------------------------------
KRISHNA_DIRS = {
    "decay": Path("/root/krishna_shoonya_bot"),
    "s2": Path("/root/krishna_strategy2_bot"),
    "s3": Path("/root/krishna_strategy3_bot"),
}
KRISHNA_SETTINGS = {
    "krishna-decay": (KRISHNA_DIRS["decay"] / "strategy_config.json",
                      {"lots": (1, 5), "decay_trigger_pct": (1, 50), "stop_loss_pct": (5, 90),
                       "trailing_activation_pct": (1, 90), "trailing_distance_pct": (1, 90)}),
    "krishna-s2": (KRISHNA_DIRS["s2"] / "strategy_config.json",
                   {"lots": (1, 5), "max_orders_per_day": (1, 10), "max_losses_halt": (1, 10),
                    "reentry_cooldown_minutes": (0, 120)}),
    "krishna-s3": (KRISHNA_DIRS["s3"] / "strategy3_config.json",
                   {"lots": (1, 5), "max_losses_per_day": (1, 10)}),
}


def _krishna_trades(kind):
    if kind == "decay":
        rows = _read_csv(KRISHNA_DIRS["decay"] / "trades_decay_momentum.csv")
        return [{
            "date": r.get("Date"), "instrument": r.get("Instrument"),
            "option_type": r.get("Type"), "strike": _r2(_num(r.get("Strike"))),
            "entry_time": r.get("Entry Time"), "exit_time": r.get("Exit Time"),
            "entry_price": _r2(_num(r.get("Entry Price"))),
            "exit_price": _r2(_num(r.get("Exit Price"))),
            "pnl_points": _r2(_num(r.get("PnL Points"))), "pnl_inr": _r2(_num(r.get("PnL INR"))),
            "exit_reason": r.get("Exit Reason"), "status": r.get("Status"), "mode": r.get("Mode"),
        } for r in rows]
    if kind == "s2":
        rows = _read_csv(KRISHNA_DIRS["s2"] / "trades_strategy2.csv")
        return [{
            "date": r.get("Date"), "instrument": None, "option_type": r.get("Direction"),
            "strike": _r2(_num(r.get("Strike"))), "entry_time": r.get("Entry_Time"),
            "exit_time": r.get("Exit_Time"), "entry_price": _r2(_num(r.get("Option_Entry"))),
            "exit_price": _r2(_num(r.get("Option_Exit"))),
            "pnl_points": _r2(_num(r.get("Net_Points"))), "pnl_inr": _r2(_num(r.get("Net_INR"))),
            "exit_reason": r.get("Exit_Reason"),
            "status": "WIN" if str(r.get("Win_Flag")) == "1" else "LOSS", "mode": "PAPER",
        } for r in rows]
    rows = _read_csv(KRISHNA_DIRS["s3"] / "trades_strategy3.csv")
    return [{
        "date": r.get("date"), "instrument": r.get("symbol"), "option_type": r.get("leg_type"),
        "strike": _r2(_num(r.get("strike"))), "entry_time": r.get("entry_time"),
        "exit_time": r.get("exit_time"), "entry_price": _r2(_num(r.get("entry_price"))),
        "exit_price": _r2(_num(r.get("exit_price"))),
        "pnl_points": _r2(_num(r.get("pnl_points"))), "pnl_inr": _r2(_num(r.get("pnl_inr"))),
        "exit_reason": r.get("exit_reason"), "mode": r.get("mode"),
        "order_id": r.get("order_no"),
        "status": "WIN" if (_num(r.get("pnl_inr"), 0) or 0) > 0 else "LOSS",
    } for r in rows]


def _today_block(trades, session_date, unrealised, open_count, closed_legs):
    today = [t for t in trades if t.get("date") == session_date]
    realised = sum(_num(t.get("pnl_inr"), 0) or 0 for t in today)
    # Closed legs recorded in state but not yet in the CSV ledger count too.
    csv_keys = {(t.get("instrument"), t.get("exit_time")) for t in today}
    extra = [leg for leg in closed_legs
             if (leg.get("instrument"), leg.get("exit_time")) not in csv_keys
             and leg.get("status") == "closed"]
    realised += sum(_num(leg.get("pnl_inr"), 0) or 0 for leg in extra)
    wins = sum(1 for t in today if (_num(t.get("pnl_inr"), 0) or 0) > 0) \
        + sum(1 for leg in extra if (_num(leg.get("pnl_inr"), 0) or 0) > 0)
    losses = sum(1 for t in today if (_num(t.get("pnl_inr"), 0) or 0) < 0) \
        + sum(1 for leg in extra if (_num(leg.get("pnl_inr"), 0) or 0) < 0)
    unrealised = unrealised or 0.0
    return {
        "date": session_date, "pnl_inr": _r2(realised + unrealised),
        "realised_inr": _r2(realised), "unrealised_inr": _r2(unrealised),
        "wins": wins, "losses": losses,
        "closed_count": len(today) + len(extra), "open_count": open_count,
    }


def _krishna_payload():
    today = _now_ist().strftime("%Y-%m-%d")
    account = _broker_snapshot(KRISHNA_DIRS["decay"])
    strategies = []

    # --- Decay Momentum (live) ---
    state = _read_json(KRISHNA_DIRS["decay"] / "decay_bot_state.json")
    cfg = _read_json(KRISHNA_DIRS["decay"] / "strategy_config.json")
    trades = _krishna_trades("decay")
    pos = state.get("position") or None
    open_legs, orders = [], []
    if pos:
        open_legs.append(_leg(
            pos.get("symbol"), pos.get("type"), pos.get("strike"), "Long",
            int(pos.get("qty") or 65), pos.get("entry_price"), pos.get("current_price"),
            pos.get("pnl_inr"), entry_time=pos.get("entry_time"),
            order_id=pos.get("order_id"), sl_price=pos.get("current_sl"),
            expiry=state.get("active_expiry"), pnl_points=pos.get("pnl_points")))
        orders.append({"order_id": str(pos.get("order_id")), "instrument": pos.get("symbol"),
                       "side": "Buy", "qty": int(pos.get("qty") or 65),
                       "status": pos.get("order_status"), "avg_price": _r2(_num(pos.get("entry_price"))),
                       "time": pos.get("entry_time"), "kind": "entry"})
        if pos.get("sl_order_id"):
            orders.append({"order_id": str(pos["sl_order_id"]), "instrument": pos.get("symbol"),
                           "side": "Sell", "qty": int(pos.get("qty") or 65), "status": "OPEN",
                           "price": _r2(_num(pos.get("current_sl"))), "kind": "stop_loss"})
    closed_legs = [_leg(t["instrument"], t["option_type"], t["strike"], "Long", 65,
                        t["entry_price"], t["exit_price"], t["pnl_inr"], status="closed",
                        entry_time=t["entry_time"], exit_price=t["exit_price"],
                        exit_time=t["exit_time"], exit_reason=t["exit_reason"],
                        pnl_points=t["pnl_points"])
                   for t in trades if t.get("date") == (state.get("session_date") or today)]
    unrealised = _num((pos or {}).get("pnl_inr"), 0.0) or 0.0
    strategies.append({
        "strategy_key": "krishna-decay", "name": "Decay Momentum",
        "mode": "PAPER" if cfg.get("paper_trade_mode") else "LIVE",
        "status": state.get("status") or "UNKNOWN",
        "session_date": state.get("session_date") or today,
        "as_of": f"{state.get('session_date') or today}T{state.get('last_updated') or '00:00:00'}+05:30",
        "spot": _r2(_num((state.get("tech_status") or {}).get("spot_ltp"))),
        "today": _today_block(trades, state.get("session_date") or today, unrealised,
                              len(open_legs), []),
        "open_legs": open_legs, "closed_legs": closed_legs, "orders": orders,
        "position_value_inr": _r2(sum(l["position_value_inr"] or 0 for l in open_legs)) if open_legs else 0.0,
        "lots": cfg.get("lots"), "lot_size": cfg.get("lot_size"),
        "deploy_date": _local_config().get("deploy_dates", {}).get("krishna-decay"),
        "settings": {"current": {k: cfg.get(k) for k in KRISHNA_SETTINGS["krishna-decay"][1]},
                     "editable": True, "write_back": "central_sync"},
        "config_public": {k: cfg.get(k) for k in (
            "monitor_start_time", "hard_exit_time", "decay_trigger_pct", "stop_loss_pct",
            "trailing_activation_pct", "trailing_distance_pct", "lots", "lot_size",
            "use_technical_filter", "dte_adaptive_enabled")},
        "trades": trades, "daily_pnl": _daily_from_trades(trades),
        "backtests": _backtest_entries(KRISHNA_DIRS["decay"] / "backtest_results", "krishna-decay"),
        "backtest_quota": {k: _read_json(KRISHNA_DIRS["decay"] / "backtest_quota.json").get(k)
                           for k in ("total_limit", "runs_used", "runs_remaining")},
        "notifications": _strategy_notifications("krishna-decay", "Decay Momentum", state, trades, today),
    })

    # --- Strategy 2 (paper) ---
    state2 = _read_json(KRISHNA_DIRS["s2"] / "strategy2_state.json")
    cfg2 = _read_json(KRISHNA_DIRS["s2"] / "strategy_config.json")
    trades2 = _krishna_trades("s2")
    pos2 = state2.get("position") or None
    open2, unreal2 = [], 0.0
    if pos2 and pos2.get("is_active", True):
        entry, ltp = _num(pos2.get("entry_price")), _num(pos2.get("current_ltp"))
        qty = int(pos2.get("qty") or 65)
        unreal2 = (ltp - entry) * qty if entry is not None and ltp is not None else 0.0
        open2.append(_leg(pos2.get("symbol"), _option_type(pos2.get("symbol"), pos2.get("direction")),
                          _strike_of(pos2.get("symbol"), pos2.get("strike")), "Long", qty,
                          entry, ltp, unreal2, entry_time=pos2.get("entry_time"),
                          order_id=pos2.get("order_no") or pos2.get("order_id"),
                          sl_price=pos2.get("current_sl")))
    closed2 = [_leg(t["instrument"], t["option_type"], t["strike"], "Long", 65,
                    t["entry_price"], t["exit_price"], t["pnl_inr"], status="closed",
                    entry_time=t["entry_time"], exit_price=t["exit_price"],
                    exit_time=t["exit_time"], exit_reason=t["exit_reason"],
                    pnl_points=t["pnl_points"])
               for t in trades2 if t.get("date") == (state2.get("session_date") or today)]
    strategies.append({
        "strategy_key": "krishna-s2", "name": "Strategy 2 · 5-Min Momentum",
        "mode": "PAPER" if cfg2.get("paper_trade_mode", True) else "LIVE",
        "status": "IN_POSITION" if open2 else ("CLOSED_TODAY" if closed2 else "WAITING"),
        "session_date": state2.get("session_date") or today,
        "as_of": _state_as_of(state2, today),
        "spot": None,
        "today": _today_block(trades2, state2.get("session_date") or today, unreal2, len(open2), []),
        "open_legs": open2, "closed_legs": closed2, "orders": [],
        "position_value_inr": _r2(sum(l["position_value_inr"] or 0 for l in open2)) if open2 else 0.0,
        "lots": cfg2.get("lots"), "lot_size": cfg2.get("lot_size"),
        "deploy_date": _local_config().get("deploy_dates", {}).get("krishna-s2"),
        "settings": {"current": {k: cfg2.get(k) for k in KRISHNA_SETTINGS["krishna-s2"][1]},
                     "editable": True, "write_back": "central_sync"},
        "config_public": {k: cfg2.get(k) for k in (
            "entry_start_time", "hard_exit_time", "max_orders_per_day", "max_losses_halt",
            "reentry_cooldown_minutes", "lots", "lot_size", "timeframe_minutes")},
        "trades": trades2, "daily_pnl": _daily_from_trades(trades2),
        "backtests": _backtest_entries(KRISHNA_DIRS["s2"] / "backtest_results", "krishna-s2"),
        "backtest_quota": {k: _read_json(KRISHNA_DIRS["s2"] / "strategy2_backtest_quota.json").get(k)
                           for k in ("total_limit", "runs_used", "runs_remaining")},
        "notifications": _strategy_notifications("krishna-s2", "Strategy 2", state2, trades2, today),
    })

    # --- Strategy 3 ORB (live) ---
    state3 = _read_json(KRISHNA_DIRS["s3"] / "strategy3_state.json")
    cfg3 = _read_json(KRISHNA_DIRS["s3"] / "strategy3_config.json")
    trades3 = _krishna_trades("s3")
    pos3 = state3.get("active_position") or None
    open3, unreal3 = [], _num(state3.get("unrealized_pnl_inr"), 0.0) or 0.0
    if pos3 and pos3.get("is_active", True):
        open3.append(_leg(pos3.get("symbol"), pos3.get("leg_type"), pos3.get("strike"), "Long",
                          int(pos3.get("qty") or 65), pos3.get("entry_price"),
                          pos3.get("current_ltp"), unreal3, entry_time=pos3.get("entry_time"),
                          order_id=pos3.get("order_no")))
    closed3 = [_leg(c.get("symbol"), c.get("leg_type"), c.get("strike"), "Long",
                    int(c.get("qty") or 65), c.get("entry_price"), c.get("exit_price"),
                    c.get("pnl_inr"), status="closed", entry_time=c.get("entry_time"),
                    exit_price=c.get("exit_price"), exit_time=c.get("exit_time"),
                    exit_reason=c.get("exit_reason"), order_id=c.get("order_no"),
                    pnl_points=c.get("pnl_points"))
               for c in state3.get("closed_positions") or []]
    strategies.append({
        "strategy_key": "krishna-s3", "name": "Strategy 3 · 5-Min ORB",
        "mode": "LIVE" if cfg3.get("pass_broker_orders") else "PAPER",
        "status": "IN_POSITION" if open3 else ("CLOSED_TODAY" if closed3 else "WAITING"),
        "session_date": state3.get("session_date") or today,
        "as_of": _state_as_of(state3, today),
        "spot": None,
        "today": _today_block(trades3, state3.get("session_date") or today, unreal3, len(open3), closed3),
        "open_legs": open3, "closed_legs": closed3,
        "orders": [{"order_id": str(c["order_id"]), "instrument": c["instrument"], "side": "Buy",
                    "qty": c["qty"], "status": "COMPLETE", "avg_price": c["entry_price"],
                    "time": c["entry_time"], "kind": "entry"} for c in closed3 if c.get("order_id")],
        "position_value_inr": _r2(sum(l["position_value_inr"] or 0 for l in open3)) if open3 else 0.0,
        "lots": cfg3.get("lots"), "lot_size": cfg3.get("lot_size"),
        "deploy_date": _local_config().get("deploy_dates", {}).get("krishna-s3"),
        "settings": {"current": {k: cfg3.get(k) for k in KRISHNA_SETTINGS["krishna-s3"][1]},
                     "editable": True, "write_back": "central_sync"},
        "config_public": {k: cfg3.get(k) for k in (
            "entry_start_time", "hard_exit_time", "max_losses_per_day", "lots", "lot_size",
            "timeframe_minutes")},
        "trades": trades3, "daily_pnl": _daily_from_trades(trades3),
        "backtests": [], "reports": [],
        "notifications": _strategy_notifications("krishna-s3", "Strategy 3", state3, trades3, today),
    })
    return "Krishna", account, strategies


def _state_as_of(state, today):
    raw = str(state.get("updated_at") or "")
    if re.match(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}", raw):
        return raw.replace(" ", "T") + "+05:30"
    return f"{state.get('session_date') or today}T00:00:00+05:30"


def _strategy_notifications(key, label, state, trades, today):
    out = []
    for t in trades:
        if t.get("date") == today:
            pnl = _num(t.get("pnl_inr"), 0) or 0
            out.append(_notification(
                f"{key}:exit:{today}:{t.get('exit_time')}:{t.get('instrument')}",
                f"{today}T{t.get('exit_time') or '00:00:00'}+05:30",
                "success" if pnl > 0 else "warning" if pnl < 0 else "info",
                f"{label} trade closed",
                f"{t.get('instrument') or t.get('option_type') or ''} closed at "
                f"{t.get('exit_price')} · P&L ₹{pnl:,.2f} · {t.get('exit_reason') or ''}".strip(),
                key))
    if state.get("emergency_exit_requested"):
        out.append(_notification(
            f"{key}:emergency:{state.get('emergency_exit_requested_at')}",
            _iso(), "critical", f"{label} square-off requested",
            "Emergency square-off was requested for this strategy.", key))
    return out


# --------------------------------------------------------------------------
# Sandip
# --------------------------------------------------------------------------
SANDIP_DIR = Path("/root/nifty_shoonya_bot")


def _sandip_margin_rejection():
    """Margin available at today's rejected entry, from the bot journal."""
    try:
        out = subprocess.run(
            ["journalctl", "-u", "straddle_1000_bot", "--since", "today", "--no-pager"],
            capture_output=True, text=True, timeout=8).stdout
    except Exception:
        return None, None
    matches = re.findall(r"Margin Shortfall:INR ([\d.]+) Available:INR ([\d.]+)", out)
    if not matches:
        return None, None
    required, available = matches[-1]
    return _num(available), _num(required)


def _sandip_trades(which):
    rows = _read_csv(SANDIP_DIR / f"trades_{which}_straddle.csv")
    return [{
        "date": r.get("Date"), "instrument": None, "option_type": "CE+PE",
        "strike": _r2(_num(r.get("Strike"))),
        "entry_time": str(r.get("Entry Time") or "")[-5:] or None,
        "exit_time": str(r.get("Exit Time") or "")[-5:] or None,
        "entry_price": _r2(_num(r.get("Opt Entry"))), "exit_price": _r2(_num(r.get("Opt Exit"))),
        "pnl_points": _r2(_num(r.get("PnL (pts)"))), "pnl_inr": _r2(_num(r.get("PnL (INR)"))),
        "exit_reason": r.get("Exit Reason"),
        "status": "WIN" if str(r.get("Win")) == "1" else "LOSS",
        "mode": "PAPER" if which == "0920" else "LIVE",
    } for r in rows]


def _sandip_payload():
    today = _now_ist().strftime("%Y-%m-%d")
    account = _broker_snapshot(SANDIP_DIR, configured_capital=_num(_local_config().get("configured_capital_inr")))
    avail, required = _sandip_margin_rejection()
    if avail is not None and account.get("margin_available_inr") is None:
        account["margin_available_inr"] = _r2(avail)
        account["margin_available_source"] = "entry_rejection_today"
        account["margin_required_last_entry_inr"] = _r2(required)
    summary = _read_json(SANDIP_DIR / "backtest_reports" / "sandip_2026_summary.json")
    strategies = []
    for which, key, name, mode in (
            ("0920", "sandip-0920", "9:20 Short Straddle", "PAPER"),
            ("1000", "sandip-1000", "10:00 Short Straddle", "LIVE")):
        state = _read_json(SANDIP_DIR / f"straddle_{which}_state.json")
        trades = _sandip_trades(which)
        qty_total = int(state.get("lot_size") or 65)
        open_legs, closed_legs, orders = [], [], []
        realised = unrealised = 0.0
        for leg_key, opt in (("ce_leg", "CE"), ("pe_leg", "PE")):
            leg = state.get(leg_key)
            if not leg:
                continue
            rejected = str(leg.get("order_status", "")).upper() == "REJECTED" \
                or "REJECTED" in str(leg.get("exit_reason", "")).upper()
            active = bool(leg.get("is_active")) and not rejected
            pnl = _num(leg.get("pnl_inr"), 0.0) or 0.0
            entry = _leg(
                leg.get("symbol"), opt, _strike_of(leg.get("symbol")), "Short", -qty_total,
                leg.get("entry_price"), leg.get("current_ltp"), pnl,
                status="open" if active else "rejected" if rejected else "closed",
                entry_time=state.get("entry_time"),
                exit_price=None if active else leg.get("exit_price"),
                exit_reason=leg.get("exit_reason"), order_id=leg.get("order_no"),
                sl_price=leg.get("current_sl"), pnl_points=leg.get("pnl_points"))
            if active:
                open_legs.append(entry)
                unrealised += pnl
            else:
                closed_legs.append(entry)
                if not rejected:
                    realised += pnl
            orders.append({
                "order_id": str(leg.get("order_no")), "instrument": leg.get("symbol"),
                "side": "Sell", "qty": qty_total,
                "status": leg.get("order_status") or ("OPEN" if active else "COMPLETE"),
                "avg_price": _r2(_num(leg.get("entry_price"))),
                "time": state.get("entry_time"), "kind": "entry",
                "reason": "Margin shortfall at entry" if rejected else None,
            })
        session_date = state.get("session_date") or today
        status = state.get("status") or "UNKNOWN"
        if open_legs:
            status = "IN_POSITION"
        elif any(l["status"] == "rejected" for l in closed_legs):
            status = "ENTRY_REJECTED"
        elif closed_legs:
            status = "CLOSED_TODAY"
        today_block = {
            "date": session_date, "pnl_inr": _r2(realised + unrealised),
            "realised_inr": _r2(realised), "unrealised_inr": _r2(unrealised),
            "wins": sum(1 for l in closed_legs if l["status"] == "closed" and (l["pnl_inr"] or 0) > 0),
            "losses": sum(1 for l in closed_legs if l["status"] == "closed" and (l["pnl_inr"] or 0) < 0),
            "closed_count": sum(1 for l in closed_legs if l["status"] == "closed"),
            "open_count": len(open_legs),
        }
        # If the ledger already has today's row, it is the realised truth.
        ledger_today = [t for t in trades if t.get("date") == session_date]
        if ledger_today and not open_legs:
            realised = sum(_num(t["pnl_inr"], 0) or 0 for t in ledger_today)
            today_block.update(pnl_inr=_r2(realised), realised_inr=_r2(realised),
                               unrealised_inr=0.0)
        notifications = _strategy_notifications(key, name, state, trades, today)
        if status == "ENTRY_REJECTED":
            msg = "Entry orders were rejected by the broker."
            if avail is not None:
                msg = (f"Entry rejected: margin shortfall. Available margin was "
                       f"₹{avail:,.2f} against a requirement of ₹{required:,.2f}.")
            notifications.append(_notification(
                f"{key}:entry-rejected:{session_date}",
                f"{session_date}T{state.get('entry_time') or '10:00:00'}+05:30",
                "critical", f"{name} entry rejected", msg, key))
        elif closed_legs and session_date == today:
            notifications.append(_notification(
                f"{key}:closed:{session_date}",
                f"{session_date}T{state.get('last_updated') or '15:15:00'}+05:30",
                "info", f"{name} legs closed",
                f"Both legs are closed for today · P&L ₹{today_block['pnl_inr']:,.2f}.", key))
        bt_key = "920_straddle" if which == "0920" else "1000_straddle"
        bt_summary = summary.get(bt_key) or {}
        report_files = []
        reports_dir = SANDIP_DIR / "backtest_reports"
        if reports_dir.exists():
            for path in sorted(reports_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
                if path.is_file() and path.suffix.lower() in (".pdf", ".csv", ".zip"):
                    report_files.append(_file_meta(path, path.suffix.lower().lstrip(".")))
        strategies.append({
            "strategy_key": key, "name": name, "mode": state.get("mode") or mode,
            "status": status, "session_date": session_date,
            "as_of": f"{session_date}T{state.get('last_updated') or '00:00:00'}+05:30",
            "spot": _r2(_num(state.get("spot_price"))),
            "today": today_block, "open_legs": open_legs, "closed_legs": closed_legs,
            "orders": orders,
            "position_value_inr": _r2(sum(l["position_value_inr"] or 0 for l in open_legs)) if open_legs else 0.0,
            "lots": state.get("lots"), "lot_size": 65,
            "deploy_date": _local_config().get("deploy_dates", {}).get(key),
            "settings": {
                "current": {"lots": state.get("lots"), "entry_time": state.get("entry_time"),
                            "exit_time": state.get("exit_time"), "leg_sl_pct": 25},
                "editable": False, "write_back": "unavailable",
                "reason": "Settings for this strategy are managed by Stratexa on the server; "
                          "contact support to change lots or timings.",
            },
            "config_public": {"entry_time": state.get("entry_time"),
                              "exit_time": state.get("exit_time"), "lots": state.get("lots"),
                              "leg_sl_pct": 25},
            "trades": trades, "daily_pnl": _daily_from_trades(trades),
            "backtests": [{
                "id": f"sandip-{which}-2026", "strategy_key": key, "kind": "backtest",
                "title": f"{name} 2026 backtest report card",
                "generated_at": "2026-11-29T21:18:00+05:30",
                "summary": {k: bt_summary.get(k) for k in (
                    "from_date", "to_date", "total_trades", "winning_trades", "losing_trades",
                    "win_rate_pct", "net_pnl_inr", "profit_factor", "max_drawdown_inr",
                    "max_drawdown_pct", "avg_trade_inr", "sharpe_ratio", "sortino_ratio")
                    if bt_summary.get(k) is not None},
                "files": report_files,
            }] if bt_summary else [],
            "notifications": notifications,
        })
    return "Sandip", account, strategies


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------
def _is_krishna():
    return KRISHNA_DIRS["decay"].exists()


def _file_roots():
    if _is_krishna():
        return [KRISHNA_DIRS["decay"] / "backtest_results",
                KRISHNA_DIRS["s2"] / "backtest_results"]
    return [SANDIP_DIR / "backtest_reports"]


def _square_off(strategy_key):
    """Set the existing emergency-exit flag; per strategy when requested."""
    if _is_krishna():
        targets = [
            ("krishna-decay", KRISHNA_DIRS["decay"] / "decay_bot_state.json",
             lambda s: bool(s.get("position"))),
            ("krishna-s2", KRISHNA_DIRS["s2"] / "strategy2_state.json",
             lambda s: bool((s.get("position") or {}).get("is_active", True)) if s.get("position") else False),
            ("krishna-s3", KRISHNA_DIRS["s3"] / "strategy3_state.json",
             lambda s: bool(s.get("active_position"))),
        ]
    else:
        targets = [
            ("sandip-0920", SANDIP_DIR / "straddle_0920_state.json",
             lambda s: any((s.get(k) or {}).get("is_active") for k in ("ce_leg", "pe_leg"))),
            ("sandip-1000", SANDIP_DIR / "straddle_1000_state.json",
             lambda s: any((s.get(k) or {}).get("is_active") for k in ("ce_leg", "pe_leg"))),
        ]
    if strategy_key:
        targets = [t for t in targets if t[0] == strategy_key]
        if not targets:
            raise HTTPException(404, "Unknown strategy for this account")
    requested, skipped = [], []
    for key, path, has_position in targets:
        state = _read_json(path)
        if not state or not has_position(state):
            skipped.append(key)
            continue
        state["emergency_exit_requested"] = True
        state["emergency_exit_requested_at"] = _now_ist().strftime("%Y-%m-%d %H:%M:%S")
        state["emergency_exit_requested_by"] = "central_dashboard"
        _atomic_write_json(path, state)
        requested.append(key)
    _audit("square_off", f"strategy={strategy_key or 'all'} requested={requested} skipped={skipped}")
    return {"status": "submitted" if requested else "no_open_position",
            "requested": requested, "skipped_no_position": skipped,
            "message": ("Square-off requested; the bot will close open positions immediately."
                        if requested else "No open position to square off.")}


def register_central_sync(app):
    @app.get("/api/central-sync")
    def central_sync(request: Request):
        _check_token(request)
        customer, account, strategies = _krishna_payload() if _is_krishna() else _sandip_payload()
        notifications = []
        for strat in strategies:
            notifications.extend(strat.get("notifications") or [])
        if account.get("orders"):
            for order in account["orders"]:
                if str(order.get("status", "")).upper() == "REJECTED":
                    notifications.append(_notification(
                        f"account:order-rejected:{order.get('order_id')}",
                        _iso(), "warning", "Broker order rejected",
                        f"{order.get('instrument')} {order.get('side')} order was rejected. "
                        f"{order.get('reason') or ''}".strip()))
        payload = {
            "schema_version": 1, "customer": customer, "as_of": _iso(),
            "account": account, "strategies": strategies,
            "notifications": notifications,
        }
        return JSONResponse(_clean(payload))

    @app.get("/api/central-sync/file")
    def central_sync_file(request: Request, file_id: str):
        _check_token(request)
        for root in _file_roots():
            if not root.exists():
                continue
            for path in root.iterdir():
                if path.is_file() and hashlib.sha256(str(path).encode()).hexdigest()[:16] == file_id:
                    if path.suffix.lower() not in (".pdf", ".csv", ".zip", ".json"):
                        raise HTTPException(404, "File not available")
                    media = {".pdf": "application/pdf", ".csv": "text/csv",
                             ".zip": "application/zip", ".json": "application/json"}[path.suffix.lower()]
                    return FileResponse(path=str(path), filename=path.name, media_type=media)
        raise HTTPException(404, "File not found")

    @app.post("/api/central-sync/settings")
    async def central_sync_settings(request: Request):
        _check_token(request)
        body = await request.json()
        strategy_key = body.get("strategy_key")
        settings = body.get("settings") or {}
        if not _is_krishna():
            return JSONResponse(
                {"status": "unavailable",
                 "message": "Settings write-back is not available for this account yet; "
                            "Stratexa manages these settings on the server."},
                status_code=409)
        if strategy_key not in KRISHNA_SETTINGS:
            raise HTTPException(404, "Unknown strategy for this account")
        config_path, allowed = KRISHNA_SETTINGS[strategy_key]
        unknown = set(settings) - set(allowed)
        if unknown:
            raise HTTPException(422, f"Unknown settings: {', '.join(sorted(unknown))}")
        cfg = _read_json(config_path)
        for key, value in settings.items():
            lo, hi = allowed[key]
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise HTTPException(422, f"{key} must be a number")
            if value < lo or value > hi:
                raise HTTPException(422, f"{key} must be between {lo} and {hi}")
            cfg[key] = value
        cfg["last_updated"] = _now_ist().strftime("%Y-%m-%d %H:%M:%S")
        _atomic_write_json(config_path, cfg)
        _audit("settings_update", f"strategy={strategy_key} keys={sorted(settings)}")
        return {"status": "synced", "strategy_key": strategy_key,
                "settings": {k: cfg.get(k) for k in allowed},
                "message": "Settings saved to the strategy config. The bot reads config "
                           "on its next cycle; an open position keeps its entry parameters."}

    @app.post("/api/central-sync/square-off")
    async def central_sync_square_off(request: Request):
        _check_token(request)
        body = await request.json()
        return _square_off(body.get("strategy_key"))
