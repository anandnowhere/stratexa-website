from __future__ import annotations
import hashlib, hmac, json, math, re, secrets, time
import httpx
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, EmailStr, Field
from .config import Settings
from .db import Database
from .security import hash_password, verify_password, new_token, token_hash, hmac_sha256_hex
from .services import EmailService, LiveFeed, PrivateDataUnavailable, RazorpayClient, ReportStore, filter_live_for_strategies, parse_current_trades, verify_google_id_token
from . import catalog as catalog_mod
from . import intraday as intraday_mod
from . import portal_sync as portal_sync_mod

def now() -> datetime: return datetime.now(timezone.utc)
def iso(dt: datetime) -> str: return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
def err(status: int, message: str): raise HTTPException(status, detail={"error": message})

class RegisterIn(BaseModel):
    name: str = Field(default="", max_length=120); email: EmailStr; password: str = Field(min_length=8, max_length=200)
    username: str = Field(default="", max_length=80); phone: str = Field(default="", max_length=40)
class SignupOtpRequestIn(BaseModel):
    name: str = Field(default="", max_length=120); email: EmailStr
    username: str = Field(default="", max_length=80); phone: str = Field(default="", max_length=40)
class SignupOtpVerifyIn(SignupOtpRequestIn):
    password: str = Field(min_length=8, max_length=200)
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
class LoginIn(BaseModel):
    email: EmailStr | None = None; username: str | None = Field(default=None, max_length=80)
    identifier: str | None = Field(default=None, max_length=160); password: str = Field(max_length=200)
class AssignedStrategyIn(BaseModel):
    strategy_key: str = Field(min_length=1, max_length=80); name: str = Field(min_length=1, max_length=160)
    mode: str = Field(default="PAPER", max_length=20); portal_url: str = Field(default="", max_length=300)
    description: str = Field(default="", max_length=500); sort_order: int = 0
    section: str = Field(default="subscribed", max_length=20)  # subscribed | prebuilt | own
    broker: str = Field(default="", max_length=80); capital_inr: float | None = None
    status: str = Field(default="deployed", max_length=40)
    settings_enabled: bool = False
    settings_schema: list[dict] = []; settings: dict = {}
    snapshot: dict = {}  # last-known portal snapshot (pnl/metrics/positions/history), admin/feed supplied
class SettingsUpdateIn(BaseModel):
    settings: dict = {}; confirm: bool = False
class NoteIn(BaseModel):
    title: str = Field(default="", max_length=160); body: str = Field(default="", max_length=5000)
class AdminCustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=120); username: str = Field(min_length=3, max_length=80)
    email: EmailStr | None = None; password: str = Field(min_length=8, max_length=200)
    strategies: list[AssignedStrategyIn] = []
class AdminPasswordIn(BaseModel):
    username: str = Field(min_length=3, max_length=80); password: str = Field(min_length=8, max_length=200)
class SquareOffIn(BaseModel):
    strategy_key: str | None = Field(default=None, max_length=80); confirm: bool = False
class GoogleIn(BaseModel): credential: str = Field(min_length=10, max_length=5000)
class ResetRequestIn(BaseModel): email: EmailStr
class ResetConfirmIn(BaseModel): token: str = Field(min_length=10, max_length=500); password: str = Field(min_length=8, max_length=200)
class UnlockOrderIn(BaseModel): strategy_id: str = Field(min_length=1, max_length=80); amount_paise: int = 24900
class UnlockVerifyIn(BaseModel):
    strategy_id: str = Field(min_length=1, max_length=80); razorpay_payment_id: str = Field(min_length=4, max_length=100)
    razorpay_order_id: str | None = None; razorpay_signature: str | None = None
class LeadIn(BaseModel):
    name: str = Field(min_length=1, max_length=120); email: EmailStr; phone: str = Field(default="", max_length=40)
    strategy_interest: str = Field(default="", max_length=160); message: str = Field(min_length=1, max_length=4000)
    source: str = Field(default="website", max_length=80); website: str = Field(default="", max_length=200)  # honeypot
class EntitlementIn(BaseModel):
    customer_email: EmailStr; strategy_id: str = Field(min_length=1, max_length=80); kind: str = "history_unlock"
class PhoneStartIn(BaseModel):
    phone: str = Field(min_length=10, max_length=20); change_phone: bool = False
class ProfileEmailIn(BaseModel): email: EmailStr
class PasswordChangeIn(BaseModel):
    current_password: str = Field(max_length=200)
    new_password: str = Field(min_length=8, max_length=200)
class AdminPhoneConfirmIn(BaseModel):
    customer_id: int | None = None; customer_email: EmailStr | None = None; code: str = Field(min_length=6, max_length=6)
class AdminPhoneRejectIn(BaseModel):
    customer_id: int | None = None; customer_email: EmailStr | None = None; reason: str = Field(default="", max_length=200)
class AdminConfirmIn(BaseModel):
    customer_email: EmailStr; strategy_id: str; razorpay_payment_id: str; amount_paise: int = 24900
class OrderQuoteIn(BaseModel):
    kind: str = Field(max_length=20); strategy_id: str = Field(min_length=1, max_length=120)
    lots: int = Field(default=1, ge=1, le=100)
class OrderCreateIn(BaseModel):
    kind: str = Field(max_length=20); strategy_id: str = Field(min_length=1, max_length=120)
    lots: int = Field(default=1, ge=1, le=100); broker: str = Field(default="", max_length=80)
    capital_inr: float | None = Field(default=None, ge=0, le=100_000_000)
    params: dict = {}; confirm: bool = False
class OrderVerifyIn(BaseModel):
    deployment_order_id: int; razorpay_payment_id: str = Field(min_length=4, max_length=100)
    razorpay_order_id: str | None = None; razorpay_signature: str | None = None
class StrategyRequestIn(BaseModel):
    strategy_name: str = Field(min_length=1, max_length=160)
    rules: str = Field(min_length=1, max_length=8000)
    underlying: str = Field(default="", max_length=120); timeframe: str = Field(default="", max_length=80)
    entry_rules: str = Field(default="", max_length=4000); exit_rules: str = Field(default="", max_length=4000)
    stop_loss: str = Field(default="", max_length=500); target: str = Field(default="", max_length=500)
    max_loss: str = Field(default="", max_length=500)
    capital_inr: float | None = Field(default=None, ge=0, le=100_000_000)
    broker: str = Field(default="", max_length=80)
    contact_name: str = Field(default="", max_length=120)
    contact_email: str = Field(default="", max_length=160)
    contact_phone: str = Field(default="", max_length=40)
    consent_nda: bool = False
class AdminOrderPatchIn(BaseModel):
    status: str = Field(max_length=40); note: str = Field(default="", max_length=1000)
class AdminRequestPatchIn(BaseModel):
    status: str = Field(max_length=40); note: str = Field(default="", max_length=1000)

# --- Customer dashboard payload helpers (sanitization / real-data statistics) ---
# Stratexa's internal data broker must never be named in customer-facing
# dashboard/detail labels, source or broker fields, or snapshot strings.
_INTERNAL_BROKER_RE = re.compile(r"\b(Fyers|Shoonya|Finvasia)\b", re.IGNORECASE)
_CLIENT_ID_RE = re.compile(r"\b(?:C-)?FN\d{5,}\b")
def _clean_customer_str(value: str, key: str = "") -> str:
    if value.strip().lower() in {"fyers", "shoonya", "finvasia"}:
        return "Linked broker"
    out = _CLIENT_ID_RE.sub("", value)
    out = re.sub(r"from\s+(Fyers|Shoonya|Finvasia)\s+historical\s+prices", "from historical market prices", out, flags=re.I)
    out = re.sub(r"(Fyers|Shoonya|Finvasia)\s+historical\s+prices", "historical market prices", out, flags=re.I)
    out = re.sub(r"(Fyers|Shoonya|Finvasia)\s+historical", "historical market", out, flags=re.I)
    if key.lower() in {"broker", "broker_name", "source", "source_label", "label", "data_source"}:
        out = _INTERNAL_BROKER_RE.sub("Linked broker", out)
    else:
        out = _INTERNAL_BROKER_RE.sub("linked broker", out)
    out = re.sub(r"\[\s*linked broker\s*\]", "", out, flags=re.I)
    return re.sub(r"\s{2,}", " ", out).strip(" |") if out != value else out
def sanitize_customer_value(value, key: str = ""):
    """Recursively neutralize internal-broker naming and drop Spot In/Out
    (which would reveal strategy logic) from customer dashboard payloads."""
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            norm = re.sub(r"[^a-z]", "", str(k).lower())
            if "spot" in norm or norm in {"portalurl", "_path", "broker", "brokername", "clientid"}:
                continue
            out[_clean_customer_str(str(k))] = sanitize_customer_value(v, str(k))
        return out
    if isinstance(value, (list, tuple)):
        return [sanitize_customer_value(v, key) for v in value]
    if isinstance(value, str):
        return _clean_customer_str(value, key)
    return value


def strip_spot_keys(value):
    """Drop every spot* key recursively (spot, spots, spot_in/out,
    entry_spot, underlying_spot, ...) from an API payload."""
    if isinstance(value, dict):
        return {k: strip_spot_keys(v) for k, v in value.items()
                if "spot" not in re.sub(r"[^a-z]", "", str(k).lower())}
    if isinstance(value, (list, tuple)):
        return [strip_spot_keys(v) for v in value]
    return value

_REPORT_REVEALING_KEYS = {"instrument", "symbol", "tsym", "tradingsymbol", "strike",
    "strikeprice", "entryprice", "exitprice", "entrypremium", "avgprice",
    "averageprice", "ltp", "currentprice", "expiry", "expirydate"}
def strip_report_logic_keys(value):
    """Entitled report payloads must not reveal strategy logic: no spot,
    strikes/instruments, or entry/exit prices anywhere in the record."""
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            norm = re.sub(r"[^a-z]", "", str(k).lower())
            if "spot" in norm or norm in _REPORT_REVEALING_KEYS:
                continue
            out[k] = strip_report_logic_keys(v)
        return out
    if isinstance(value, (list, tuple)):
        return [strip_report_logic_keys(v) for v in value]
    return value

def _num(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(float(value)) else None
    if isinstance(value, str):
        cleaned = value.strip().replace(",", "").replace("₹", "").replace("%", "")
        try:
            out = float(cleaned)
            return out if math.isfinite(out) else None
        except ValueError:
            return None
    return None
def _r2(value):
    return round(float(value), 2) if value is not None else None
def _parse_day(value):
    if value is None:
        return None
    text = str(value).strip()[:10]
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None
_DATE_KEYS = ("date", "iso_date", "day", "trade_date", "session_date", "exit_date")
_PNL_KEYS = ("pnl", "pnl_inr", "net_pnl", "gross_pnl", "day_pnl", "daily_pnl", "amount", "realized_pnl")
def _daily_from_items(items, sum_duplicates=False):
    by_date: dict[str, float] = {}
    if isinstance(items, dict):  # {date: pnl}
        items = [{"date": k, "pnl": v} for k, v in items.items()]
    if not isinstance(items, list):
        return []
    for item in items:
        day = pnl = None
        if isinstance(item, (list, tuple)) and len(item) >= 2:
            day, pnl = _parse_day(item[0]), _num(item[1])
        elif isinstance(item, dict):
            day = next((_parse_day(item[k]) for k in _DATE_KEYS if _parse_day(item.get(k))), None)
            pnl = next((_num(item[k]) for k in _PNL_KEYS if _num(item.get(k)) is not None), None)
        if day is None or pnl is None:
            continue
        by_date[day] = by_date.get(day, 0.0) + pnl if sum_duplicates and day in by_date else pnl
    return [{"date": d, "pnl": _r2(by_date[d])} for d in sorted(by_date)]
def extract_snapshot_daily(snap: dict):
    """Real daily series only, in priority order so history+trades for the
    same sessions are never double-counted. Trades sum within a day;
    daily/history duplicates de-dupe (last record wins)."""
    for key, sum_dup in (("daily_pnl", False), ("daily_history", False),
                         ("history", False), ("trades", True)):
        daily = _daily_from_items(snap.get(key), sum_duplicates=sum_dup)
        if daily:
            return daily, key
    return [], None
def extract_report_daily(strat: dict, history):
    if isinstance(history, dict):
        for key, sum_dup in (("sessions", False), ("history", False),
                             ("daily_pnl", False), ("daily", False), ("trades", True)):
            daily = _daily_from_items(history.get(key), sum_duplicates=sum_dup)
            if daily:
                return daily
    elif isinstance(history, list):
        daily = _daily_from_items(history)
        if daily:
            return daily
    daily = _daily_from_items(strat.get("recent_sessions"))
    if daily:
        return daily
    curve = []
    for pt in strat.get("equity_curve") or []:
        if isinstance(pt, (list, tuple)) and len(pt) >= 2 and _parse_day(pt[0]) and _num(pt[1]) is not None:
            curve.append((_parse_day(pt[0]), _num(pt[1])))
        elif isinstance(pt, dict):
            day = next((_parse_day(pt[k]) for k in _DATE_KEYS if _parse_day(pt.get(k))), None)
            val = next((_num(pt[k]) for k in ("equity", "cumulative", "value", "pnl") if _num(pt.get(k)) is not None), None)
            if day and val is not None:
                curve.append((day, val))
    curve.sort()
    out, prev = [], 0.0
    for day, value in curve:  # equity is cumulative P&L from a zero start
        out.append({"date": day, "pnl": _r2(value - prev)}); prev = value
    return out

GRADE_FORMULA = ("Score 0-100 from real daily P&L (needs >=20 sessions): Sharpe 35pts "
                 "(full at 2.0), profit factor 25pts (0 at 0.8, full at 2.0), win rate 20pts "
                 "(0 at 35%, full at 65%), max drawdown 20pts (full at 0% of capital, 0 at >=25%; "
                 "neutral 10pts when capital is unknown). A>=80, B>=65, C>=50, D>=35, else E.")
_METRIC_KEYS = ("total_pnl", "avg_day", "win_rate_pct", "profit_factor", "sharpe", "sortino",
                "max_drawdown_inr", "max_drawdown_pct", "best_day", "worst_day", "best_month",
                "worst_month", "max_consec_wins", "max_consec_losses", "roc_pct")
def _grade(metrics: dict, sessions: int):
    if sessions < 20:
        return "—", None
    clamp = lambda v: max(0.0, min(1.0, v))
    sharpe = metrics.get("sharpe"); pf = metrics.get("profit_factor")
    win = metrics.get("win_rate_pct"); dd_pct = metrics.get("max_drawdown_pct")
    score = (35 * clamp((sharpe or 0) / 2.0)
             + 25 * clamp(((pf if pf is not None else 0.8) - 0.8) / 1.2)
             + 20 * clamp(((win or 0) - 35) / 30)
             + (20 * clamp(1 - abs(dd_pct) / 25) if dd_pct is not None else 10))
    score = round(score, 1)
    grade = "A" if score >= 80 else "B" if score >= 65 else "C" if score >= 50 else "D" if score >= 35 else "E"
    return grade, score
def _monthly_rows(daily):
    by_ym: dict[str, dict] = {}
    for row in daily:
        ym = row["date"][:7]
        m = by_ym.setdefault(ym, {"ym": ym, "pnl": 0.0, "days": 0, "wins": 0})
        m["pnl"] += row["pnl"]; m["days"] += 1; m["wins"] += 1 if row["pnl"] > 0 else 0
    return [{**m, "pnl": _r2(m["pnl"])} for _, m in sorted(by_ym.items())]
def _normalize_monthly(rows):
    out = []
    for r in rows or []:
        if not isinstance(r, dict) or not re.fullmatch(r"\d{4}-\d{2}", str(r.get("ym", ""))):
            continue
        pnl = _num(r.get("pnl", r.get("pnl_inr")))
        if pnl is None:
            continue
        days = _num(r.get("days", r.get("sessions"))); wins = _num(r.get("wins", r.get("win_days")))
        out.append({"ym": r["ym"], "pnl": _r2(pnl),
                    "days": int(days) if days is not None else None,
                    "wins": int(wins) if wins is not None else None})
    return sorted(out, key=lambda m: m["ym"])
def _sharpe_of(pnls):
    if len(pnls) < 2:
        return None
    mean = sum(pnls) / len(pnls)
    var = sum((p - mean) ** 2 for p in pnls) / (len(pnls) - 1)
    return round(mean / math.sqrt(var) * math.sqrt(252), 4) if var > 0 else None
def build_statistics(daily, *, basis, capital=None, runs=None, monthly_override=None,
                     stats_override=None, source=None, cost_lab=None, current_ym=None, extra=None):
    stats_override = stats_override or {}
    monthly = _monthly_rows(daily) if daily else _normalize_monthly(monthly_override)
    metrics = {k: None for k in _METRIC_KEYS}
    daily_out, calendar, distribution, rolling, weekday, risk_flags = [], [], [], [], [], []
    sessions = len(daily)
    period = {"from": daily[0]["date"] if daily else (monthly[0]["ym"] if monthly else None),
              "to": daily[-1]["date"] if daily else (monthly[-1]["ym"] if monthly else None)}
    if daily:
        pnls = [r["pnl"] for r in daily]
        total = sum(pnls); wins = [p for p in pnls if p > 0]; losses = [p for p in pnls if p < 0]
        cum = peak = 0.0; max_dd = 0.0
        for row in daily:
            cum += row["pnl"]; peak = max(peak, cum); dd = cum - peak; max_dd = min(max_dd, dd)
            daily_out.append({"date": row["date"], "pnl": row["pnl"],
                              "cumulative": _r2(cum), "drawdown": _r2(dd)})
        calendar = [{"date": r["date"], "pnl": r["pnl"]} for r in daily]
        mean = total / sessions
        downside = math.sqrt(sum(min(0.0, p) ** 2 for p in pnls) / sessions)
        best = max(daily, key=lambda r: r["pnl"]); worst = min(daily, key=lambda r: r["pnl"])
        best_m = max(monthly, key=lambda m: m["pnl"]); worst_m = min(monthly, key=lambda m: m["pnl"])
        consec_w = consec_l = run_w = run_l = 0
        for p in pnls:
            run_w, run_l = (run_w + 1, 0) if p > 0 else (0, run_l + 1) if p < 0 else (0, 0)
            consec_w, consec_l = max(consec_w, run_w), max(consec_l, run_l)
        dd_pct = -100 * abs(max_dd) / capital if capital else None
        if dd_pct is None and _num(stats_override.get("max_dd_pct")) is not None:
            dd_pct = -abs(_num(stats_override["max_dd_pct"]))
        metrics.update({
            "total_pnl": _r2(total), "avg_day": _r2(mean),
            "win_rate_pct": _r2(100 * len(wins) / sessions),
            "profit_factor": round(sum(wins) / abs(sum(losses)), 4) if losses and sum(losses) else None,
            "sharpe": _sharpe_of(pnls),
            "sortino": round(mean / downside * math.sqrt(252), 4) if downside > 0 else None,
            "max_drawdown_inr": _r2(max_dd), "max_drawdown_pct": _r2(dd_pct),
            "best_day": {"date": best["date"], "pnl": best["pnl"]},
            "worst_day": {"date": worst["date"], "pnl": worst["pnl"]},
            "best_month": {"ym": best_m["ym"], "pnl": best_m["pnl"]},
            "worst_month": {"ym": worst_m["ym"], "pnl": worst_m["pnl"]},
            "max_consec_wins": consec_w, "max_consec_losses": consec_l,
            "roc_pct": _r2(100 * total / capital) if capital else _r2(_num(
                stats_override.get("roc_pct", stats_override.get("roi_pct"))))})
        lo, hi = min(pnls), max(pnls)
        if lo == hi:
            distribution = [{"bucket": f"{lo:.0f}", "bucket_min": _r2(lo), "bucket_max": _r2(hi), "count": sessions}]
        else:
            width = (hi - lo) / 10
            for i in range(10):
                b_lo, b_hi = lo + i * width, lo + (i + 1) * width
                count = sum(1 for p in pnls if b_lo <= p < b_hi or (i == 9 and p == hi))
                distribution.append({"bucket": f"{b_lo:.0f} to {b_hi:.0f}",
                                     "bucket_min": _r2(b_lo), "bucket_max": _r2(b_hi), "count": count})
        for i in range(19, sessions):
            value = _sharpe_of(pnls[i - 19:i + 1])
            if value is not None:
                rolling.append({"date": daily[i]["date"], "value": value})
        by_day: dict[str, dict] = {}
        for row in daily:
            name = datetime.strptime(row["date"], "%Y-%m-%d").strftime("%a")
            d = by_day.setdefault(name, {"day": name, "pnl": 0.0, "days": 0})
            d["pnl"] += row["pnl"]; d["days"] += 1
        weekday = [{**by_day[d], "pnl": _r2(by_day[d]["pnl"]),
                    "avg": _r2(by_day[d]["pnl"] / by_day[d]["days"])}
                   for d in ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun") if d in by_day]
        if metrics["profit_factor"] is not None and metrics["profit_factor"] < 1:
            risk_flags.append("Profit factor is below 1 over this period.")
        if metrics["win_rate_pct"] < 40:
            risk_flags.append("Win rate is below 40%; returns depend on larger winning days.")
        if consec_l >= 5:
            risk_flags.append(f"Longest losing streak is {consec_l} sessions.")
        if dd_pct is not None and abs(dd_pct) >= 10:
            risk_flags.append(f"Max drawdown reached {abs(dd_pct):.1f}% of capital.")
        elif total > 0 and abs(max_dd) > total:
            risk_flags.append("Max drawdown exceeded total profit over this period.")
        if wins and abs(worst["pnl"]) > 3 * (sum(wins) / len(wins)):
            risk_flags.append("Worst day is more than 3x the average winning day.")
        if total > 0 and best_m["pnl"] > 0.5 * total and len(monthly) > 1:
            risk_flags.append("More than half of total profit came from a single month.")
        if sessions >= 20 and metrics["sharpe"] is not None and metrics["sharpe"] < 0.5:
            risk_flags.append("Annualized Sharpe is below 0.5.")
    elif monthly:
        # Entitled report with monthly/stats only: report what exists, invent nothing daily.
        s = stats_override
        sessions = int(_num(s.get("sessions")) or sum(m["days"] or 0 for m in monthly))
        total = _num(s.get("total_pnl", s.get("gross_pnl", s.get("net_pnl"))))
        if total is None:
            total = sum(m["pnl"] for m in monthly)
        best_m = max(monthly, key=lambda m: m["pnl"]); worst_m = min(monthly, key=lambda m: m["pnl"])
        def _day_obj(v):
            if isinstance(v, dict):
                return {"date": _parse_day(v.get("date")), "pnl": _r2(_num(v.get("pnl", v.get("pnl_inr"))))}
            return {"date": None, "pnl": _r2(_num(v))} if _num(v) is not None else None
        metrics.update({
            "total_pnl": _r2(total),
            "avg_day": _r2(_num(s.get("avg_day", s.get("average_day")))),
            "win_rate_pct": _r2(_num(s.get("win_rate_pct", s.get("win_rate")))),
            "profit_factor": _num(s.get("profit_factor")),
            "sharpe": _num(s.get("sharpe")), "sortino": _num(s.get("sortino")),
            "max_drawdown_inr": (-abs(_num(s["max_dd"])) if _num(s.get("max_dd")) is not None else None),
            "max_drawdown_pct": (-abs(_num(s["max_dd_pct"])) if _num(s.get("max_dd_pct")) is not None else None),
            "best_day": _day_obj(s.get("best_day")), "worst_day": _day_obj(s.get("worst_day")),
            "best_month": {"ym": best_m["ym"], "pnl": best_m["pnl"]},
            "worst_month": {"ym": worst_m["ym"], "pnl": worst_m["pnl"]},
            "max_consec_wins": int(_num(s["max_consec_wins"])) if _num(s.get("max_consec_wins")) is not None else None,
            "max_consec_losses": int(_num(s["max_consec_losses"])) if _num(s.get("max_consec_losses")) is not None else None,
            "roc_pct": _r2(_num(s.get("roc_pct", s.get("roi_pct"))))})
    grade, grade_score = _grade(metrics, sessions)
    current = next((m for m in monthly if m["ym"] == current_ym), None)
    out = {"available": bool(daily or monthly), "locked": False, "unlock_price_inr": None,
           "basis": basis, "source": source, "period": period, "sessions": sessions,
           "runs": runs if runs is not None else sessions,
           "grade": grade, "grade_score": grade_score, "grade_formula": GRADE_FORMULA,
           "grade_status": "graded" if grade_score is not None else "insufficient_sessions",
           "metrics": metrics, "daily": daily_out, "monthly": monthly,
           "current_month": current, "calendar": calendar, "distribution": distribution,
           "rolling_sharpe": rolling, "weekday": weekday, "risk_flags": risk_flags,
           "cost_lab": cost_lab or {"available": False, "reason": "Fill-level cost data is not available for this strategy yet."}}
    if extra:
        out.update(extra)
    return out
def locked_statistics(strat, *, current_ym, basis, cost_lab=None):
    """₹249-locked teaser: sessions/period/current month only. No detailed
    risk (worst day/month, drawdown, streaks, curves) leaks here."""
    monthly = _normalize_monthly(strat.get("monthly_returns"))
    current = next((m for m in monthly if m["ym"] == current_ym), None)
    stats = strat.get("stats") or {}
    sessions = int(_num(stats.get("sessions")) or 0) or None
    period = {"from": monthly[0]["ym"] if monthly else None,
              "to": monthly[-1]["ym"] if monthly else None}
    return {"available": False, "locked": True, "unlock_price_inr": 249, "basis": basis,
            "source": "locked_report", "entitled": False,
            "report_strategy_id": strat.get("id"), "report_code": strat.get("code"),
            "period": period, "sessions": sessions, "runs": sessions,
            "grade": "—", "grade_score": None, "grade_formula": GRADE_FORMULA,
            "grade_status": "locked",
            "basic": {"sessions": sessions, "period": period,
                      "current_month_pnl": current["pnl"] if current else None},
            "metrics": {k: None for k in _METRIC_KEYS},
            "daily": [], "monthly": [current] if current else [], "current_month": current,
            "calendar": [], "distribution": [], "rolling_sharpe": [], "weekday": [],
            "risk_flags": ["Detailed statistics unlock with the ₹249 history unlock."],
            "cost_lab": cost_lab or {"available": False, "reason": "Cost detail is part of the locked history."},
            "reason": "Detailed history and risk statistics are locked. Unlock for ₹249 to view them."}
def unavailable_statistics(*, basis, reason, cost_lab=None, extra=None):
    out = {"available": False, "locked": False, "unlock_price_inr": None, "basis": basis,
           "source": None, "period": {"from": None, "to": None}, "sessions": 0, "runs": 0,
           "grade": "—", "grade_score": None, "grade_formula": GRADE_FORMULA,
           "grade_status": "insufficient_sessions",
           "metrics": {k: None for k in _METRIC_KEYS}, "daily": [], "monthly": [],
           "current_month": None, "calendar": [], "distribution": [], "rolling_sharpe": [],
           "weekday": [], "risk_flags": [],
           "cost_lab": cost_lab or {"available": False, "reason": "Fill-level cost data is not available for this strategy yet."},
           "reason": reason}
    if extra:
        out.update(extra)
    return out

def build_cost_lab(snap: dict):
    """Only when snapshot actually carries fills/costs fields; never estimated."""
    totals: dict[str, float] = {}; evidence = False
    def add(name, value):
        nonlocal evidence
        v = _num(value)
        if v is not None:
            totals[name] = totals.get(name, 0.0) + v; evidence = True
    costs = snap.get("costs") if isinstance(snap.get("costs"), dict) else {}
    for name in ("charges", "brokerage", "slippage", "taxes", "total_costs", "execution_costs"):
        add(name, snap.get(name, costs.get(name)))
    fills = snap.get("fills") if isinstance(snap.get("fills"), list) else []
    if fills:
        evidence = True
    for item in fills + (snap.get("trades") if isinstance(snap.get("trades"), list) else []):
        if isinstance(item, dict):
            for name in ("charges", "brokerage", "slippage", "taxes"):
                if name in item:
                    add(name, item.get(name))
    if not evidence:
        return {"available": False, "reason": "Fill-level cost data is not available for this strategy yet."}
    total_cost = totals.get("total_costs", totals.get("execution_costs",
                    sum(totals.get(k, 0.0) for k in ("charges", "brokerage", "slippage", "taxes"))))
    gross = _num(snap.get("gross_pnl", snap.get("gross_pnl_inr")))
    return {"available": True, "reason": None, "source": "snapshot",
            "fills_count": len(fills) if fills else None,
            **{k: _r2(v) for k, v in totals.items()},
            "total_costs_inr": _r2(total_cost), "gross_pnl_inr": _r2(gross),
            "net_pnl_inr": _r2(gross - total_cost) if gross is not None else _r2(_num(snap.get("net_pnl"))),
            "cost_drag_pct": _r2(100 * total_cost / gross) if gross else None}
def build_intraday(snap: dict, entitled_strat=None):
    series = snap.get("mtm_series") or snap.get("intraday_series") or []
    if not series and isinstance(snap.get("intraday"), dict):
        series = snap["intraday"].get("series") or snap["intraday"].get("mtm_series") or []
    sessions = snap.get("recent_sessions") or []
    if not sessions and entitled_strat:
        sessions = entitled_strat.get("recent_sessions") or []
    series = sanitize_customer_value(series) if isinstance(series, list) else []
    sessions = sanitize_customer_value(sessions) if isinstance(sessions, list) else []
    label = snap.get("intraday_source_label")
    if not isinstance(label, str) or not label.strip():
        label = "Intraday MTM (last known)" if series else "Recent session P&L" if sessions else "Intraday MTM"
    return {"available": bool(series or sessions), "source_label": _clean_customer_str(label, "source_label"),
            "series": series, "sessions": sessions,
            "reason": None if (series or sessions) else "Intraday MTM history is not available for this strategy yet."}
def build_payoff(snap: dict):
    """Expiry payoff from open option legs only; unavailable (with reason)
    unless every open leg has strike, CE/PE, signed qty/side and entry price."""
    positions = [p for p in (snap.get("positions") or []) if isinstance(p, dict)]
    open_legs = [p for p in positions
                 if str(p.get("status", "")).lower() not in {"closed", "exited", "square_off", "squared_off"}]
    spot = next((_num(snap[k]) for k in ("spot", "underlying_spot", "spot_price", "index_spot")
                 if _num(snap.get(k)) is not None), None)
    if spot is None:
        spot = next((_num(p[k]) for p in open_legs for k in ("underlying_spot", "spot")
                     if _num(p.get(k)) is not None), None)
    legs, missing = [], []
    for i, p in enumerate(open_legs):
        symbol = str(p.get("instrument") or p.get("symbol") or p.get("tradingsymbol") or p.get("name") or "")
        raw_type = str(p.get("option_type") or p.get("instrument_type") or p.get("type") or "").upper()
        option_type = {"CE": "CE", "CALL": "CE", "PE": "PE", "PUT": "PE"}.get(raw_type)
        if not option_type:
            m = re.search(r"\b(CE|PE)\b", symbol.upper())
            option_type = m.group(1) if m else None
        strike = next((_num(p[k]) for k in ("strike", "strike_price") if _num(p.get(k)) is not None), None)
        entry = next((_num(p[k]) for k in ("entry_price", "avg_price", "average_price", "entry_premium", "premium")
                      if _num(p.get(k)) is not None), None)
        qty = next((_num(p[k]) for k in ("net_qty", "net_quantity", "qty", "quantity")
                    if _num(p.get(k)) is not None), None)
        if qty is None and _num(p.get("lots", p.get("lot_count"))) is not None:
            lot_size = _num(p.get("lot_size", snap.get("lot_size")))
            qty = _num(p.get("lots", p.get("lot_count"))) * lot_size if lot_size else None
        side = str(p.get("side") or p.get("transaction_type") or p.get("direction") or "").lower()
        if qty is not None:
            if side in {"sell", "short", "s"}:
                qty = -abs(qty)
            elif side in {"buy", "long", "b"}:
                qty = abs(qty)
        if qty == 0:
            continue
        leg_missing = [name for name, v in (("strike", strike), ("option_type CE/PE", option_type),
                                            ("signed qty/side", qty), ("entry_price", entry)) if v is None]
        if leg_missing:
            missing.append(f"leg {i + 1} missing {', '.join(leg_missing)}")
        legs.append({"instrument": _clean_customer_str(symbol) if symbol else None,
                     "strike": _r2(strike), "option_type": option_type,
                     "qty": _r2(qty), "side": ("Short" if qty is not None and qty < 0 else
                                               "Long" if qty is not None and qty > 0 else None),
                     "entry_price": _r2(entry),
                     "expiry": p.get("expiry") or p.get("expiry_date")})
    if not legs:
        return {"available": False, "reason": "No open option legs to build an expiry payoff from.",
                "spot": _r2(spot), "points": [], "legs": []}
    if missing:
        return {"available": False,
                "reason": "Expiry payoff needs complete leg data: " + "; ".join(missing) + ".",
                "spot": _r2(spot), "points": [], "legs": legs}
    anchors = [leg["strike"] for leg in legs] + ([spot] if spot else [])
    lo, hi = min(anchors), max(anchors)
    pad = max((hi - lo) * 0.25, (spot or hi) * 0.02, 100.0)
    lo, hi = max(0.0, lo - pad), hi + pad
    xs = {round(lo + (hi - lo) * i / 40, 2) for i in range(41)}
    xs.update(round(a, 2) for a in anchors)
    points = []
    for x in sorted(xs):
        pnl = 0.0
        for leg in legs:
            intrinsic = max(0.0, x - leg["strike"]) if leg["option_type"] == "CE" else max(0.0, leg["strike"] - x)
            pnl += leg["qty"] * (intrinsic - leg["entry_price"])
        points.append({"underlying": _r2(x), "pnl": _r2(pnl)})
    breakevens = []
    for a, b in zip(points, points[1:]):
        if a["pnl"] == 0:
            breakevens.append(a["underlying"])
        elif a["pnl"] * b["pnl"] < 0:
            breakevens.append(_r2(a["underlying"] + (b["underlying"] - a["underlying"])
                                   * abs(a["pnl"]) / (abs(a["pnl"]) + abs(b["pnl"]))))
    return {"available": True, "reason": None, "spot": _r2(spot), "points": points,
            "legs": legs, "breakevens": breakevens,
            "basis": "Expiry payoff at intrinsic value, before charges; quantities as provided in the snapshot."}

def create_app(settings: Settings | None = None) -> FastAPI:
    s = settings or Settings(); db = Database(s.database_path)
    email_svc, live_feed, reports = EmailService(s), LiveFeed(s), ReportStore(s)
    app = FastAPI(title="Stratexa Customer API", version="1.0.0")
    app.state.settings, app.state.db = s, db
    app.state.intraday_recorder = None
    app.state.portal_sync_targets = portal_sync_mod.parse_targets(s.portal_sync_targets)
    app.state.portal_sync_poller = None
    if s.portal_sync_enabled and s.app_env != "test" and app.state.portal_sync_targets:
        poller = portal_sync_mod.PortalSyncPoller(
            db, app.state.portal_sync_targets,
            s.portal_sync_market_interval_seconds, s.portal_sync_off_interval_seconds)
        poller.start()
        app.state.portal_sync_poller = poller
    if s.intraday_recorder_enabled and s.app_env != "test":
        recorder = intraday_mod.IntradayRecorder(db, s.live_feed_urls, s.intraday_recorder_interval_seconds)
        recorder.start()
        app.state.intraday_recorder = recorder
    app.add_middleware(CORSMiddleware, allow_origins=list(s.cors_origins), allow_credentials=True,
                       allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"], allow_headers=["Content-Type", "Authorization", "X-Admin-Key"])
    buckets: dict[str, deque] = defaultdict(deque)

    @app.exception_handler(RequestValidationError)
    async def validation_exc(_, exc: RequestValidationError):
        msgs = []
        for e in exc.errors():
            field = str(e["loc"][-1]) if e.get("loc") else "field"
            if field == "email": msgs.append("Enter a valid email address")
            elif field == "password": msgs.append("Password must be at least 8 characters")
            elif field == "code": msgs.append("Enter the 6-digit OTP")
            elif field == "phone": msgs.append("A valid WhatsApp phone number is required")
            else: msgs.append(f"{field}: {e.get('msg','invalid')}")
        return JSONResponse({"error": ". ".join(dict.fromkeys(msgs))}, status_code=422)
    @app.exception_handler(HTTPException)
    async def http_exc(_, exc: HTTPException):
        detail = exc.detail if isinstance(exc.detail, dict) else {"error": str(exc.detail)}
        return JSONResponse(detail, status_code=exc.status_code)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        ip = request.client.host if request.client else "unknown"
        is_auth = request.url.path.startswith("/auth/")
        limit = s.auth_rate_limit_per_minute if is_auth else s.rate_limit_per_minute
        key, cutoff = f"{ip}:{request.url.path}", time.time() - 60
        q = buckets[key]
        while q and q[0] < cutoff: q.popleft()
        if len(q) >= limit:
            return JSONResponse({"error": "Too many requests"}, status_code=429, headers={"Retry-After": "60"})
        q.append(time.time())
        origin = request.headers.get("origin")
        if request.method in {"POST", "DELETE", "PUT", "PATCH"} and origin and origin not in s.cors_origins \
           and request.url.path not in {"/webhooks/razorpay"} and s.app_env == "production":
            return JSONResponse({"error": "Origin not allowed"}, status_code=403)
        response = await call_next(request)
        if "application/json" in response.headers.get("content-type", ""):
            body = b"".join([chunk async for chunk in response.body_iterator])
            try:
                payload = strip_spot_keys(json.loads(body)) if body else None
                cleaned = json.dumps(payload).encode() if body else body
            except (ValueError, TypeError):
                cleaned = body
            headers = {k: v for k, v in response.headers.items()
                       if k.lower() not in {"content-length", "content-encoding"}}
            response = Response(content=cleaned, status_code=response.status_code,
                                headers=headers, media_type="application/json")
        response.headers.update({"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
            "Strict-Transport-Security": "max-age=31536000; includeSubDomains"})
        return response

    def audit(actor, action, entity="", entity_id="", detail=""):
        db.execute("INSERT INTO audit_log(actor,action,entity,entity_id,detail,created_at) VALUES(?,?,?,?,?,?)",
                   (actor, action, entity, str(entity_id), detail[:500], iso(now())))
    def normalize_phone(raw):
        digits=re.sub(r"\D","",raw or "")
        if len(digits)==10: digits="91"+digits
        if len(digits)==12 and digits.startswith("91"): return "+"+digits
        if 11<=len(digits)<=15: return "+"+digits
        return None
    def phone_state(row):
        keys=row.keys(); status=row["phone_verification_status"] if "phone_verification_status" in keys and row["phone_verification_status"] else "unverified"
        return status
    def public_customer(row):
        keys=row.keys(); status=phone_state(row)
        return {"id": row["id"], "name": row["name"], "email": row["email"],
            "username": row["username"] if "username" in keys else None, "is_admin": bool(row["is_admin"]) or str(row["email"]).lower() in s.admin_emails,
            "phone": row["phone"] if "phone" in keys else "",
            "phone_verification_status": status,
            "phone_verified": status=="verified",
            "phone_verification_required": status in {"unverified","pending"}}
    def _json_or(raw, fallback):
        try:
            v=json.loads(raw or "")
            return v if isinstance(v,type(fallback)) else fallback
        except Exception: return fallback
    def strategy_view(r):
        d=dict(r); snap=_json_or(d.pop("snapshot_json","{}"),{})
        d.pop("portal_url", None); d.pop("broker", None)  # customers stay in the central dashboard
        d["settings_enabled"]=bool(d.get("settings_enabled"))
        d["settings_schema"]=_json_or(d.pop("settings_schema_json","[]"),[])
        d["settings"]=_json_or(d.pop("settings_json","{}"),{})
        if snap.get("settings_current"):
            d["settings"]={**snap["settings_current"], **(d["settings"] if d.get("settings_status")=="pending_portal_sync" else {})}
        # Recover final session if portal rolled to next-day WAITING/null
        # before preservation existed: last daily PnL on/before today is final.
        _today=datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d")
        if (snap.get("session_date") or "")>_today or snap.get("pnl_inr") is None:
            _daily=[x for x in (snap.get("daily_pnl") or []) if isinstance(x,dict) and x.get("date") and x["date"]<=_today and isinstance(x.get("pnl"),(int,float))]
            _now=datetime.now(ZoneInfo("Asia/Kolkata"))
            if _daily and max(x["date"] for x in _daily)<_today and _now.weekday()<5 and _now.hour*60+_now.minute>15*60+40 and snap.get("pnl_inr")==0:
                _daily=_daily+[{"date":_today,"pnl":0.0}]
            if _daily:
                _last=max(_daily,key=lambda x:x["date"])
                snap={**snap,"session_date":_last["date"],"pnl_inr":_last["pnl"],
                      "today_pnl_inr":_last["pnl"] if _last["date"]==_today else None,
                      "is_today":_last["date"]==_today,
                      "status":snap.get("status") if _last["date"]==_today and snap.get("status") not in (None,"WAITING_FOR_ENTRY") else "CLOSED_TODAY" if _last["date"]==_today else "LAST_SESSION",
                      "today":{**(snap.get("today") or {}),"date":_last["date"],"pnl_inr":_last["pnl"]},
                      "realised_inr":snap.get("realised_inr") if snap.get("realised_inr") is not None else _last["pnl"]}
        _sess=snap.get("session_date")
        _after_close=datetime.now(ZoneInfo("Asia/Kolkata")).hour*60+datetime.now(ZoneInfo("Asia/Kolkata")).minute>15*60+40 or datetime.now(ZoneInfo("Asia/Kolkata")).weekday()>=5
        d["snapshot"]=snap
        d["pnl_inr"]=snap.get("pnl_inr", snap.get("today_pnl_inr"))
        d["pnl_label"]=("Today Final P&L" if _sess==_today and _after_close else "Today P&L" if _sess==_today else f"Last session P&L · {_sess}" if _sess else "Last known P&L") if d["pnl_inr"] is not None else "Sync pending"
        d["session_label"]=("Today Final" if _sess==_today and _after_close else "Today" if _sess==_today else f"Last session · {_sess}" if _sess else None)
        d["snapshot_at"]=snap.get("as_of")
        d["as_of_ist"]=snap.get("as_of")
        d["session_date"]=snap.get("session_date")
        d["is_today"]=(snap.get("session_date")==_today)
        d["status_label"]=snap.get("status") or d.get("status")
        d["today"]=snap.get("today") or {}
        d["realised_inr"]=snap.get("realised_inr")
        d["wins_today"]=(snap.get("today") or {}).get("wins")
        d["losses_today"]=(snap.get("today") or {}).get("losses")
        d["unrealised_inr"]=snap.get("unrealised_inr")
        d["open_positions"]=snap.get("open_positions")
        d["closed_positions_count"]=snap.get("closed_positions_count")
        d["position_value_inr"]=snap.get("position_value_inr")
        d["capital"]=snap.get("capital") or {}
        if d.get("capital_inr") is None:
            d["capital_inr"]=snap.get("capital_inr")
        d["margin_available_inr"]=snap.get("margin_available_inr")
        d["margin_used_inr"]=snap.get("margin_used_inr")
        d["spot"]=snap.get("spot")
        d["lots"]=snap.get("lots")
        d["deploy_date"]=snap.get("deploy_date")
        d["data_status"]="synced" if snap.get("source")=="central_portal_sync" else ("snapshot" if snap else "sync_pending")
        return sanitize_customer_value(d)
    def assigned_strategies(customer_id):
        return [strategy_view(r) for r in db.all("""SELECT strategy_key,name,mode,portal_url,description,sort_order,
            section,broker,capital_inr,status,settings_enabled,settings_schema_json,settings_json,settings_status,snapshot_json
            FROM customer_strategies WHERE customer_id=? ORDER BY sort_order,strategy_key""",(customer_id,))]
    def assigned_strategy(customer_id, strategy_key):
        r=db.one("""SELECT strategy_key,name,mode,portal_url,description,sort_order,
            section,broker,capital_inr,status,settings_enabled,settings_schema_json,settings_json,settings_status,snapshot_json
            FROM customer_strategies WHERE customer_id=? AND strategy_key=?""",(customer_id,strategy_key))
        return strategy_view(r) if r else None

    # --- Central portal sync helpers ---
    def sync_target_for(row):
        username = (row["username"] or "") if "username" in row.keys() else ""
        for name, target in app.state.portal_sync_targets.items():
            if name.lower() == username.lower():
                return target
        return None
    def account_snapshot(customer_id):
        r = db.one("SELECT as_of,payload_json FROM portal_account_snapshots WHERE customer_id=?", (customer_id,))
        if not r:
            return {}
        return sanitize_customer_value({**_json_or(r["payload_json"], {}), "as_of": r["as_of"]})
    def sync_state(customer_id):
        r = db.one("SELECT last_attempt_at,last_success_at,last_error,status FROM portal_sync_state WHERE customer_id=?", (customer_id,))
        if not r:
            return {"status": "never", "last_success_at": None, "last_attempt_at": None, "last_error": None}
        return {"status": r["status"], "last_success_at": r["last_success_at"],
                "last_attempt_at": r["last_attempt_at"],
                "last_error": sanitize_customer_value(r["last_error"]) if r["last_error"] else None}
    def notifications_for(customer_id, limit=50):
        rows = db.all("""SELECT strategy_key,event_id,time_ist,level,title,message,created_at
                         FROM portal_notifications WHERE customer_id=?
                         ORDER BY COALESCE(time_ist,created_at) DESC, id DESC LIMIT ?""",
                      (customer_id, limit))
        return sanitize_customer_value([dict(r) for r in rows])
    def profile_for(row, assigned):
        email = row["email"] or ""
        deploy_dates = [x.get("deploy_date") for x in assigned if x.get("deploy_date")]
        return {
            "name": row["name"], "username": row["username"], "email": email,
            "email_is_placeholder": email.endswith("@customers.stratexa.in"),
            "email_status": "placeholder" if email.endswith("@customers.stratexa.in") else "on_file",
            "phone": row["phone"], "phone_verification_status": phone_state(row),
            "phone_verified": phone_state(row) == "verified",
            "phone_verification_required": phone_state(row) in {"unverified", "pending"},
            "member_since": min(deploy_dates) if deploy_dates else (row["created_at"] or "")[:10],
            "account_created_at": row["created_at"],
            "plan": None,
            "plan_note": "Subscription/setup orders and provisioning status are in Reports; "
                         "deployment is desk-assisted after payment.",
            "services": [{"strategy_key": x["strategy_key"], "name": x["name"],
                          "mode": x["mode"], "section": x["section"],
                          "status": x.get("status_label") or x.get("status"),
                          "deploy_date": x.get("deploy_date")} for x in assigned],
        }
    def portal_intraday(customer_id, strategy_key, session_date=None):
        today = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d")
        served = session_date or today
        rows = db.all("""SELECT minute,mtm,realised,unrealised FROM portal_intraday
                         WHERE customer_id=? AND strategy_key=? AND date=? ORDER BY minute""",
                      (customer_id, strategy_key, served))
        if not rows:
            latest = db.one("""SELECT MAX(date) d FROM portal_intraday
                               WHERE customer_id=? AND strategy_key=? AND date<=?""",
                            (customer_id, strategy_key, today))
            if latest and latest["d"] and latest["d"] != served:
                served = latest["d"]
                rows = db.all("""SELECT minute,mtm,realised,unrealised FROM portal_intraday
                                 WHERE customer_id=? AND strategy_key=? AND date=? ORDER BY minute""",
                              (customer_id, strategy_key, served))
        points = [{"minute": r["minute"],
                   "time": f"{r['minute'] // 60:02d}:{r['minute'] % 60:02d}",
                   "mtm": r["mtm"], "realised": r["realised"],
                   "unrealised": r["unrealised"]} for r in rows]
        return {"available": bool(points), "date": served if points else session_date,
                "is_today": bool(points) and served == today,
                "source_label": "Live recorded minute MTM from your strategy feed (realised + unrealised)",
                "series": points, "sessions": [],
                "reason": None if points else "Intraday MTM recording starts with the central sync; "
                                               "points appear from the next market session."}
    def start_session(response: Response, customer_id: int):
        token = new_token(); exp = now() + timedelta(days=s.session_ttl_days)
        db.execute("INSERT INTO sessions(customer_id,token_hash,expires_at,created_at) VALUES(?,?,?,?)",
                   (customer_id, token_hash(token), iso(exp), iso(now())))
        response.set_cookie(s.session_cookie_name, token, max_age=s.session_ttl_days*86400, httponly=True,
                            secure=s.cookie_secure, samesite=s.cookie_samesite, path="/")
        return token
    def current_customer(request: Request):
        token = request.cookies.get(s.session_cookie_name)
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "): token = auth[7:].strip()
        if not token: err(401, "Sign in required")
        row = db.one("""SELECT c.* FROM sessions x JOIN customers c ON c.id=x.customer_id
                        WHERE x.token_hash=? AND x.expires_at>?""", (token_hash(token), iso(now())))
        if not row: err(401, "Session expired or invalid")
        return row
    def optional_customer(request: Request):
        try: return current_customer(request)
        except HTTPException: return None
    def require_admin(request: Request, x_admin_key: str | None = Header(default=None)):
        if s.admin_api_key and x_admin_key and hmac.compare_digest(x_admin_key, s.admin_api_key): return {"email": "owner-api-key", "is_admin": 1}
        row = optional_customer(request)
        if row and (row["is_admin"] or str(row["email"]).lower() in s.admin_emails): return row
        err(403, "Admin access required")
    def entitlements_for(customer_id: int):
        # amount_paise = what they actually paid (₹99 grandfathered / ₹249
        # new) so deployment credit matches; entitlement itself never
        # re-checks amount.
        rows = db.all("""SELECT e.strategy_id,e.kind,e.payment_id,e.created_at,
                         p.amount_paise FROM entitlements e
                         LEFT JOIN payments p ON p.id=e.payment_id
                         WHERE e.customer_id=? AND e.revoked_at IS NULL
                         ORDER BY e.created_at""", (customer_id,))
        return [dict(r) for r in rows]
    def has_entitlement(customer_id: int, strategy_id: str) -> bool:
        # Accept strategy code or internal id interchangeably when report data resolves it.
        ids = {strategy_id}
        try:
            strat = reports.strategy(strategy_id)
            if strat: ids.update({strat.get("id"), strat.get("code")})
        except Exception: pass
        return any(db.one("""SELECT id FROM entitlements WHERE customer_id=? AND strategy_id=?
                             AND kind='history_unlock' AND revoked_at IS NULL""",
                          (customer_id, x)) for x in ids if x)
    def grant_entitlement(customer_id, strategy_id, payment_id, granted_by, kind="history_unlock"):
        with db.tx() as c:
            c.execute("""INSERT INTO entitlements(customer_id,strategy_id,kind,payment_id,granted_by,created_at)
                         VALUES(?,?,?,?,?,?)
                         ON CONFLICT(customer_id,strategy_id,kind) DO UPDATE SET revoked_at=NULL,
                           payment_id=COALESCE(excluded.payment_id,entitlements.payment_id),granted_by=excluded.granted_by""",
                      (customer_id, strategy_id, kind, payment_id, granted_by, iso(now())))

    # --- Marketplace / pre-built orders + custom strategy requests ---
    ORDER_PURPOSES = {"marketplace": "marketplace_subscription", "prebuilt": "prebuilt_setup"}
    ORDER_ENTITLEMENT_KINDS = {"marketplace": "subscription", "prebuilt": "prebuilt_setup"}
    ORDER_STATUSES = {"created", "awaiting_payment", "paid", "provisioning",
                      "deployed", "cancelled", "failed"}
    REQUEST_STATUSES = {"new", "consultation", "quoted", "paper_testing",
                        "in_development", "deployed", "closed", "rejected"}
    def notify_desk(subject, body):
        if not (s.email_configured and s.leads_email):
            return "stored"
        try:
            return email_svc.send(s.leads_email, subject, body)
        except Exception:
            return "notification_failed"
    def onboarding_due(customer_id):
        """₹999 onboarding is charged once per customer: not again after a
        paid subscription/setup order, and not to existing deployed
        customers who were already onboarded by the desk."""
        if db.one("""SELECT id FROM deployment_orders WHERE customer_id=?
                     AND status IN ('paid','provisioning','deployed') AND onboarding_paise>0""",
                  (customer_id,)):
            return False
        if db.one("""SELECT id FROM payments WHERE customer_id=? AND status='captured'
                     AND purpose IN ('marketplace_subscription','prebuilt_setup')""",
                  (customer_id,)):
            return False
        if db.one("SELECT id FROM customer_strategies WHERE customer_id=?", (customer_id,)):
            return False
        return True
    def catalog_item(kind, strategy_id, lots):
        """Server-side catalog lookup + price. Marketplace prices come from
        the private summary; pre-built setup from catalog.py. The browser
        amount is never trusted."""
        if kind == "prebuilt":
            item = catalog_mod.PREBUILT_BY_ID.get(strategy_id)
            if not item: err(404, "Unknown pre-built template")
            return {"strategy_id": item["id"], "code": "", "name": item["name"],
                    "item_paise": int(item["setup_paise"]), "lots": lots,
                    "base_lots": 1, "capital_inr": None, "category": "prebuilt"}
        if kind != "marketplace":
            err(422, "kind must be marketplace or prebuilt")
        try:
            strat = reports.strategy(strategy_id)
        except PrivateDataUnavailable:
            err(503, "Marketplace catalog is not available on the backend yet")
        if not strat: err(404, "Unknown marketplace strategy")
        license_inr = strat.get("monthly_license")
        if not isinstance(license_inr, (int, float)) or license_inr <= 0:
            err(503, "This strategy has no server-side subscription price yet")
        base_lots = int(strat.get("base_lots") or 1)
        max_lots = int(strat.get("max_lots") or base_lots)
        if lots < 1 or lots > max_lots:
            err(422, f"Lots for {strat.get('code') or strategy_id} must be between 1 and {max_lots} (base {base_lots})")
        # License is quoted for the base lot size; scale pro-rata if a
        # strategy ever allows more lots than its base.
        item_paise = int(round(license_inr * 100 * lots / base_lots))
        capital = strat.get("capital_inr")
        capital = round(capital * lots / base_lots, 2) if isinstance(capital, (int, float)) else None
        return {"strategy_id": strat.get("id") or strategy_id, "code": strat.get("code") or "",
                "name": strat.get("name") or "", "item_paise": item_paise,
                "lots": lots, "base_lots": base_lots, "capital_inr": capital,
                "category": strat.get("category") or ""}
    def quote_for(customer_id, kind, strategy_id, lots):
        item = catalog_item(kind, strategy_id, lots)
        due = onboarding_due(customer_id)
        breakdown = catalog_mod.quote_breakdown(kind=kind, item_paise=item["item_paise"],
                                                onboarding_due=due)
        return item, breakdown
    def order_view(r):
        d = dict(r); d["params"] = _json_or(d.pop("params_json", "{}"), {})
        d["amount_paise"] = d["total_paise"]
        return sanitize_customer_value(d)
    def orders_for(customer_id):
        return [order_view(r) for r in db.all(
            "SELECT * FROM deployment_orders WHERE customer_id=? ORDER BY created_at DESC,id DESC",
            (customer_id,))]
    def request_view(r):
        return sanitize_customer_value(dict(r))
    def requests_for(customer_id):
        return [request_view(r) for r in db.all(
            "SELECT * FROM strategy_requests WHERE customer_id=? ORDER BY created_at DESC,id DESC",
            (customer_id,))]
    def phone_gate(row):
        if phone_state(row) in {"unverified", "pending"}:
            return JSONResponse({"error": "Verify your WhatsApp phone number before purchase",
                "phone_verification_required": True,
                "phone_verification_status": phone_state(row)}, status_code=403)
        return None

    @app.get("/health")
    def health(): return {"status": "ok", "service": "stratexa-api", "time": iso(now())}
    @app.get("/health/ready")
    def ready():
        db.one("SELECT 1")
        return {"status": "ready", "google_configured": bool(s.google_client_id),
                "razorpay_configured": s.razorpay_configured, "email_configured": s.email_configured,
                "private_data_available": reports.available()}

    def _validate_signup(email, username, phone_raw):
        phone = normalize_phone(phone_raw)
        if not phone: err(422, "A valid WhatsApp phone number is required to create an account")
        if username and not re.fullmatch(r"[A-Za-z0-9_.-]{3,80}", username): err(422, "Username must be 3-80 letters, numbers, dot, dash or underscore")
        if db.one("SELECT id FROM customers WHERE email=?", (email,)): err(409, "An account with this email already exists. Please sign in instead.")
        if username and db.one("SELECT id FROM customers WHERE lower(username)=lower(?)", (username,)): err(409, "That username is already taken")
        return phone
    @app.post("/auth/signup/otp/request")
    def signup_otp_request(body: SignupOtpRequestIn, request: Request):
        email = str(body.email).lower(); username = body.username.strip() or None
        _validate_signup(email, username, body.phone)
        if not s.email_configured: err(503, "Email OTP is not configured yet. Please continue with Google or contact hello@stratexa.in.")
        last = db.one("SELECT created_at FROM email_otps WHERE email=? AND purpose='signup' ORDER BY id DESC", (email,))
        if last:
            age = (now() - datetime.fromisoformat(last["created_at"].replace("Z", "+00:00"))).total_seconds()
            if age < 60: err(429, f"Please wait {int(60-age)} seconds before requesting another OTP")
        hour_ago = iso(now() - timedelta(hours=1))
        sent = db.one("SELECT COUNT(*) c FROM email_otps WHERE email=? AND purpose='signup' AND created_at>?", (email, hour_ago))["c"]
        if sent >= 5: err(429, "Too many OTP requests for this email. Try again in an hour.")
        code = f"{secrets.randbelow(1000000):06d}"
        db.execute("UPDATE email_otps SET consumed_at=? WHERE email=? AND purpose='signup' AND consumed_at IS NULL", (iso(now()), email))
        cur = db.execute("INSERT INTO email_otps(email,purpose,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)",
                         (email, "signup", hash_password(f"{email}:{code}"), iso(now()+timedelta(minutes=10)), iso(now())))
        try:
            status = email_svc.send(email, "Your Stratexa signup OTP",
                f"Your Stratexa verification code is {code}.\n\nIt expires in 10 minutes. "
                "If you did not request this, ignore this email.\n\n— Stratexa")
        except Exception:
            status = "send_failed"
        if status != "sent":
            db.execute("UPDATE email_otps SET consumed_at=? WHERE id=?", (iso(now()), cur.lastrowid))
            audit(email, "auth.signup_otp_failed", "customer", "", status)
            err(503, "We could not send the OTP email right now. Please try again in a few minutes or contact hello@stratexa.in.")
        audit(email, "auth.signup_otp_request", "customer", "", "sent")
        return {"status": "sent", "message": f"OTP sent to {email}. It expires in 10 minutes.",
                "expires_in_seconds": 600, "resend_after_seconds": 60}
    @app.post("/auth/signup/otp/verify")
    def signup_otp_verify(body: SignupOtpVerifyIn, response: Response):
        email = str(body.email).lower(); username = body.username.strip() or None
        phone = _validate_signup(email, username, body.phone)
        row = db.one("""SELECT * FROM email_otps WHERE email=? AND purpose='signup'
                        AND consumed_at IS NULL ORDER BY id DESC""", (email,))
        if not row: err(400, "No active OTP for this email. Please request a new code.")
        if row["expires_at"] <= iso(now()): err(400, "OTP expired. Please request a new code.")
        if row["attempts"] >= 5: err(429, "Too many incorrect attempts. Please request a new OTP.")
        if not verify_password(f"{email}:{body.code}", row["code_hash"]):
            db.execute("UPDATE email_otps SET attempts=attempts+1 WHERE id=?", (row["id"],))
            left = 4 - row["attempts"]
            err(400, f"Incorrect OTP. {left} attempt{'s' if left != 1 else ''} left." if left > 0 else "Incorrect OTP. Please request a new code.")
        with db.tx() as c:
            c.execute("UPDATE email_otps SET consumed_at=? WHERE id=? AND consumed_at IS NULL", (iso(now()), row["id"]))
            cur = c.execute("INSERT INTO customers(name,email,username,phone,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                            (body.name.strip(), email, username, phone, hash_password(body.password), iso(now()), iso(now())))
            cid = cur.lastrowid
        start_session(response, cid); audit(username or email, "auth.register_otp", "customer", cid)
        return {"customer": public_customer(db.one("SELECT * FROM customers WHERE id=?", (cid,)))}
    @app.post("/auth/register")
    def register(body: RegisterIn, response: Response):
        # Direct password signup is closed in production: email OTP required.
        if s.app_env == "production":
            err(410, "Please use email OTP signup: request a code, verify it, then set your password.")
        email = body.email.lower(); username = body.username.strip() or None
        phone = _validate_signup(email, username, body.phone)
        cur = db.execute("INSERT INTO customers(name,email,username,phone,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                         (body.name.strip(), email, username, phone, hash_password(body.password), iso(now()), iso(now())))
        start_session(response, cur.lastrowid); audit(username or email, "auth.register", "customer", cur.lastrowid)
        return {"customer": public_customer(db.one("SELECT * FROM customers WHERE id=?", (cur.lastrowid,)))}
    @app.post("/auth/login")
    def login(body: LoginIn, response: Response):
        ident=(body.identifier or body.username or (str(body.email) if body.email else "")).strip()
        if not ident: err(422, "Username or email required")
        row=db.one("SELECT * FROM customers WHERE lower(username)=lower(?) OR email=?",(ident,ident.lower()))
        if not row or not verify_password(body.password, row["password_hash"]): err(401, "Invalid username/email or password")
        start_session(response, row["id"]); audit(row["username"] or row["email"], "auth.login", "customer", row["id"])
        return {"customer": public_customer(row)}
    @app.post("/auth/google")
    async def google(body: GoogleIn, response: Response):
        if not s.google_client_id: err(503, "Google sign-in is not configured yet")
        try: data = await verify_google_id_token(s, body.credential)
        except Exception: err(401, "Google sign-in could not be verified")
        email, sub, name = data["email"].lower(), data["sub"], data.get("name", "")
        row = db.one("SELECT * FROM customers WHERE google_sub=? OR email=?", (sub, email))
        if row:
            db.execute("UPDATE customers SET google_sub=?,name=CASE WHEN name='' THEN ? ELSE name END,updated_at=? WHERE id=?",
                       (sub, name, iso(now()), row["id"])); cid = row["id"]
        else:
            cid = db.execute("INSERT INTO customers(name,email,google_sub,created_at,updated_at) VALUES(?,?,?,?,?)",
                             (name, email, sub, iso(now()), iso(now()))).lastrowid
        start_session(response, cid); audit(email, "auth.google", "customer", cid)
        return {"customer": public_customer(db.one("SELECT * FROM customers WHERE id=?", (cid,)))}
    @app.post("/auth/logout")
    def logout(request: Request, response: Response):
        token = request.cookies.get(s.session_cookie_name)
        if token: db.execute("DELETE FROM sessions WHERE token_hash=?", (token_hash(token),))
        response.delete_cookie(s.session_cookie_name, path="/")
        return {"status": "signed_out"}
    @app.get("/auth/me")
    def me(request: Request): return public_customer(current_customer(request))
    def _request_token(request: Request):
        token = request.cookies.get(s.session_cookie_name)
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "): token = auth[7:].strip()
        return token
    @app.post("/customer/profile/email")
    def update_profile_email(body: ProfileEmailIn, request: Request):
        row = current_customer(request); email = str(body.email).lower()
        if email.endswith("@customers.stratexa.in"):
            err(422, "Enter your real email address")
        other = db.one("SELECT id FROM customers WHERE email=? AND id<>?", (email, row["id"]))
        if other: err(409, "An account with this email already exists")
        db.execute("UPDATE customers SET email=?,updated_at=? WHERE id=?", (email, iso(now()), row["id"]))
        audit(row["username"] or row["email"], "customer.email_update", "customer", row["id"])
        fresh = db.one("SELECT * FROM customers WHERE id=?", (row["id"],))
        return {"status": "updated", "message": "Email saved. Reports, receipts and password resets will go to this address.",
                "profile": profile_for(fresh, assigned_strategies(row["id"])),
                "customer": public_customer(fresh)}
    @app.post("/auth/password/change")
    def change_password(body: PasswordChangeIn, request: Request):
        row = current_customer(request)
        if not verify_password(body.current_password, row["password_hash"]):
            err(401, "Current password is incorrect")
        if body.new_password == body.current_password:
            err(422, "New password must be different from the current password")
        token = _request_token(request)
        with db.tx() as c:
            c.execute("UPDATE customers SET password_hash=?,updated_at=? WHERE id=?",
                      (hash_password(body.new_password), iso(now()), row["id"]))
            # Keep this session signed in; revoke every other session.
            if token:
                c.execute("DELETE FROM sessions WHERE customer_id=? AND token_hash<>?",
                          (row["id"], token_hash(token)))
            else:
                c.execute("DELETE FROM sessions WHERE customer_id=?", (row["id"],))
        audit(row["username"] or row["email"], "auth.password_change", "customer", row["id"])
        return {"status": "password_updated",
                "message": "Password updated. Other devices have been signed out."}
    @app.get("/auth/sessions")
    def list_sessions(request: Request):
        row = current_customer(request); token = _request_token(request)
        rows = db.all("""SELECT id,created_at,expires_at,token_hash FROM sessions
                         WHERE customer_id=? AND expires_at>? ORDER BY created_at DESC""",
                      (row["id"], iso(now())))
        return {"sessions": [{"id": r["id"], "device": "Signed-in session",
                              "created_at": r["created_at"], "expires_at": r["expires_at"],
                              "current": bool(token) and hmac.compare_digest(r["token_hash"], token_hash(token))}
                             for r in rows]}
    @app.post("/auth/logout-all")
    def logout_all(request: Request, response: Response):
        row = current_customer(request)
        db.execute("DELETE FROM sessions WHERE customer_id=?", (row["id"],))
        response.delete_cookie(s.session_cookie_name, path="/")
        audit(row["username"] or row["email"], "auth.logout_all", "customer", row["id"])
        return {"status": "signed_out_everywhere"}
    @app.post("/auth/password-reset/request")
    def reset_request(body: ResetRequestIn):
        row = db.one("SELECT * FROM customers WHERE email=?", (body.email.lower(),))
        if row:
            token = new_token(); status = "pending_owner"
            if s.email_configured:
                try:
                    status = email_svc.send(row["email"], "Reset your Stratexa password",
                        f"Reset your password within 1 hour:\n{s.public_site_url}/login.html?reset_token={token}\n"
                        "If you did not request this, ignore this email.")
                except Exception: status = "send_failed"
            db.execute("""INSERT INTO password_resets(customer_id,token_hash,expires_at,created_at,delivery_status)
                          VALUES(?,?,?,?,?)""", (row["id"], token_hash(token), iso(now()+timedelta(hours=1)), iso(now()), status))
            audit(row["email"], "auth.reset_request", "customer", row["id"], status)
        return {"status": "ok", "message": "If an account exists, reset instructions will follow. "
                "If email delivery is not configured, contact hello@stratexa.in for an owner-issued code."}
    @app.post("/auth/password-reset/confirm")
    def reset_confirm(body: ResetConfirmIn):
        row = db.one("""SELECT * FROM password_resets WHERE token_hash=? AND used_at IS NULL AND expires_at>?""",
                     (token_hash(body.token), iso(now())))
        if not row: err(400, "Reset code is invalid or expired")
        with db.tx() as c:
            c.execute("UPDATE customers SET password_hash=?,updated_at=? WHERE id=?", (hash_password(body.password), iso(now()), row["customer_id"]))
            c.execute("UPDATE password_resets SET used_at=? WHERE id=?", (iso(now()), row["id"]))
            c.execute("DELETE FROM sessions WHERE customer_id=?", (row["customer_id"],))
        return {"status": "password_updated"}

    @app.get("/customer/entitlements")
    def my_entitlements(request: Request):
        row = current_customer(request); items = entitlements_for(row["id"])
        return {"entitlements": items, "unlocks": items}
    @app.get("/customer/payments")
    def my_payments(request: Request):
        row = current_customer(request)
        rows = db.all("SELECT id,strategy_id,purpose,amount_paise,currency,status,razorpay_order_id,razorpay_payment_id,created_at,captured_at FROM payments WHERE customer_id=? ORDER BY created_at DESC", (row["id"],))
        return {"payments": [dict(r) for r in rows]}
    @app.get("/customer/dashboard")
    def dashboard(request: Request):
        row=current_customer(request); ents=entitlements_for(row["id"]); assigned=assigned_strategies(row["id"])
        # Real recorded intraday points for dashboard sparklines (downsampled).
        _spark_by_minute={}
        for _x in assigned:
            _series=portal_intraday(row["id"], _x["strategy_key"], _x.get("session_date"))["series"]
            _step=max(1, len(_series)//40)
            _pts=_series[::_step]
            if _series and _pts[-1] is not _series[-1]: _pts.append(_series[-1])
            _x["intraday_spark"]=[{"time":q["time"],"mtm":q["mtm"]} for q in _pts]
            for _q in _series:
                if isinstance(_q.get("mtm"),(int,float)):
                    _spark_by_minute[_q["minute"]]=_spark_by_minute.get(_q["minute"],0)+_q["mtm"]
        _agg_spark=[{"minute":m,"time":f"{m//60:02d}:{m%60:02d}","mtm":_r2(v)}
                    for m,v in sorted(_spark_by_minute.items())]
        _step=max(1, len(_agg_spark)//40); _agg_spark=_agg_spark[::_step]
        payments=my_payments(request)["payments"]
        account=account_snapshot(row["id"]); sync=sync_state(row["id"])
        notifications=notifications_for(row["id"], limit=20)
        known=[x["pnl_inr"] for x in assigned if isinstance(x.get("pnl_inr"),(int,float))]
        snaps=[x.get("snapshot") or {} for x in assigned]
        def _sum(key, items=assigned):
            vals=[x.get(key) for x in items if isinstance(x.get(key),(int,float))]
            return _r2(sum(vals)) if vals else None
        live=[x for x in assigned if x["mode"]=="LIVE"]; paper=[x for x in assigned if x["mode"]!="LIVE"]
        sections={k:[x for x in assigned if x.get("section")==k] for k in ("subscribed","prebuilt","own")}
        def _section_summary(items):
            return {"count":len(items),
                    "live_count":sum(1 for x in items if x["mode"]=="LIVE"),
                    "paper_count":sum(1 for x in items if x["mode"]!="LIVE"),
                    "pnl_inr":_sum("pnl_inr",items),
                    "open_positions":_sum("open_positions",items),
                    "position_value_inr":_sum("position_value_inr",items)}
        def _is_archived(x):
            snap=x.get("snapshot") or {}
            return str(x.get("status","")).lower() in {"archived","inactive","closed","expired"} or bool(snap.get("archived"))
        def _is_shared(x):
            snap=x.get("snapshot") or {}
            return (str(x.get("status","")).lower()=="shared" or bool(snap.get("shared") or snap.get("is_shared"))
                    or str(snap.get("visibility","")).lower()=="shared"
                    or (isinstance(snap.get("shared_with_count"),(int,float)) and snap["shared_with_count"]>0))
        # Capital is account-level and shared by the customer's live strategies;
        # never sum it per strategy.
        capital=account.get("capital_inr")
        if capital is None:
            caps=[x["capital_inr"] for x in assigned if isinstance(x.get("capital_inr"),(int,float))]
            capital=max(caps) if caps else None
        total_pnl=_r2(sum(known)) if known else None
        as_of=max([x["snapshot_at"] for x in assigned if x.get("snapshot_at")],default=None)
        summary={
            "strategy_count":len(assigned),"live_count":len(live),"paper_count":len(paper),
            "archived_count":sum(1 for x in assigned if _is_archived(x)),
            "shared_count":sum(1 for x in assigned if _is_shared(x)),
            "sections":{k:_section_summary(v) for k,v in sections.items()},
            "today_pnl_inr":total_pnl,"known_pnl_inr":total_pnl,"known_pnl_count":len(known),
            "live_pnl_inr":_sum("pnl_inr",live),"paper_pnl_inr":_sum("pnl_inr",paper),
            "realised_inr":_sum("realised_inr"),"unrealised_inr":_sum("unrealised_inr"),
            "wins_today":_sum("wins_today"),"losses_today":_sum("losses_today"),
            "capital_inr":capital,
            "capital_source":account.get("capital_source"),
            "capital_as_of":account.get("as_of") or as_of,
            "margin_available_inr":account.get("margin_available_inr"),
            "margin_used_inr":account.get("margin_used_inr"),
            "peak_margin_inr":account.get("peak_margin_inr"),
            "account_available":account.get("available"),
            "account_error":account.get("error"),
            "broker_realised_today_inr":account.get("realised_pnl_today_inr"),
            "broker_unrealised_inr":account.get("unrealised_pnl_inr"),
            "brokerage_today_inr":account.get("brokerage_today_inr"),
            "pnl_pct":(_r2(100*total_pnl/capital) if total_pnl is not None and capital else None),
            "open_positions":_sum("open_positions"),
            "closed_positions":_sum("closed_positions_count"),
            "position_value_inr":_sum("position_value_inr"),
            "broker_open_positions":account.get("open_positions_count"),
            "broker_position_value_inr":account.get("position_value_inr"),
            "greeks":None,
            "greeks_reason":"Greeks are not provided by the strategy feed yet.",
            "as_of":as_of,"as_of_ist":as_of,
            "session_date":max([x["session_date"] for x in assigned if x.get("session_date")],default=None),
            "is_today":any(x.get("is_today") for x in assigned) if assigned else None,
            "execution_mode":("Live" if assigned and all(x["mode"]=="LIVE" for x in assigned) else "Paper" if assigned and all(x["mode"]!="LIVE" for x in assigned) else "Live + Paper" if assigned else "—"),
            "sync":sync,"intraday_spark":_agg_spark,
            "pnl_note":("Live sync from your strategy server." if sync.get("status")=="ok"
                        else "Showing the last synced snapshot; live sync is reconnecting."),
        }
        return {"customer":public_customer(row),"strategies":assigned,"sections":sections,
                "summary":summary,"aggregate":summary,"account":account,"sync":sync,
                "notifications":notifications,"alerts":notifications,
                "payments":payments,"unlocks":ents,
                "orders":orders_for(row["id"]),"strategy_requests":requests_for(row["id"]),
                "onboarding_due":onboarding_due(row["id"]),
                "reports":ents,"live":{"entitled_strategies":[e["strategy_id"] for e in ents],
                "assigned_strategies":[x["strategy_key"] for x in assigned],"endpoint":"/customer/live"},
                "profile":profile_for(row, assigned)}

    @app.get("/customer/profile")
    def customer_profile(request: Request):
        row=current_customer(request)
        return {"profile":profile_for(row, assigned_strategies(row["id"])),
                "customer":public_customer(row), "sync":sync_state(row["id"]),
                "account":account_snapshot(row["id"])}

    @app.get("/customer/notifications")
    def customer_notifications(request: Request, limit: int = 50):
        row=current_customer(request)
        items=notifications_for(row["id"], limit=max(1, min(limit, 200)))
        return {"notifications":items, "count":len(items), "sync":sync_state(row["id"])}

    @app.get("/customer/reports")
    def customer_reports(request: Request):
        row=current_customer(request); assigned=assigned_strategies(row["id"])
        backtests=[]; reports_list=[]
        for x in assigned:
            snap=x.get("snapshot") or {}
            for entry in snap.get("backtests") or []:
                backtests.append({**entry,"strategy_key":x["strategy_key"],"strategy_name":x["name"]})
            for entry in snap.get("reports") or []:
                if entry not in (snap.get("backtests") or []):
                    reports_list.append({**entry,"strategy_key":x["strategy_key"],"strategy_name":x["name"]})
        return sanitize_customer_value({
            "backtests":backtests,"reports":reports_list or backtests,
            "unlocks":entitlements_for(row["id"]),"payments":my_payments(request)["payments"],
            "orders":orders_for(row["id"]),"strategy_requests":requests_for(row["id"]),
            "sync":sync_state(row["id"])})

    @app.get("/customer/reports/download")
    def customer_report_download(request: Request, strategy_key: str, file_id: str):
        row=current_customer(request); x=assigned_strategy(row["id"], strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        snap=x.get("snapshot") or {}
        known_files={}
        for entry in (snap.get("backtests") or [])+(snap.get("reports") or []):
            for f in entry.get("files") or []:
                if f.get("file_id"): known_files[f["file_id"]]=f
        meta=known_files.get(file_id)
        if not meta: err(404,"Report file not found for this strategy")
        target=sync_target_for(row)
        if not target or not target.get("token"):
            err(503,"Report download sync is not configured for this account yet")
        try:
            content, media_type, disposition = portal_sync_mod.fetch_file(target, file_id)
        except Exception:
            err(502,"Report file could not be fetched from your strategy server; try again shortly")
        if len(content) > 25*1024*1024: err(502,"Report file is too large to download here")
        audit(row["username"] or row["email"],"customer.report_download","customer_strategy",strategy_key,meta.get("name",""))
        filename=re.sub(r"[^A-Za-z0-9._-]", "_", meta.get("name") or "stratexa-report")
        return Response(content=content, media_type=media_type,
                        headers={"Content-Disposition":f'attachment; filename="{filename}"'})

    @app.post("/customer/phone/start")
    def phone_start(body: PhoneStartIn, request: Request):
        row=current_customer(request); phone=normalize_phone(body.phone)
        if not phone: err(422,"Enter a valid WhatsApp phone number")
        if phone_state(row)=="verified" and not body.change_phone:
            # Never accidentally downgrade a verified account when the customer
            # re-opens/re-submits the form. Changing number is explicit.
            return {"status":"verified","phone":row["phone"],"phone_verified":True,
                    "phone_verification_required":False,
                    "message":"Phone already verified."}
        recent=db.one("SELECT COUNT(*) c FROM phone_verifications WHERE customer_id=? AND created_at>?",
                      (row["id"], iso(now()-timedelta(hours=1))))["c"]
        if recent>=3: err(429,"Too many verification codes requested. Try again in an hour.")
        code=f"{secrets.randbelow(1000000):06d}"
        db.execute("UPDATE customers SET phone=?,phone_verification_status='pending',updated_at=? WHERE id=?",
                   (phone,iso(now()),row["id"]))
        db.execute("""INSERT INTO phone_verifications(customer_id,phone,code_hash,expires_at,created_at,method)
                      VALUES(?,?,?,?,?,'whatsapp_manual')""",
                   (row["id"],phone,token_hash(code),iso(now()+timedelta(minutes=30)),iso(now())))
        audit(row["username"] or row["email"],"customer.phone_verification_start","customer",row["id"],"pending")
        text=f"Hi Stratexa, verify my phone {phone}. My verification code is {code}."
        from urllib.parse import quote
        return {"status":"pending","phone":phone,"phone_verified":False,"code":code,
                "expires_in_minutes":30,
                "whatsapp_url":"https://wa.me/919150087233?text="+quote(text),
                "message":"No OTP has been sent to you. Send this code to Stratexa on WhatsApp from the number above; verification stays pending until the Stratexa desk confirms it."}
    @app.get("/customer/phone/status")
    def phone_status(request: Request):
        row=current_customer(request); status=phone_state(row)
        return {"phone":row["phone"],"phone_verification_status":status,
                "phone_verified":status=="verified",
                "phone_verification_required":status in {"unverified","pending"}}
    @app.get("/admin/phone-verifications")
    def admin_phone_pending(request: Request, admin=Depends(require_admin)):
        rows=db.all("""SELECT c.id customer_id,c.name,c.email,c.username,c.phone,
                       v.id verification_id,v.expires_at,v.created_at,v.attempts
                       FROM customers c JOIN phone_verifications v ON v.customer_id=c.id
                       WHERE c.phone_verification_status='pending' AND v.confirmed_at IS NULL
                         AND v.rejected_at IS NULL AND v.expires_at>?
                         AND v.id=(SELECT MAX(v2.id) FROM phone_verifications v2
                                   WHERE v2.customer_id=c.id AND v2.confirmed_at IS NULL
                                     AND v2.rejected_at IS NULL)
                       ORDER BY v.created_at DESC LIMIT 100""",(iso(now()),))
        return {"pending":[dict(r) for r in rows]}
    @app.post("/admin/phone-verifications/confirm")
    def admin_phone_confirm(body: AdminPhoneConfirmIn, request: Request, admin=Depends(require_admin)):
        if body.customer_id: row=db.one("SELECT * FROM customers WHERE id=?",(body.customer_id,))
        elif body.customer_email: row=db.one("SELECT * FROM customers WHERE email=?",(str(body.customer_email).lower(),))
        else: err(422,"customer_id or customer_email required")
        if not row: err(404,"Customer not found")
        v=db.one("""SELECT * FROM phone_verifications WHERE customer_id=? AND confirmed_at IS NULL
                    AND rejected_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 1""",(row["id"],iso(now())))
        if not v: err(400,"No active verification code for this customer")
        if v["attempts"]>=5: err(429,"Too many incorrect attempts; ask the customer to request a new code")
        if not hmac.compare_digest(token_hash(body.code.strip()),v["code_hash"]):
            db.execute("UPDATE phone_verifications SET attempts=attempts+1 WHERE id=?",(v["id"],))
            err(400,"Verification code does not match")
        with db.tx() as c:
            c.execute("UPDATE phone_verifications SET confirmed_at=? WHERE id=?",(iso(now()),v["id"]))
            c.execute("""UPDATE customers SET phone=?,phone_verification_status='verified',
                         phone_verified_at=?,updated_at=? WHERE id=?""",(v["phone"],iso(now()),iso(now()),row["id"]))
        audit(str(admin["email"]),"admin.phone_verified","customer",row["id"],"whatsapp_manual")
        return {"status":"verified","customer":public_customer(db.one("SELECT * FROM customers WHERE id=?",(row["id"],)))}
    @app.post("/admin/phone-verifications/reject")
    def admin_phone_reject(body: AdminPhoneRejectIn, request: Request, admin=Depends(require_admin)):
        if body.customer_id: row=db.one("SELECT * FROM customers WHERE id=?",(body.customer_id,))
        elif body.customer_email: row=db.one("SELECT * FROM customers WHERE email=?",(str(body.customer_email).lower(),))
        else: err(422,"customer_id or customer_email required")
        if not row: err(404,"Customer not found")
        with db.tx() as c:
            c.execute("""UPDATE phone_verifications SET rejected_at=? WHERE customer_id=?
                         AND confirmed_at IS NULL AND rejected_at IS NULL""",(iso(now()),row["id"]))
            if phone_state(row)=="pending":
                c.execute("""UPDATE customers SET phone_verification_status='unverified',updated_at=?
                             WHERE id=?""",(iso(now()),row["id"]))
        audit(str(admin["email"]),"admin.phone_rejected","customer",row["id"],body.reason or "whatsapp_manual")
        return {"status":"rejected","customer":public_customer(db.one("SELECT * FROM customers WHERE id=?",(row["id"],)))}
    def persisted_notes(customer_id, strategy_key):
        rows=db.all("""SELECT id,customer_id,strategy_key,title,body,created_at,updated_at
                       FROM customer_strategy_notes WHERE customer_id=? AND strategy_key=?
                       ORDER BY created_at DESC,id DESC""",(customer_id,strategy_key))
        return [{**dict(r),"source":"user"} for r in rows]
    def combined_notes(customer_id, x):
        snap=x.get("snapshot") or {}; out=persisted_notes(customer_id,x["strategy_key"])
        for n in snap.get("notes") or []:
            if isinstance(n,dict):
                out.append({**n,"title":n.get("title",""),"body":n.get("body",n.get("text","")),
                            "source":n.get("source") or "snapshot"})
            elif isinstance(n,str):
                out.append({"title":"","body":n,"source":"snapshot"})
        return out
    def resolve_report(customer_id, x):
        snap=x.get("snapshot") or {}
        candidates=[x["strategy_key"],snap.get("report_strategy_id"),snap.get("report_id"),
                    snap.get("code"),snap.get("strategy_code"),snap.get("report_strategy_code")]
        for cand in candidates:
            if not cand: continue
            try: strat=reports.strategy(str(cand))
            except PrivateDataUnavailable: return None,False
            if strat: return strat,has_entitlement(customer_id,strat.get("id") or str(cand))
        return None,False
    def recorded_intraday(x, snap, entitled_strat):
        base = build_intraday(snap, entitled_strat)
        sid = (entitled_strat or {}).get("id") or x.get("strategy_key")
        if sid not in intraday_mod.KNOWN_STRATEGIES:
            return base
        today = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d")
        served = today
        points = intraday_mod.get_series(db, sid, today)
        if not points:
            latest = intraday_mod.latest_series_date(db, sid, today)
            if latest:
                points = intraday_mod.get_series(db, sid, latest); served = latest
        if not points:
            return base
        sources = sorted({pt["source"] for pt in points})
        label = ("Reconstructed from historical market prices, then live recorded minute MTM"
                 if "reconstructed" in sources and "recorded" in sources else
                 "Reconstructed from historical market prices · minute MTM"
                 if sources == ["reconstructed"] else
                 "Live recorded minute MTM (realised + unrealised)")
        return {**base, "available": True, "reason": None, "date": served,
                "is_today": served == today, "source_label": label,
                "series": [{"minute": pt["minute"], "time": pt["time"], "mtm": pt["mtm"],
                            "source": pt["source"]} for pt in points]}

    @app.get("/customer/strategies/{strategy_key}")
    def strategy_detail(strategy_key: str, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        snap=x.get("snapshot") or {}
        current_ym=datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m")
        basis=snap.get("basis") or snap.get("pnl_basis") or "Gross, before charges"
        cost_lab=build_cost_lab(snap)
        strat,entitled=resolve_report(row["id"],x)
        daily,daily_source=extract_snapshot_daily(snap)
        runs=len(snap["trades"]) if isinstance(snap.get("trades"),list) and snap["trades"] else None
        capital_for_stats=x.get("capital_inr") or _num(snap.get("capital_inr"))
        if daily:
            statistics=build_statistics(daily,basis=basis,capital=capital_for_stats,
                runs=runs,source=f"snapshot:{daily_source}",cost_lab=cost_lab,current_ym=current_ym,
                extra={"entitled":entitled,"report_locked":bool(strat and not entitled),
                       "report_strategy_id":strat.get("id") if strat else None,
                       "report_code":strat.get("code") if strat else None,
                       "unlock_price_inr":249 if strat and not entitled else None})
        elif strat and entitled:
            try: history=reports.history(strat["id"])
            except PrivateDataUnavailable: history=None
            report_daily=extract_report_daily(strat,history)
            if report_daily or strat.get("monthly_returns"):
                statistics=build_statistics(report_daily,basis=_clean_customer_str(str(strat.get("basis") or basis)),
                    capital=capital_for_stats,runs=runs,
                    monthly_override=strat.get("monthly_returns"),stats_override=strat.get("stats") or {},
                    source="entitled_report",cost_lab=cost_lab,current_ym=current_ym,
                    extra={"entitled":True,"report_locked":False,
                           "report_strategy_id":strat.get("id"),"report_code":strat.get("code")})
            else:
                statistics=unavailable_statistics(basis=basis,cost_lab=cost_lab,
                    reason="Your unlocked report history has not been imported to the backend yet.",
                    extra={"entitled":True,"report_strategy_id":strat.get("id"),"report_code":strat.get("code")})
        elif strat:
            statistics=locked_statistics(strat,current_ym=current_ym,basis=basis,cost_lab=cost_lab)
        else:
            statistics=unavailable_statistics(basis=basis,cost_lab=cost_lab,
                reason="No real daily P&L series is available for this strategy yet.")
        alerts=notifications_for(row["id"], limit=100)
        alerts=[a for a in alerts if a.get("strategy_key") in (None, strategy_key)]
        if not alerts:
            alerts=snap.get("alerts") or snap.get("notifications") or []
        reports_list=list(snap.get("reports") or [])
        if strat:
            reports_list.append({"strategy_id":strat.get("id"),"code":strat.get("code"),
                "name":_clean_customer_str(str(strat.get("name") or "")),"entitled":entitled,"locked":not entitled,
                "unlock_price_inr":None if entitled else 249,"source":"report_store"})
        candles=snap.get("candles") or []
        synced=snap.get("source")=="central_portal_sync"
        intraday=portal_intraday(row["id"], strategy_key, snap.get("session_date"))
        if not intraday["available"]:
            intraday=recorded_intraday(x, snap, strat if entitled else None)
        today=snap.get("today") or {}
        summary={
            "pnl_inr":x.get("pnl_inr"),"pnl_label":x.get("pnl_label"),
            "realised_inr":snap.get("realised_inr"),"unrealised_inr":snap.get("unrealised_inr"),
            "wins_today":today.get("wins"),"losses_today":today.get("losses"),
            "open_positions":snap.get("open_positions"),
            "closed_positions":snap.get("closed_positions_count"),
            "position_value_inr":snap.get("position_value_inr"),
            "capital":snap.get("capital") or {},
            "capital_inr":x.get("capital_inr"),
            "margin_available_inr":snap.get("margin_available_inr"),
            "margin_used_inr":snap.get("margin_used_inr"),
            "spot":snap.get("spot"),"status":snap.get("status") or x.get("status"),
            "session_date":snap.get("session_date"),"is_today":snap.get("is_today"),
            "as_of":snap.get("as_of"),"as_of_ist":snap.get("as_of"),
            "greeks":None,"greeks_reason":snap.get("greeks_reason") or "Greeks are not provided by the strategy feed yet.",
            "sync":sync_state(row["id"]),
        }
        return sanitize_customer_value({
                "strategy":x,"description":x.get("description") or snap.get("description") or "",
                "summary":summary,"capital":summary["capital"],
                "metrics":snap.get("metrics") or {
                    "today_pnl_inr":x.get("pnl_inr"),"realised_inr":snap.get("realised_inr"),
                    "unrealised_inr":snap.get("unrealised_inr"),
                    "open_positions":snap.get("open_positions"),
                    "position_value_inr":snap.get("position_value_inr"),
                    "capital_inr":x.get("capital_inr"),
                    "margin_available_inr":snap.get("margin_available_inr")},
                "positions":snap.get("positions") or [],
                "closed_positions":snap.get("closed_positions") or [],
                "orders":snap.get("orders") or [],"alerts":alerts,"notifications":alerts,
                "notes":combined_notes(row["id"],x),"greeks":snap.get("greeks"),
                "greeks_reason":summary["greeks_reason"],
                "history":snap.get("history") or snap.get("trades") or [],
                "trades":snap.get("trades") or [],
                "daily_pnl":snap.get("daily_pnl") or [],
                "reports":reports_list,"backtests":snap.get("backtests") or reports_list,
                "backtest_quota":snap.get("backtest_quota"),
                "statistics":statistics,
                "intraday":intraday,
                "payoff":build_payoff(snap),
                "candles":candles,
                "position_drawers":snap.get("position_drawers") or ({"candles":candles} if candles else {}),
                "settings":{"current":x.get("settings") or {},"editable":bool(x["settings_enabled"]),
                            "schema":x["settings_schema"],"status":x.get("settings_status"),
                            "write_back":snap.get("settings_write_back") or ("central_sync" if x["settings_enabled"] else "unavailable"),
                            "reason":snap.get("settings_reason")},
                "config_public":snap.get("config_public") or {},
                "square_off":{"available":bool(sync_target_for(row)),"per_strategy":True,
                              "requires_confirmation":True},
                "data_status":"synced" if synced else ("snapshot" if snap else "sync_pending"),
                "sync":sync_state(row["id"]),
                "message":None if snap else "Sync is being set up for this strategy; data appears here once the first sync completes."})
    @app.post("/customer/strategies/{strategy_key}/notes",status_code=201)
    def add_strategy_note(strategy_key: str, body: NoteIn, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        title,note_body=body.title.strip(),body.body.strip()
        if not title and not note_body: err(422,"Note title or body is required")
        ts=iso(now())
        cur=db.execute("""INSERT INTO customer_strategy_notes(customer_id,strategy_key,title,body,created_at,updated_at)
                          VALUES(?,?,?,?,?,?)""",(row["id"],strategy_key,title,note_body,ts,ts))
        audit(row["username"] or row["email"],"customer.note_add","customer_strategy",strategy_key,str(cur.lastrowid))
        note={"id":cur.lastrowid,"customer_id":row["id"],"strategy_key":strategy_key,
              "title":title,"body":note_body,"created_at":ts,"updated_at":ts,"source":"user"}
        return {"status":"created","note":note,"notes":combined_notes(row["id"],x)}
    @app.delete("/customer/strategies/{strategy_key}/notes/{note_id}")
    def delete_strategy_note(strategy_key: str, note_id: int, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        cur=db.execute("DELETE FROM customer_strategy_notes WHERE id=? AND customer_id=? AND strategy_key=?",
                       (note_id,row["id"],strategy_key))
        if not cur.rowcount: err(404,"Note not found")
        audit(row["username"] or row["email"],"customer.note_delete","customer_strategy",strategy_key,str(note_id))
        return {"status":"deleted","id":note_id,"notes":combined_notes(row["id"],x)}
    @app.get("/customer/strategies/{strategy_key}/settings")
    def strategy_settings(strategy_key: str, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        snap=x.get("snapshot") or {}
        editable=bool(x["settings_enabled"])
        return {"strategy_key":strategy_key,"schema":x["settings_schema"],"settings":x["settings"],
                "current":x["settings"],"editable":editable,
                "settings_status":x.get("settings_status"),
                "write_back":snap.get("settings_write_back") or ("central_sync" if editable else "unavailable"),
                "message":("Changes are validated, audited and written to your strategy config; "
                           "an open position keeps its entry parameters." if editable else
                           snap.get("settings_reason") or
                           "Settings for this strategy are managed by Stratexa on the server.")}
    @app.post("/customer/strategies/{strategy_key}/settings")
    def update_strategy_settings(strategy_key: str, body: SettingsUpdateIn, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        if not x["settings_enabled"]:
            snap=x.get("snapshot") or {}
            return JSONResponse({"status":"unavailable","strategy_key":strategy_key,
                "message":snap.get("settings_reason") or
                          "Editable settings are not provided for this strategy; Stratexa manages them on the server."},
                status_code=409)
        if not body.confirm: err(400,"Settings confirmation required")
        schema={f.get("key"):f for f in x["settings_schema"] if isinstance(f,dict) and f.get("key")}
        unknown=set(body.settings)-set(schema)
        if unknown: err(422,f"Unknown settings: {', '.join(sorted(unknown))}")
        cleaned=dict(x["settings"])
        for key,val in body.settings.items():
            f=schema[key]; typ=f.get("type","text")
            if typ=="number":
                if isinstance(val,bool) or not isinstance(val,(int,float)): err(422,f"{key} must be a number")
                if f.get("min") is not None and val<f["min"]: err(422,f"{key} is below the allowed minimum")
                if f.get("max") is not None and val>f["max"]: err(422,f"{key} is above the allowed maximum")
            elif typ=="boolean":
                if not isinstance(val,bool): err(422,f"{key} must be true or false")
            elif typ=="select":
                if val not in (f.get("options") or []): err(422,f"{key} is not an allowed option")
            elif typ=="time":
                if not isinstance(val,str) or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d",val): err(422,f"{key} must be HH:MM")
            else:
                if not isinstance(val,str) or len(val)>200: err(422,f"{key} must be short text")
            cleaned[key]=val
        audit(row["username"] or row["email"],"customer.settings_update","customer_strategy",strategy_key,
              ",".join(sorted(body.settings.keys())))
        target=sync_target_for(row)
        if target and target.get("token"):
            try:
                status_code, data = portal_sync_mod.post_action(
                    target, "/api/central-sync/settings",
                    {"strategy_key":strategy_key,"settings":body.settings})
            except Exception:
                status_code, data = 502, {}
            if status_code==200 and data.get("status")=="synced":
                merged={**cleaned, **(data.get("settings") or {})}
                db.execute("""UPDATE customer_strategies SET settings_json=?,settings_status='synced',updated_at=?
                              WHERE customer_id=? AND strategy_key=?""",
                           (json.dumps(merged),iso(now()),row["id"],strategy_key))
                return {"status":"synced","strategy_key":strategy_key,"settings":merged,
                        "message":data.get("message") or "Settings saved to your strategy config."}
            if status_code==409:
                return JSONResponse({"status":"unavailable","strategy_key":strategy_key,
                    "message":data.get("message") or "Settings write-back is not available for this account yet."},
                    status_code=409)
            if status_code==422:
                err(422, data.get("detail") or "Settings were rejected by the strategy config")
        db.execute("""UPDATE customer_strategies SET settings_json=?,settings_status='pending_portal_sync',updated_at=?
                      WHERE customer_id=? AND strategy_key=?""",
                   (json.dumps(cleaned),iso(now()),row["id"],strategy_key))
        return {"status":"pending_portal_sync","strategy_key":strategy_key,"settings":cleaned,
                "message":"Settings saved, validated and audited. Stratexa will sync them to the bot; no live change has been made yet."}
    @app.post("/customer/square-off")
    def square_off(body: SquareOffIn, request: Request):
        row=current_customer(request)
        if not body.confirm: err(400,"Square-off confirmation required")
        assigned=assigned_strategies(row["id"])
        if body.strategy_key: assigned=[x for x in assigned if x["strategy_key"]==body.strategy_key]
        if not assigned: err(404,"No assigned strategy found for this account")
        audit(row["username"] or row["email"],"customer.square_off_request","customer",row["id"],
              body.strategy_key or "all")
        target=sync_target_for(row)
        if not target or not target.get("token"):
            return JSONResponse({"status":"unavailable",
                "message":"Square-off sync is not configured for this account yet. "
                          "Contact Stratexa support to square off; this request has been audited.",
                "strategies":[x["strategy_key"] for x in assigned]},status_code=409)
        try:
            status_code, data = portal_sync_mod.post_action(
                target, "/api/central-sync/square-off", {"strategy_key":body.strategy_key})
        except Exception:
            status_code, data = 502, {}
        audit(row["username"] or row["email"],"customer.square_off_proxy","customer",row["id"],
              f"http={status_code} requested={data.get('requested')}")
        if status_code==200:
            return JSONResponse({"status":data.get("status"),"requested":data.get("requested") or [],
                "skipped_no_position":data.get("skipped_no_position") or [],
                "message":data.get("message"),
                "strategies":[x["strategy_key"] for x in assigned]},status_code=200)
        return JSONResponse({"status":"sync_error",
            "message":"Square-off could not be confirmed with your strategy server. "
                      "Check positions and contact Stratexa support if needed.",
            "strategies":[x["strategy_key"] for x in assigned]},status_code=502)
    @app.get("/public/intraday/{strategy_id}")
    async def public_intraday(strategy_id: str, date: str | None = None):
        if strategy_id not in intraday_mod.KNOWN_STRATEGIES:
            err(404, "Unknown strategy")
        today = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d")
        want = date or today
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", want):
            err(422, "date must be YYYY-MM-DD")
        # Opportunistically record the current feed minute so the curve keeps
        # growing even between recorder ticks / right after a restart.
        if want == today:
            try:
                data, _meta = await live_feed.get()
                if data:
                    intraday_mod.store_points(db, intraday_mod.parse_feed_points(data), source="recorded")
            except Exception:
                pass
        points = intraday_mod.get_series(db, strategy_id, want)
        served_date = want
        if not points and not date:
            # Outside market hours / before first point: serve latest recorded session.
            latest = intraday_mod.latest_series_date(db, strategy_id, today)
            if latest and latest != want:
                points = intraday_mod.get_series(db, strategy_id, latest)
                served_date = latest
        sources = sorted({pt["source"] for pt in points})
        return {"strategy_id": strategy_id, "date": served_date, "today": today,
                "is_today": served_date == today, "points": points,
                "point_count": len(points), "sources": sources,
                "basis": "Minute MTM (realised + unrealised), gross before charges",
                "source_label": ("Reconstructed from historical market prices, then live recorded minute MTM"
                                 if "reconstructed" in sources and "recorded" in sources else
                                 "Reconstructed from historical market prices · minute MTM"
                                 if sources == ["reconstructed"] else
                                 "Live recorded minute MTM (realised + unrealised)")}

    @app.get("/customer/live")
    async def customer_live(request: Request):
        row = current_customer(request); ids = [e["strategy_id"] for e in entitlements_for(row["id"])]
        if not ids: return {"status": "no_entitlements", "strategies": {}, "message": "No live strategies are entitled to this account yet."}
        data, meta = await live_feed.get()
        if data is None: return JSONResponse({"status": "unavailable", "strategies": {}, **meta}, status_code=503)
        return {**meta, **filter_live_for_strategies(data, ids)}

    @app.get("/public/strategies/{strategy_id}/current-trades")
    @app.get("/customer/strategies/{strategy_id}/current-trades")
    async def current_trades(strategy_id: str, request: Request):
        """Full current/last-session legs, public (Ganapathy 2026-12-30).
        Historical legs/reports stay ₹249. Raw legs come from loopback only;
        spot/order/broker/logic are stripped by parse_current_trades."""
        if strategy_id not in intraday_mod.KNOWN_STRATEGIES:
            err(404, "Unknown strategy")
        try:
            cache = getattr(app.state, "internal_feed_cache", None)
            if cache and time.time() - cache[0] < 5:
                data = cache[1]
            else:
                async with httpx.AsyncClient(timeout=8) as c:
                    r = await c.get(s.internal_feed_url, headers={"Accept": "application/json"})
                if r.status_code != 200: raise RuntimeError(f"internal feed HTTP {r.status_code}")
                data = r.json(); app.state.internal_feed_cache = (time.time(), data)
        except Exception:
            return JSONResponse({"error": "Current trades are temporarily unavailable",
                                 "strategy_id": strategy_id, "legs": []}, status_code=503)
        out = parse_current_trades(data, strategy_id)
        if out is None:
            return JSONResponse({"error": "Strategy not in current feed",
                                 "strategy_id": strategy_id, "legs": []}, status_code=503)
        return JSONResponse(out, headers={"Cache-Control": "no-store"})

    @app.post("/payments/unlock-order")
    async def unlock_order(body: UnlockOrderIn, request: Request):
        row = current_customer(request)
        gate = phone_gate(row)
        if gate: return gate
        if body.amount_paise != s.unlock_amount_paise: err(400, "Unlock amount must be ₹249")
        if has_entitlement(row["id"], body.strategy_id): return {"status": "already_unlocked", "strategy_id": body.strategy_id}
        if not s.razorpay_configured: err(503, "Razorpay checkout is not configured yet")
        receipt = f"unlock_{row['id']}_{secrets.token_hex(6)}"
        cur = db.execute("""INSERT INTO payments(customer_id,strategy_id,purpose,amount_paise,status,receipt,created_at,updated_at)
                            VALUES(?,?,'unlock',?,'created',?,?,?)""",
                         (row["id"], body.strategy_id, s.unlock_amount_paise, receipt, iso(now()), iso(now())))
        try:
            order = await RazorpayClient(s).create_order(s.unlock_amount_paise, receipt,
                {"customer_id": str(row["id"]), "strategy_id": body.strategy_id, "purpose": "unlock"})
        except Exception:
            db.execute("UPDATE payments SET status='order_failed',updated_at=? WHERE id=?", (iso(now()), cur.lastrowid))
            err(502, "Could not create Razorpay order")
        db.execute("UPDATE payments SET razorpay_order_id=?,updated_at=? WHERE id=?", (order["id"], iso(now()), cur.lastrowid))
        return {"order_id": order["id"], "razorpay_order_id": order["id"], "key_id": s.razorpay_key_id,
                "amount_paise": s.unlock_amount_paise, "currency": "INR", "strategy_id": body.strategy_id}
    def mark_order_paid(order_id, payment_id, actor):
        """paid -> provisioning (desk-assisted deployment). Idempotent."""
        order = db.one("SELECT * FROM deployment_orders WHERE id=?", (order_id,))
        if not order: return None
        if order["status"] in {"paid", "provisioning", "deployed"}:
            return order
        with db.tx() as c:
            c.execute("""UPDATE deployment_orders SET status='provisioning',payment_id=?,
                         paid_at=?,updated_at=? WHERE id=?""",
                      (payment_id, iso(now()), iso(now()), order_id))
        cust = db.one("SELECT name,email,username,phone FROM customers WHERE id=?",
                      (order["customer_id"],))
        status = notify_desk(
            f"Stratexa paid order #{order_id}: {order['strategy_name']} — provisioning",
            f"Order #{order_id} ({order['kind']}) paid and awaiting desk provisioning.\n"
            f"Strategy: {order['strategy_name']} ({order['strategy_id']}) lots={order['lots']}\n"
            f"Amount: ₹{order['total_paise']/100:,.2f} (item ₹{order['item_paise']/100:,.2f} + "
            f"onboarding ₹{order['onboarding_paise']/100:,.2f} + Pro Care ₹{order['pro_care_paise']/100:,.2f}); "
            f"recurring ₹{order['recurring_paise']/100:,.2f}/month\n"
            f"Broker: {order['broker'] or '-'} · Capital: {order['capital_inr'] or '-'} · "
            f"Params: {order['params_json']}\n"
            f"Customer: {(cust['name'] if cust else '')} {(cust['email'] if cust else '')} "
            f"{(cust['phone'] if cust else '')}\n"
            "Next: provision VPS/static IP, link strategy to dashboard, then mark deployed.")
        db.execute("UPDATE deployment_orders SET notification_status=? WHERE id=?",
                   (status, order_id))
        audit(actor, "order.paid_provisioning", "deployment_order", order_id, order["strategy_id"])
        return db.one("SELECT * FROM deployment_orders WHERE id=?", (order_id,))
    def record_captured_payment(customer_id, strategy_id, payment_id, order_id, amount, actor,
                                purpose="unlock", deployment_order_id=None):
        existing = db.one("SELECT * FROM payments WHERE razorpay_payment_id=?", (payment_id,))
        if existing:
            if (existing["customer_id"] != customer_id or existing["strategy_id"] != strategy_id
                    or existing["purpose"] != purpose):
                err(409, "This payment has already been used for another account, strategy or purpose")
            pid = existing["id"]
            if existing["status"] != "captured":
                db.execute("UPDATE payments SET status='captured',captured_at=?,updated_at=? WHERE id=?",
                           (iso(now()), iso(now()), pid))
            deployment_order_id = deployment_order_id or existing["deployment_order_id"]
        else:
            local = db.one("SELECT * FROM payments WHERE razorpay_order_id=?", (order_id,)) if order_id else None
            if local:
                if (local["customer_id"] != customer_id or local["strategy_id"] != strategy_id
                        or local["purpose"] != purpose):
                    err(409, "Order does not belong to this account, strategy or purpose")
                if int(local["amount_paise"]) != int(amount):
                    err(409, "Paid amount does not match the server-side order amount")
                pid = local["id"]
                db.execute("""UPDATE payments SET razorpay_payment_id=?,status='captured',
                              captured_at=?,updated_at=? WHERE id=?""",
                           (payment_id, iso(now()), iso(now()), pid))
                deployment_order_id = deployment_order_id or local["deployment_order_id"]
            else:
                if purpose != "unlock":
                    # Subscription/setup payments must match a server-created
                    # order row so amount + breakdown are server-priced.
                    err(409, "No server-side order matches this payment")
                pid = db.execute("""INSERT INTO payments(customer_id,strategy_id,purpose,amount_paise,status,razorpay_order_id,razorpay_payment_id,created_at,updated_at,captured_at)
                                    VALUES(?,?,'unlock',?,'captured',?,?,?,?,?)""",
                                 (customer_id, strategy_id, amount, order_id, payment_id,
                                  iso(now()), iso(now()), iso(now()))).lastrowid
        kind = {"unlock": "history_unlock"}.get(purpose)
        if kind is None and deployment_order_id:
            order = db.one("SELECT kind FROM deployment_orders WHERE id=?", (deployment_order_id,))
            kind = ORDER_ENTITLEMENT_KINDS.get(order["kind"]) if order else None
        if kind:
            grant_entitlement(customer_id, strategy_id, pid, actor, kind=kind)
        if deployment_order_id:
            mark_order_paid(deployment_order_id, pid, actor)
        audit(actor, "payment.captured", "payment", pid, f"{purpose}:{strategy_id}")
        return pid
    @app.post("/payments/unlock-verify")
    async def unlock_verify(body: UnlockVerifyIn, request: Request):
        row = current_customer(request)
        if has_entitlement(row["id"], body.strategy_id):
            return {"status": "unlocked", "strategy_id": body.strategy_id, "already_unlocked": True}
        if not s.razorpay_configured: err(503, "Payment verification is not configured yet; unlock remains pending owner confirmation")
        if body.razorpay_order_id and body.razorpay_signature:
            expected = hmac_sha256_hex(s.razorpay_key_secret, f"{body.razorpay_order_id}|{body.razorpay_payment_id}".encode())
            if not hmac.compare_digest(expected, body.razorpay_signature): err(400, "Razorpay checkout signature is invalid")
        try: payment = await RazorpayClient(s).fetch_payment(body.razorpay_payment_id)
        except Exception: err(502, "Could not verify payment with Razorpay")
        notes = payment.get("notes") or {}
        paid = int(payment.get("amount", 0))
        order_id_pre = body.razorpay_order_id or payment.get("order_id")
        local = db.one("SELECT * FROM payments WHERE razorpay_order_id=?",
                       (order_id_pre,)) if order_id_pre else None
        # Grandfather in-flight ₹99 orders created before the ₹249 change:
        # only when a matching server order row for ₹99 exists.
        legacy_ok = paid == 9900 and local is not None and int(local["amount_paise"]) == 9900 \
            and local["customer_id"] == row["id"] and local["strategy_id"] == body.strategy_id
        if payment.get("status") != "captured" or payment.get("currency") != "INR" \
                or (paid != s.unlock_amount_paise and not legacy_ok):
            err(402, "Payment is not a captured ₹249 unlock payment")
        if notes.get("customer_id") and str(notes["customer_id"]) != str(row["id"]): err(409, "Payment belongs to another account")
        if notes.get("strategy_id") and notes["strategy_id"] != body.strategy_id: err(409, "Payment belongs to another strategy")
        if notes.get("purpose") and notes["purpose"] != "unlock": err(409, "Payment is not a history-unlock payment")
        order_id = body.razorpay_order_id or payment.get("order_id")
        pid = record_captured_payment(row["id"], body.strategy_id, body.razorpay_payment_id, order_id, paid, row["email"])
        return {"status": "unlocked", "strategy_id": body.strategy_id, "payment_id": pid}
    @app.post("/webhooks/razorpay")
    async def razorpay_webhook(request: Request):
        raw = await request.body()
        if not s.razorpay_webhook_secret: err(503, "Razorpay webhook is not configured")
        signature = request.headers.get("x-razorpay-signature", "")
        if not hmac.compare_digest(hmac_sha256_hex(s.razorpay_webhook_secret, raw), signature): err(400, "Invalid webhook signature")
        try: payload = json.loads(raw)
        except Exception: err(400, "Invalid webhook payload")
        event_id = request.headers.get("x-razorpay-event-id") or hashlib.sha256(raw).hexdigest()
        if db.one("SELECT id FROM webhook_events WHERE provider='razorpay' AND event_id=?", (event_id,)):
            return {"status": "duplicate_ignored"}
        db.execute("INSERT INTO webhook_events(provider,event_id,event_type,payload_hash,processed_at) VALUES('razorpay',?,?,?,?)",
                   (event_id, payload.get("event"), hashlib.sha256(raw).hexdigest(), iso(now())))
        if payload.get("event") == "payment.captured":
            entity = (((payload.get("payload") or {}).get("payment") or {}).get("entity") or {})
            notes = entity.get("notes") or {}; order_id = entity.get("order_id")
            local = db.one("SELECT * FROM payments WHERE razorpay_order_id=?", (order_id,)) if order_id else None
            amount = int(entity.get("amount", 0))
            if local:
                # Server-created order row is authoritative for purpose,
                # customer, strategy and amount (unlock, subscription, setup).
                if amount == int(local["amount_paise"]) and entity.get("currency", "INR") == "INR":
                    record_captured_payment(local["customer_id"], local["strategy_id"], entity["id"],
                                            order_id, amount, "razorpay-webhook",
                                            purpose=local["purpose"],
                                            deployment_order_id=local["deployment_order_id"])
            else:
                # Legacy unlock payments created before local order rows.
                customer_id = int(notes["customer_id"]) if str(notes.get("customer_id", "")).isdigit() else None
                strategy_id = notes.get("strategy_id")
                if (customer_id and strategy_id and amount == s.unlock_amount_paise
                        and notes.get("purpose", "unlock") == "unlock"):
                    record_captured_payment(customer_id, strategy_id, entity["id"], order_id,
                                            amount, "razorpay-webhook")
        return {"status": "ok"}

    @app.get("/public/prebuilt-catalog")
    def prebuilt_catalog():
        return {"prebuilt": catalog_mod.PREBUILT_CATALOG,
                "pricing": {"setup_paise": catalog_mod.PREBUILT_SETUP_PAISE,
                            "onboarding_paise": catalog_mod.ONBOARDING_PAISE,
                            "pro_care_paise": catalog_mod.PRO_CARE_PAISE,
                            "first_month_paise": (catalog_mod.PREBUILT_SETUP_PAISE
                                                  + catalog_mod.ONBOARDING_PAISE
                                                  + catalog_mod.PRO_CARE_PAISE),
                            "recurring_paise": catalog_mod.PRO_CARE_PAISE,
                            "currency": "INR"},
                "note": "One-time setup + ₹999 onboarding (once per customer) + "
                        "₹1,499/month Pro Care (VPS, static IP & maintenance). "
                        "Provisioning is desk-assisted after payment."}

    @app.get("/customer/orders")
    def my_orders(request: Request):
        row = current_customer(request)
        return {"orders": orders_for(row["id"]),
                "onboarding_due": onboarding_due(row["id"]),
                "phone_verification_status": phone_state(row),
                "phone_verification_required": phone_state(row) in {"unverified", "pending"}}
    @app.post("/customer/orders/quote")
    def order_quote(body: OrderQuoteIn, request: Request):
        row = current_customer(request)
        item, breakdown = quote_for(row["id"], body.kind, body.strategy_id, body.lots)
        existing = db.one("""SELECT id,status FROM deployment_orders WHERE customer_id=?
                             AND kind=? AND strategy_id=?
                             AND status IN ('paid','provisioning','deployed')
                             ORDER BY id DESC LIMIT 1""",
                          (row["id"], body.kind, item["strategy_id"]))
        return {"item": item, "breakdown": breakdown,
                "phone_verification_status": phone_state(row),
                "phone_verification_required": phone_state(row) in {"unverified", "pending"},
                "existing_order": dict(existing) if existing else None,
                "provisioning_note": "After payment, provisioning is desk-assisted: "
                                     "VPS/static IP setup, broker linking and dashboard "
                                     "activation. Status is tracked here and in Reports."}
    @app.post("/customer/orders", status_code=201)
    async def create_order(body: OrderCreateIn, request: Request):
        row = current_customer(request)
        gate = phone_gate(row)
        if gate: return gate
        if not body.confirm: err(400, "Order confirmation required")
        # Never accept broker credentials through order params.
        params = {k: v for k, v in (body.params or {}).items()
                  if not re.search(r"password|secret|token|api[_-]?key|credential|pin", str(k), re.I)}
        item, breakdown = quote_for(row["id"], body.kind, body.strategy_id, body.lots)
        existing = db.one("""SELECT id,status FROM deployment_orders WHERE customer_id=?
                             AND kind=? AND strategy_id=?
                             AND status IN ('paid','provisioning','deployed')
                             ORDER BY id DESC LIMIT 1""",
                          (row["id"], body.kind, item["strategy_id"]))
        if existing:
            return JSONResponse({"error": "This strategy is already subscribed / being provisioned "
                                          "for your account",
                                 "existing_order": dict(existing)}, status_code=409)
        capital = body.capital_inr if body.capital_inr is not None else item["capital_inr"]
        with db.tx() as c:
            c.execute("""UPDATE deployment_orders SET status='cancelled',updated_at=?
                         WHERE customer_id=? AND kind=? AND strategy_id=?
                         AND status IN ('created','awaiting_payment')""",
                      (iso(now()), row["id"], body.kind, item["strategy_id"]))
            cur = c.execute("""INSERT INTO deployment_orders(customer_id,kind,strategy_id,
                strategy_code,strategy_name,lots,capital_inr,broker,params_json,item_paise,
                onboarding_paise,pro_care_paise,total_paise,recurring_paise,status,
                created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'created',?,?)""",
                (row["id"], body.kind, item["strategy_id"], item["code"], item["name"],
                 item["lots"], capital, body.broker.strip()[:80], json.dumps(params)[:2000],
                 breakdown["item_paise"], breakdown["onboarding_paise"],
                 breakdown["pro_care_paise"], breakdown["total_paise"],
                 breakdown["recurring_paise"], iso(now()), iso(now())))
            order_row_id = cur.lastrowid
        audit(row["username"] or row["email"], "order.created", "deployment_order",
              order_row_id, f"{body.kind}:{item['strategy_id']}")
        if not s.razorpay_configured:
            db.execute("""UPDATE deployment_orders SET status='awaiting_payment',
                          status_note='Online checkout is not configured yet; the Stratexa desk will confirm payment steps on WhatsApp.',updated_at=?
                          WHERE id=?""", (iso(now()), order_row_id))
            status = notify_desk(
                f"Stratexa order #{order_row_id} awaiting payment setup: {item['name']}",
                f"Customer {row['name']} {row['email']} {row['phone'] or ''} created order "
                f"#{order_row_id} ({body.kind}, {item['name']}, ₹{breakdown['total_paise']/100:,.2f}) "
                "but Razorpay checkout is not configured on the backend.")
            db.execute("UPDATE deployment_orders SET notification_status=? WHERE id=?",
                       (status, order_row_id))
            return JSONResponse({"error": "Online checkout is not configured yet. Your order "
                                          "request is saved — the Stratexa desk will confirm "
                                          "payment steps on WhatsApp.",
                                 "deployment_order_id": order_row_id,
                                 "order": order_view(db.one(
                                     "SELECT * FROM deployment_orders WHERE id=?", (order_row_id,))),
                                 "breakdown": breakdown}, status_code=503)
        receipt = f"order_{order_row_id}_{secrets.token_hex(6)}"
        purpose = ORDER_PURPOSES[body.kind]
        pay = db.execute("""INSERT INTO payments(customer_id,strategy_id,purpose,amount_paise,
                            status,receipt,deployment_order_id,breakdown_json,created_at,updated_at)
                            VALUES(?,?,?,?, 'created',?,?,?,?,?)""",
                         (row["id"], item["strategy_id"], purpose, breakdown["total_paise"],
                          receipt, order_row_id, json.dumps(breakdown), iso(now()), iso(now())))
        try:
            rz_order = await RazorpayClient(s).create_order(
                breakdown["total_paise"], receipt,
                {"customer_id": str(row["id"]), "strategy_id": item["strategy_id"],
                 "purpose": purpose, "deployment_order_id": str(order_row_id)})
        except Exception:
            db.execute("UPDATE payments SET status='order_failed',updated_at=? WHERE id=?",
                       (iso(now()), pay.lastrowid))
            db.execute("""UPDATE deployment_orders SET status='awaiting_payment',
                          status_note='Checkout could not be started; retry or contact the desk.',
                          updated_at=? WHERE id=?""", (iso(now()), order_row_id))
            err(502, "Could not create Razorpay order. Your order request is saved; "
                     "retry checkout or contact Stratexa on WhatsApp.")
        with db.tx() as c:
            c.execute("UPDATE payments SET razorpay_order_id=?,updated_at=? WHERE id=?",
                      (rz_order["id"], iso(now()), pay.lastrowid))
            c.execute("UPDATE deployment_orders SET razorpay_order_id=?,payment_id=?,updated_at=? WHERE id=?",
                      (rz_order["id"], pay.lastrowid, iso(now()), order_row_id))
        return {"deployment_order_id": order_row_id, "order_id": rz_order["id"],
                "razorpay_order_id": rz_order["id"], "key_id": s.razorpay_key_id,
                "amount_paise": breakdown["total_paise"], "currency": "INR",
                "breakdown": breakdown, "item": item,
                "order": order_view(db.one("SELECT * FROM deployment_orders WHERE id=?",
                                           (order_row_id,)))}
    @app.post("/customer/orders/verify")
    async def verify_order(body: OrderVerifyIn, request: Request):
        row = current_customer(request)
        order = db.one("SELECT * FROM deployment_orders WHERE id=? AND customer_id=?",
                       (body.deployment_order_id, row["id"]))
        if not order: err(404, "Order not found for this account")
        if order["status"] in {"paid", "provisioning", "deployed"}:
            return {"status": order["status"], "order": order_view(order),
                    "already_paid": True}
        if not s.razorpay_configured:
            err(503, "Payment verification is not configured yet; provisioning remains "
                     "pending desk confirmation")
        if body.razorpay_order_id and body.razorpay_signature:
            expected = hmac_sha256_hex(s.razorpay_key_secret,
                                       f"{body.razorpay_order_id}|{body.razorpay_payment_id}".encode())
            if not hmac.compare_digest(expected, body.razorpay_signature):
                err(400, "Razorpay checkout signature is invalid")
        try:
            payment = await RazorpayClient(s).fetch_payment(body.razorpay_payment_id)
        except Exception:
            err(502, "Could not verify payment with Razorpay")
        notes = payment.get("notes") or {}
        purpose = ORDER_PURPOSES[order["kind"]]
        if (payment.get("status") != "captured"
                or int(payment.get("amount", 0)) != int(order["total_paise"])
                or payment.get("currency") != "INR"):
            err(402, "Payment is not a captured payment for this order amount")
        if notes.get("customer_id") and str(notes["customer_id"]) != str(row["id"]):
            err(409, "Payment belongs to another account")
        if notes.get("purpose") and notes["purpose"] != purpose:
            err(409, "Payment belongs to another purpose")
        if (notes.get("deployment_order_id")
                and str(notes["deployment_order_id"]) != str(order["id"])):
            err(409, "Payment belongs to another order")
        rz_order_id = body.razorpay_order_id or payment.get("order_id") or order["razorpay_order_id"]
        pid = record_captured_payment(row["id"], order["strategy_id"], body.razorpay_payment_id,
                                      rz_order_id, int(order["total_paise"]), row["email"],
                                      purpose=purpose, deployment_order_id=order["id"])
        fresh = db.one("SELECT * FROM deployment_orders WHERE id=?", (order["id"],))
        return {"status": fresh["status"], "payment_id": pid, "order": order_view(fresh),
                "message": "Payment verified. Provisioning is desk-assisted — VPS/static IP, "
                           "broker linking and dashboard activation. Track status in Reports."}

    @app.post("/customer/strategy-requests", status_code=201)
    def create_strategy_request(body: StrategyRequestIn, request: Request):
        row = current_customer(request)
        if not body.consent_nda:
            err(422, "Please confirm consent / NDA so Stratexa can review your rules")
        email = (body.contact_email or row["email"] or "").strip().lower()
        if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            err(422, "Enter a valid contact email")
        phone = normalize_phone(body.contact_phone) if body.contact_phone else (row["phone"] or "")
        if body.contact_phone and not phone:
            err(422, "Enter a valid WhatsApp phone number")
        cur = db.execute("""INSERT INTO strategy_requests(customer_id,kind,strategy_name,rules,
            underlying,timeframe,entry_rules,exit_rules,stop_loss,target,max_loss,capital_inr,
            broker,contact_name,contact_email,contact_phone,consent_nda,status,created_at,updated_at)
            VALUES(?,'custom',?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,'new',?,?)""",
            (row["id"], body.strategy_name.strip(), body.rules.strip(), body.underlying.strip(),
             body.timeframe.strip(), body.entry_rules.strip(), body.exit_rules.strip(),
             body.stop_loss.strip(), body.target.strip(), body.max_loss.strip(),
             body.capital_inr, body.broker.strip(),
             (body.contact_name or row["name"] or "").strip(), email, phone or "",
             iso(now()), iso(now())))
        req_id = cur.lastrowid
        status = notify_desk(
            f"Stratexa custom strategy request #{req_id}: {body.strategy_name.strip()}",
            f"Request #{req_id} from {row['name']} {row['email']} {phone or ''}\n"
            f"Underlying: {body.underlying} · Timeframe: {body.timeframe} · "
            f"Capital: {body.capital_inr or '-'} · Broker: {body.broker or '-'}\n"
            f"Rules: {body.rules.strip()[:2000]}\nEntry: {body.entry_rules.strip()[:1000]}\n"
            f"Exit: {body.exit_rules.strip()[:1000]}\nSL: {body.stop_loss} · "
            f"Target: {body.target} · Max loss: {body.max_loss}\n"
            "Consent/NDA confirmed by customer. Reply with consultation + fixed quote.")
        db.execute("UPDATE strategy_requests SET notification_status=? WHERE id=?",
                   (status, req_id))
        audit(row["username"] or row["email"], "strategy_request.created",
              "strategy_request", req_id, body.strategy_name.strip()[:120])
        return {"status": "new", "request_id": req_id,
                "request": request_view(db.one("SELECT * FROM strategy_requests WHERE id=?",
                                               (req_id,))),
                "message": "Request received. The Stratexa desk will review your rules and "
                           "reply with a consultation time and fixed quote. Track status "
                           "under Create / Custom and Reports."}
    @app.get("/customer/strategy-requests")
    def my_strategy_requests(request: Request):
        row = current_customer(request)
        return {"requests": requests_for(row["id"])}

    @app.get("/reports/{strategy_id}/monthly")
    def monthly_report(strategy_id: str, request: Request):
        try: strat = reports.strategy(strategy_id)
        except PrivateDataUnavailable:
            return JSONResponse({"status": "private_data_unavailable", "entitled": False,
                "monthly_returns": [], "error": "Report history has not been imported to the backend yet"},
                status_code=503)
        if not strat: err(404, "Strategy not found")
        customer = optional_customer(request)
        entitled = bool(customer and has_entitlement(customer["id"], strat["id"]))
        current_ym = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m")
        rows = strat.get("monthly_returns") or []
        visible = rows if entitled else [r for r in rows if r.get("ym") == current_ym]
        locked_yms = [] if entitled else sorted(r["ym"] for r in rows if r.get("ym") and r["ym"] != current_ym)
        return strip_report_logic_keys({"strategy_id": strat["id"], "code": strat.get("code"), "entitled": entitled,
                "current_month": current_ym, "monthly_returns": visible,
                "locked_months": locked_yms, "locked_months_count": len(locked_yms),
                "monthly_years": sorted({r["ym"][:4] for r in rows if r.get("ym")})})
    @app.get("/reports/{strategy_id}")
    def full_report(strategy_id: str, request: Request):
        row = current_customer(request)
        try: strat = reports.strategy(strategy_id)
        except PrivateDataUnavailable:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "Report history has not been imported to the backend yet"}, status_code=503)
        if not strat: err(404, "Strategy not found")
        if not has_entitlement(row["id"], strat["id"]): err(403, "Unlock this strategy history to access the full report")
        history = reports.history(strat["id"])
        if history is None:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "Full report history has not been imported to the backend yet"}, status_code=503)
        stats = strat.get("stats") or {}
        rows = strat.get("monthly_returns") or []
        worst_month = min(rows, key=lambda r: r.get("pnl", 0), default=None)
        # Recovery time: longest peak-to-recovery span on the equity curve.
        recovery = None
        curve = [float(pt[1]) for pt in (strat.get("equity_curve") or []) if len(pt) > 1]
        if len(curve) > 1:
            peak, peak_i, worst_span = curve[0], 0, 0
            for i, v in enumerate(curve):
                if v >= peak:
                    worst_span = max(worst_span, i - peak_i); peak, peak_i = v, i
            recovery = max(worst_span, len(curve) - 1 - peak_i)
        risk_detail = {
            "worst_day": stats.get("worst_day"), "best_day": stats.get("best_day"),
            "worst_month": worst_month, "max_dd": stats.get("max_dd"),
            "max_dd_pct": stats.get("max_dd_pct"),
            "max_consec_losses": stats.get("max_consec_losses"),
            "max_consec_wins": stats.get("max_consec_wins"),
            "recovery_sessions": recovery,
        }
        return strip_report_logic_keys(
            {"strategy": {k: strat.get(k) for k in ("id", "code", "name", "stats", "monthly_returns",
                        "recent_sessions", "equity_curve", "drawdown_curve")},
             "risk_detail": risk_detail, "history": history})
    @app.get("/reports/{strategy_id}/files/{kind}")
    def report_file(strategy_id: str, kind: str, request: Request):
        row = current_customer(request)
        if kind not in {"pdf", "csv", "trades"}: err(404, "Unknown report file type")
        try: strat = reports.strategy(strategy_id)
        except PrivateDataUnavailable:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "Report files have not been imported to the backend yet"}, status_code=503)
        if not strat: err(404, "Strategy not found")
        if not has_entitlement(row["id"], strat["id"]): err(403, "Unlock this strategy history to download its report files")
        media = "application/pdf" if kind == "pdf" else "text/csv"
        # Serve the latest valid daily PDF/CSV (synced into the private
        # reports dir by sync_latest_reports.py). Files failing validation
        # (spot/internal-broker CSV columns, bad or spot/Fyers-bearing PDF)
        # are skipped for the newest older valid file, else the generated
        # day-level interim report -- a spot-bearing file is never served.
        download = reports.report_download(strat["id"], kind)
        if download is None:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "This report is not available yet. Please contact "
                         "hello@stratexa.in and we will send it to you."},
                status_code=503)
        body, filename, source, updated_at = download
        audit(row["email"], f"report.download.{source}", "strategy", strat["id"],
              f"{kind}:{filename}")
        headers = {"Content-Disposition":
                   'attachment; filename="' + filename.replace('"', "") + '"',
                   "X-Stratexa-Report-Source": source}
        if updated_at is not None:
            from email.utils import format_datetime
            headers["Last-Modified"] = format_datetime(
                updated_at.astimezone(timezone.utc), usegmt=True)
            headers["X-Stratexa-Report-Updated-At"] = updated_at.isoformat(timespec="seconds")
        return Response(content=body, media_type=media, headers=headers)

    @app.post("/leads", status_code=201)
    def create_lead(body: LeadIn):
        if body.website: return {"status": "received"}  # honeypot: accept silently, store nothing
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", str(body.email)): err(422, "Valid email required")
        cur = db.execute("""INSERT INTO leads(name,email,phone,strategy_interest,message,source,created_at)
                            VALUES(?,?,?,?,?,?,?)""", (body.name.strip(), str(body.email).lower(), body.phone.strip(),
                            body.strategy_interest.strip(), body.message.strip(), body.source.strip(), iso(now())))
        status = "stored"
        if s.email_configured and s.leads_email:
            try: status = email_svc.send(s.leads_email, f"Stratexa consultation lead: {body.name}",
                    f"Name: {body.name}\nEmail: {body.email}\nPhone: {body.phone}\nInterest: {body.strategy_interest}\n\n{body.message}")
            except Exception: status = "notification_failed"
        db.execute("UPDATE leads SET notification_status=? WHERE id=?", (status, cur.lastrowid))
        return {"status": "received", "lead_id": cur.lastrowid, "notification_status": status}

    @app.get("/admin/portal-sync")
    def admin_portal_sync(request: Request, admin=Depends(require_admin)):
        out=[]
        for username, target in app.state.portal_sync_targets.items():
            row=db.one("SELECT id,username FROM customers WHERE lower(username)=lower(?)",(username,))
            out.append({"username":username,"configured":bool(target.get("token")),
                        "customer_id":row["id"] if row else None,
                        "sync":sync_state(row["id"]) if row else {"status":"not_provisioned"}})
        return {"targets":out,"market_open":portal_sync_mod.market_open()}
    @app.post("/admin/portal-sync/run")
    def admin_portal_sync_run(request: Request, admin=Depends(require_admin)):
        results=[portal_sync_mod.sync_customer(db, username, target)
                 for username, target in app.state.portal_sync_targets.items()]
        audit(str(admin["email"]),"admin.portal_sync_run","portal_sync","",str(results)[:400])
        return {"results":results}
    @app.get("/admin/customers")
    def admin_customers(request: Request, admin=Depends(require_admin)):
        return {"customers": [public_customer(r) for r in db.all("SELECT * FROM customers ORDER BY created_at DESC")]}
    @app.post("/admin/customers")
    def admin_create_customer(body: AdminCustomerIn, request: Request, admin=Depends(require_admin)):
        username=body.username.strip()
        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,80}",username): err(422,"Invalid username")
        email=str(body.email).lower() if body.email else f"{username.lower()}@customers.stratexa.in"
        row=db.one("SELECT * FROM customers WHERE lower(username)=lower(?) OR email=?",(username,email))
        if row:
            cid=row["id"]; db.execute("UPDATE customers SET name=?,username=?,email=?,password_hash=?,updated_at=? WHERE id=?",
                (body.name.strip(),username,email,hash_password(body.password),iso(now()),cid))
            db.execute("DELETE FROM sessions WHERE customer_id=?",(cid,))
        else:
            cid=db.execute("INSERT INTO customers(name,email,username,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                (body.name.strip(),email,username,hash_password(body.password),iso(now()),iso(now()))).lastrowid
        with db.tx() as c:
            c.execute("DELETE FROM customer_strategies WHERE customer_id=?",(cid,))
            for x in body.strategies:
                section=x.section.lower() if x.section.lower() in {"subscribed","prebuilt","own"} else "subscribed"
                c.execute("""INSERT INTO customer_strategies(customer_id,strategy_key,name,mode,portal_url,description,sort_order,
                    section,broker,capital_inr,status,settings_enabled,settings_schema_json,settings_json,snapshot_json,created_at,updated_at)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",(cid,x.strategy_key,x.name,x.mode.upper(),x.portal_url,x.description,x.sort_order,
                    section,x.broker,x.capital_inr,x.status,1 if x.settings_enabled else 0,
                    json.dumps(x.settings_schema),json.dumps(x.settings),json.dumps(x.snapshot),iso(now()),iso(now())))
        audit(str(admin["email"]),"admin.customer_provision","customer",cid,username)
        return {"status":"provisioned","customer":public_customer(db.one("SELECT * FROM customers WHERE id=?",(cid,))),
                "strategies":assigned_strategies(cid)}
    @app.post("/admin/customers/password")
    def admin_set_password(body: AdminPasswordIn, request: Request, admin=Depends(require_admin)):
        row=db.one("SELECT * FROM customers WHERE lower(username)=lower(?)",(body.username.strip(),))
        if not row: err(404,"Customer not found")
        db.execute("UPDATE customers SET password_hash=?,updated_at=? WHERE id=?",(hash_password(body.password),iso(now()),row["id"]))
        db.execute("DELETE FROM sessions WHERE customer_id=?",(row["id"],))
        audit(str(admin["email"]),"admin.customer_password_reset","customer",row["id"],body.username)
        return {"status":"password_updated","username":row["username"]}
    @app.post("/admin/entitlements")
    def admin_grant(body: EntitlementIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.customer_email).lower(),))
        if not row: err(404, "Customer not found")
        grant_entitlement(row["id"], body.strategy_id, None, "admin"); audit(str(admin["email"]), "admin.grant", "customer", row["id"], body.strategy_id)
        return {"status": "granted", "customer_email": row["email"], "strategy_id": body.strategy_id}
    @app.delete("/admin/entitlements")
    def admin_revoke(body: EntitlementIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.customer_email).lower(),))
        if not row: err(404, "Customer not found")
        db.execute("UPDATE entitlements SET revoked_at=? WHERE customer_id=? AND strategy_id=? AND kind=?",
                   (iso(now()), row["id"], body.strategy_id, body.kind))
        audit(str(admin["email"]), "admin.revoke", "customer", row["id"], body.strategy_id)
        return {"status": "revoked"}
    @app.post("/admin/payments/confirm")
    def admin_confirm(body: AdminConfirmIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.customer_email).lower(),))
        if not row: err(404, "Customer not found")
        pid = record_captured_payment(row["id"], body.strategy_id, body.razorpay_payment_id, None, body.amount_paise, "admin-confirmation")
        return {"status": "unlocked", "payment_id": pid, "strategy_id": body.strategy_id}
    @app.get("/admin/leads")
    def admin_leads(request: Request, admin=Depends(require_admin)):
        return {"leads": [dict(r) for r in db.all("SELECT * FROM leads ORDER BY created_at DESC LIMIT 200")]}
    @app.get("/admin/orders")
    def admin_orders(request: Request, admin=Depends(require_admin)):
        rows = db.all("""SELECT o.*,c.email customer_email,c.username customer_username,
                         c.name customer_name,c.phone customer_phone
                         FROM deployment_orders o JOIN customers c ON c.id=o.customer_id
                         ORDER BY o.created_at DESC,o.id DESC LIMIT 200""")
        return {"orders": [order_view(r) for r in rows]}
    @app.patch("/admin/orders/{order_id}")
    def admin_patch_order(order_id: int, body: AdminOrderPatchIn, request: Request,
                          admin=Depends(require_admin)):
        if body.status not in ORDER_STATUSES: err(422, "Unknown order status")
        order = db.one("SELECT * FROM deployment_orders WHERE id=?", (order_id,))
        if not order: err(404, "Order not found")
        db.execute("""UPDATE deployment_orders SET status=?,status_note=?,updated_at=?
                      WHERE id=?""", (body.status, body.note.strip(), iso(now()), order_id))
        audit(str(admin["email"]), "admin.order_status", "deployment_order", order_id,
              body.status)
        return {"order": order_view(db.one("SELECT * FROM deployment_orders WHERE id=?",
                                           (order_id,)))}
    @app.get("/admin/strategy-requests")
    def admin_strategy_requests(request: Request, admin=Depends(require_admin)):
        rows = db.all("""SELECT r.*,c.email customer_email,c.username customer_username
                         FROM strategy_requests r JOIN customers c ON c.id=r.customer_id
                         ORDER BY r.created_at DESC,r.id DESC LIMIT 200""")
        return {"requests": [request_view(r) for r in rows]}
    @app.patch("/admin/strategy-requests/{request_id}")
    def admin_patch_strategy_request(request_id: int, body: AdminRequestPatchIn,
                                     request: Request, admin=Depends(require_admin)):
        if body.status not in REQUEST_STATUSES: err(422, "Unknown request status")
        if not db.one("SELECT id FROM strategy_requests WHERE id=?", (request_id,)):
            err(404, "Strategy request not found")
        db.execute("""UPDATE strategy_requests SET status=?,admin_note=?,updated_at=?
                      WHERE id=?""", (body.status, body.note.strip(), iso(now()), request_id))
        audit(str(admin["email"]), "admin.strategy_request_status", "strategy_request",
              request_id, body.status)
        return {"request": request_view(db.one(
            "SELECT * FROM strategy_requests WHERE id=?", (request_id,)))}
    @app.post("/admin/password-reset-code")
    def admin_reset_code(body: ResetRequestIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.email).lower(),))
        if not row: err(404, "Customer not found")
        token = new_token()
        db.execute("""INSERT INTO password_resets(customer_id,token_hash,expires_at,created_at,delivery_status)
                      VALUES(?,?,?,?, 'owner_whatsapp')""", (row["id"], token_hash(token), iso(now()+timedelta(hours=1)), iso(now())))
        audit(str(admin["email"]), "admin.reset_code", "customer", row["id"])
        return {"reset_token": token, "expires_in_minutes": 60,
                "delivery": "Send this one-time code to the customer through WhatsApp; never log it."}
    return app

app = create_app()
