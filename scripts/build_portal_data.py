#!/usr/bin/env python3
"""Build sanitized portal JSON datasets directly from STRATEXA backtest CSVs.

Outputs (private-data lockdown):
  - $STRATEXA_PRIVATE_DATA_DIR/portal_summary.json   FULL summary (all monthly
    rows, equity/DD curves) — OVH-private only, served entitled via backend API
  - $STRATEXA_PRIVATE_DATA_DIR/portal_history/<key>.json  full ledger, private
  - public/portal_summary.json         REDACTED public summary only: metadata,
    marketing aggregates, current IST month, latest-3-session free sample.
    Never write full monthly history/curves/history into public/ again.

Zero third-party broker branding, zero internal trailing-stop math/thresholds, zero spot in/out.
Intraday MTM was not recorded in report CSVs. After building, run
scripts/reconstruct_mtm.py on OVH to fill recent-session mtm_series from
Fyers historical 1-minute option prices (labelled as reconstructed).
"""

from __future__ import annotations

import csv
import json
import os
import sys
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

WORKSPACE = Path(os.getenv("STRATEXA_WORKSPACE", "/home/ubuntu/STRATEXA"))
WEBSITE = Path(os.getenv("STRATEXA_WEBSITE", str(WORKSPACE / "Website")))
# Source report CSVs are private inputs; keep them out of the public tree.
REPORTS = Path(os.getenv("STRATEXA_REPORTS_DIR", str(WORKSPACE / "private" / "reports")))
BACKTESTS = WORKSPACE / "Backtests"
PUBLIC = WEBSITE / "public"
PRIVATE_OUT = Path(os.getenv("STRATEXA_PRIVATE_DATA_DIR", "/var/lib/stratexa-api/private"))
HISTORY_OUT = PRIVATE_OUT / "portal_history"
sys.path.insert(0, str(Path(__file__).resolve().parent))
from private_data_guard import redact_summary  # noqa: E402

# ---------------------------------------------------------------------------
# Strategy Registry — Pricing strictly ₹1,000 to ₹2,500 / mo derived from:
#   1) Complexity (Low / Medium / High)
#   2) Lot Size (1–4 lots)
#   3) Historical Max Drawdown % (stability / risk-adjusted edge)
# ---------------------------------------------------------------------------
STRATEGY_CONFIGS: list[dict[str, Any]] = [
    {
        "id": "strat_2",
        "code": "APEX",
        "name": "Bank Nifty Intraday Scalper",
        "category": "core",
        "style": "short",
        "type": "Non-Directional Credit",
        "underlying": "BANKNIFTY",
        "expiry_type": "Monthly",
        "capital_inr": 500000,
        "capital_label": "₹5,00,000",
        "unit_qty": 30,
        "base_lots": 1,
        "complexity": "High",
        "complexity_score": 3,
        "featured": True,
        "tagline": "Institutional monthly hedged credit engine with minimal drawdown profile.",
        "csv": REPORTS / "Stratexa_BankNifty_Intraday_Scalper_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy2_BankNifty_Hedged_Strangle_3Year/results/strategy2_3year_1500pt_hedge.csv",
        "daily_reason_col": "exit_reason",
        "daily_pnl_guard": True,
        "pdf_file": "Stratexa_SX02_BankNifty_Intraday_Scalper_Report_Card.pdf",
        "csv_file": "Stratexa_BankNifty_Intraday_Scalper_Trades.csv",
        "monthly_license": 2500,
    },
    {
        "id": "strat_7",
        "code": "PULSE",
        "name": "Sensex Intraday Scalper",
        "category": "core",
        "style": "short",
        "type": "Non-Directional Credit",
        "underlying": "SENSEX",
        "expiry_type": "Weekly",
        "capital_inr": 350000,
        "capital_label": "₹3,50,000",
        "unit_qty": 20,
        "base_lots": 1,
        "complexity": "High",
        "complexity_score": 3,
        "featured": True,
        "tagline": "High-efficiency weekly hedged credit desk engineered for controlled tail risk.",
        "csv": REPORTS / "Stratexa_Sensex_Intraday_Scalper_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy6_Sensex_Hedged_Strangle_3Year/results/sensex_hedged_strangle_01pct_daily_summary.csv",
        "daily_reason_col": "exit_reason",
        "pdf_file": "Stratexa_SX07_Sensex_Intraday_Scalper_Report_Card.pdf",
        "csv_file": "Stratexa_Sensex_Intraday_Scalper_Trades.csv",
        "monthly_license": 2250,
    },
    {
        "id": "strat_3",
        "code": "RANGER",
        "name": "Nifty Range Breakout",
        "category": "core",
        "style": "short",
        "type": "Directional Breakout",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 200000,
        "capital_label": "₹2,00,000",
        "unit_qty": 65,
        "base_lots": 3,
        "complexity": "High",
        "complexity_score": 3,
        "featured": True,
        "tagline": "Multi-lot adaptive breakout engine designed for directional trend capture.",
        "csv": REPORTS / "Stratexa_Nifty_Range_Breakout_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy3_Nifty_Range_Breakout_3Year/results/strategy3_3year_dynamic_sl.csv",
        "daily_reason_col": "exit_reason",
        "daily_pnl_guard": True,
        "pdf_file": "Stratexa_SX03_Nifty_Range_Breakout_Report_Card.pdf",
        "csv_file": "Stratexa_Nifty_Range_Breakout_Trades.csv",
        "monthly_license": 2500,
    },
    {
        "id": "strat_7b",
        "code": "CALM",
        "name": "Sensex Adaptive Scalper",
        "category": "core",
        "style": "short",
        "type": "Non-Directional Credit",
        "underlying": "SENSEX",
        "expiry_type": "Weekly",
        "capital_inr": 350000,
        "capital_label": "₹3,50,000",
        "unit_qty": 20,
        "base_lots": 1,
        "complexity": "High",
        "complexity_score": 3,
        "featured": False,
        "tagline": "Calmer weekly adjustment cadence with high historical session win rate.",
        "csv": REPORTS / "Stratexa_Sensex_Adaptive_Scalper_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy6_Sensex_Hedged_Strangle_3Year/results/sensex_hedged_strangle_03pct_daily_summary.csv",
        "daily_reason_col": "exit_reason",
        "pdf_file": "Stratexa_SX08_Sensex_Adaptive_Scalper_Report_Card.pdf",
        "csv_file": "Stratexa_Sensex_Adaptive_Scalper_Trades.csv",
        "monthly_license": 2250,
    },
    {
        "id": "strat_6",
        "code": "STEADY",
        "name": "Low-Vol Intraday Straddle",
        "category": "core",
        "style": "short",
        "type": "Delta-Neutral Straddle",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 175000,
        "capital_label": "₹1,75,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Low",
        "complexity_score": 1,
        "featured": True,
        "tagline": "Systematic post-open delta-neutral desk tuned for tighter drawdown bands.",
        "csv": REPORTS / "Stratexa_Low_Vol_1000_Straddle_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy5_Sandip_Institutional_Straddles_3Year/results/sandip_1000_straddle_3year_daily_summary.csv",
        "daily_reason_col": "ce_reason",
        "pdf_file": "Stratexa_SX06_1000_LowVol_Straddle_Report_Card.pdf",
        "csv_file": "Stratexa_Low_Vol_1000_Straddle_Trades.csv",
        "monthly_license": 1500,
    },
    {
        "id": "strat_5",
        "code": "DAWN",
        "name": "Institutional Morning Straddle",
        "category": "core",
        "style": "short",
        "type": "Delta-Neutral Straddle",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 175000,
        "capital_label": "₹1,75,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Low",
        "complexity_score": 1,
        "featured": False,
        "tagline": "Classic opening-bell delta-neutral short straddle with dynamic risk defense.",
        "csv": REPORTS / "Stratexa_Institutional_0930_Straddle_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy5_Sandip_Institutional_Straddles_3Year/results/sandip_0930_straddle_3year_daily_summary.csv",
        "daily_reason_col": "ce_reason",
        "pdf_file": "Stratexa_SX05_0920_Institutional_Straddle_Report_Card.pdf",
        "csv_file": "Stratexa_Institutional_0930_Straddle_Trades.csv",
        "monthly_license": 1000,
    },
    {
        "id": "strat_1",
        "code": "SCALP",
        "name": "Nifty Intraday Scalper",
        "category": "core",
        "style": "short",
        "type": "Non-Directional Credit",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 125000,
        "capital_label": "₹1,25,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "High",
        "complexity_score": 3,
        "featured": False,
        "tagline": "Compact capital hedged weekly credit engine with tested-leg adjustment rolls.",
        "csv": REPORTS / "Stratexa_Nifty_Intraday_Scalper_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy1_Nifty_Hedged_Strangle_3Year/results/Stratexa_SX01_TestedRoll_Daywise_Summary.csv",
        "daily_reason_col": "Exit Reason",
        "pdf_file": "Stratexa_SX01_Nifty_Intraday_Scalper_Report_Card.pdf",
        "csv_file": "Stratexa_Nifty_Intraday_Scalper_Trades.csv",
        "monthly_license": 1500,
    },
    {
        "id": "strat_9",
        "code": "CREST",
        "name": "Systematic Call-Only Sell",
        "category": "core",
        "style": "short",
        "type": "Directional Credit",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 250000,
        "capital_label": "₹2,50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Low",
        "complexity_score": 1,
        "featured": False,
        "tagline": "Focused single-side systematic call credit desk for range-to-soft sessions.",
        "csv": REPORTS / "Stratexa_Systematic_Call_Sell_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy8_Systematic_Call_Sell_3Year/results/call_sell_baseline_daily_summary.csv",
        "daily_reason_col": "exit_reason",
        "pdf_file": "Stratexa_SX10_Systematic_Call_Sell_Report_Card.pdf",
        "csv_file": "Stratexa_Systematic_Call_Sell_Trades.csv",
        "monthly_license": 1250,
    },
    {
        "id": "strat_11",
        "code": "VECTOR-S",
        "name": "Nifty AI Tactical (Selling)",
        "category": "core",
        "style": "short",
        "type": "Adaptive Credit",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 150000,
        "capital_label": "₹1,50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "High",
        "complexity_score": 3,
        "featured": False,
        "tagline": "Selective regime-filtered credit engine executing only on qualified setups.",
        "csv": REPORTS / "Stratexa_AI_Tactical_Selling_Trades.csv",
        "daily_summary": None,
        "pdf_file": "Stratexa_3Year_Verified_Portfolio_Report.pdf",
        "csv_file": "Stratexa_AI_Tactical_Selling_Trades.csv",
        "monthly_license": 1750,
    },
    {
        "id": "strat_10",
        "code": "VECTOR-B",
        "name": "Nifty AI Tactical (Buying)",
        "category": "core",
        "style": "buy",
        "type": "Adaptive Momentum",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 50000,
        "capital_label": "₹50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "High",
        "complexity_score": 3,
        "featured": False,
        "tagline": "Low-capital directional momentum engine with selective regime activation.",
        "csv": REPORTS / "Stratexa_AI_Tactical_Buying_Trades.csv",
        "daily_summary": None,
        "pdf_file": "Stratexa_3Year_Verified_Portfolio_Report.pdf",
        "csv_file": "Stratexa_AI_Tactical_Buying_Trades.csv",
        "monthly_license": 1500,
    },
    {
        "id": "strat_8",
        "code": "DECAY",
        "name": "Decay Momentum Buying",
        "category": "core",
        "style": "buy",
        "type": "Momentum Buying",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 50000,
        "capital_label": "₹50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Low",
        "complexity_score": 1,
        "featured": False,
        "tagline": "Compact 1-leg momentum buying strategy with higher variance profile.",
        "csv": REPORTS / "Stratexa_10AM_Decay_Momentum_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy7_Krishna_Decay_Momentum_3Year/results/krishna_decay_momentum_pure_daily.csv",
        "daily_reason_col": "exit_reason",
        "pdf_file": "Stratexa_SX09_10AM_Decay_Momentum_Report_Card.pdf",
        "csv_file": "Stratexa_10AM_Decay_Momentum_Trades.csv",
        "monthly_license": 1000,
    },
    {
        "id": "strat_4b",
        "code": "SHIELD",
        "name": "Nifty Trend Shield (Credit)",
        "category": "core",
        "style": "short",
        "type": "Hedged Credit Scalp",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 150000,
        "capital_label": "₹1,50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Medium",
        "complexity_score": 2,
        "featured": False,
        "tagline": "Research-grade hedged directional credit scalp showing full unfiltered history.",
        "csv": REPORTS / "Stratexa_Nifty_Trend_Shield_Short_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy4_Nifty_Trend_Scalper_3Year/results/strategy4_3year_hedged_credit.csv",
        "daily_reason_col": "exit_reason",
        "daily_pnl_guard": True,
        "pdf_file": "Stratexa_SX04B_Nifty_Trend_Shield_Short_Report_Card.pdf",
        "csv_file": "Stratexa_Nifty_Trend_Shield_Short_Trades.csv",
        "monthly_license": 1250,
    },
    {
        "id": "strat_4a",
        "code": "SURGE",
        "name": "Nifty Trend Momentum (Buy)",
        "category": "core",
        "style": "buy",
        "type": "Momentum Buying",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 50000,
        "capital_label": "₹50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Medium",
        "complexity_score": 2,
        "featured": False,
        "tagline": "Unfiltered research ledger published for transparency — high drawdown profile.",
        "csv": REPORTS / "Stratexa_Nifty_Trend_Momentum_Buying_Trades.csv",
        "daily_summary": BACKTESTS / "Strategy4_Nifty_Trend_Scalper_3Year/results/strategy4_3year_option_buying.csv",
        "daily_reason_col": "exit_reason",
        "daily_pnl_guard": True,
        "pdf_file": "Stratexa_SX04A_Nifty_Trend_Momentum_Buying_Report_Card.pdf",
        "csv_file": "Stratexa_Nifty_Trend_Momentum_Buying_Trades.csv",
        "monthly_license": 1250,
    },
    # Crypto Strategy (real 3-year CSV from SellBTC_6M)
    {
        "id": "strat_btc",
        "code": "ORION",
        "name": "BTC Daily Credit Spread",
        "category": "crypto",
        "style": "short",
        "type": "24×7 Crypto Options",
        "underlying": "BTCUSD",
        "expiry_type": "Daily",
        "capital_inr": 85000,
        "capital_label": "$1,000 (~₹85,000)",
        "currency": "USD",
        "unit_qty": 1,
        "base_lots": 1,
        "complexity": "Medium",
        "complexity_score": 2,
        "featured": False,
        "tagline": "Systematic daily Bitcoin options credit desk (gross USD basis, 1,430 sessions).",
        "csv": BACKTESTS / "SellBTC_6M/sellbtc_3y_daily500_credit_1x_tp50.csv",
        "daily_summary": None,
        "is_btc": True,
        "pdf_file": "Stratexa_3Year_Verified_Portfolio_Report.pdf",
        "csv_file": None,
        "monthly_license": 1500,
    },
    # Standalone Live Paper Incubation Bots
    {
        "id": "strat_bc",
        "code": "CANDLE",
        "name": "Big Candle ITM1 Credit",
        "category": "paper",
        "style": "short",
        "type": "Intraday Credit Spread",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 150000,
        "capital_label": "₹1,50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Medium",
        "complexity_score": 2,
        "featured": False,
        "tagline": "Active paper-incubation hedged credit engine tracking live intraday signals.",
        "csv": None,
        "pdf_file": "Stratexa_3Year_Verified_Portfolio_Report.pdf",
        "csv_file": None,
        "monthly_license": 1500,
    },
    {
        "id": "strat_orb",
        "code": "ORBIT",
        "name": "Multi-Index ORB Defense",
        "category": "paper",
        "style": "short",
        "type": "Dual-Index Credit",
        "underlying": "NIFTY + SENSEX",
        "expiry_type": "Weekly",
        "capital_inr": 250000,
        "capital_label": "₹2,50,000",
        "unit_qty": 65,
        "base_lots": 2,
        "complexity": "High",
        "complexity_score": 3,
        "featured": False,
        "tagline": "Dual-index opening-range hedged spread engine running in live paper mode.",
        "csv": None,
        "pdf_file": "Stratexa_3Year_Verified_Portfolio_Report.pdf",
        "csv_file": None,
        "monthly_license": 2000,
    },
    {
        "id": "strat_4l",
        "code": "QUAD",
        "name": "Nifty Short 4-Lot Uncapped",
        "category": "paper",
        "style": "short",
        "type": "Scaled Hedged Short",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 300000,
        "capital_label": "₹3,00,000",
        "unit_qty": 65,
        "base_lots": 4,
        "complexity": "High",
        "complexity_score": 3,
        "featured": False,
        "tagline": "Scaled 4-lot hedged intraday short model under live paper observation.",
        "csv": None,
        "pdf_file": "Stratexa_3Year_Verified_Portfolio_Report.pdf",
        "csv_file": None,
        "monthly_license": 2500,
    },
    {
        "id": "strat_hw",
        "code": "BASKET",
        "name": "Heavyweight Momentum Call",
        "category": "paper",
        "style": "buy",
        "type": "Basket Momentum Buy",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 50000,
        "capital_label": "₹50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Medium",
        "complexity_score": 2,
        "featured": False,
        "tagline": "Index constituent breadth trigger executing directional call entries in paper mode.",
        "csv": None,
        "pdf_file": "Stratexa_3Year_Verified_Portfolio_Report.pdf",
        "csv_file": None,
        "monthly_license": 1000,
    },
    {
        "id": "strat_dm",
        "code": "SPARK",
        "name": "Decay Momentum Lab",
        "category": "paper",
        "style": "buy",
        "type": "Momentum Buying",
        "underlying": "NIFTY 50",
        "expiry_type": "Weekly",
        "capital_inr": 50000,
        "capital_label": "₹50,000",
        "unit_qty": 65,
        "base_lots": 1,
        "complexity": "Low",
        "complexity_score": 1,
        "featured": False,
        "tagline": "Forward-testing intraday momentum variant running in live paper mode.",
        "csv": None,
        "pdf_file": "Stratexa_SX09_10AM_Decay_Momentum_Report_Card.pdf",
        "csv_file": None,
        "monthly_license": 1000,
    },
]

MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def format_display_date(iso: str) -> str:
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", iso or ""):
        return iso or "—"
    y, m, d = iso.split("-")
    return f"{d} {MONTH_NAMES[int(m) - 1]} {y}"


def sanitize_exit_reason(raw: str | None, pnl: float | None = None) -> str:
    """Strictly white-label exit reasons: remove clock times, ₹ limits, % thresholds, and step math."""
    s = (raw or "").strip()
    sl = s.lower()
    if not s:
        if pnl is None:
            return "Open Position"
        return "Profit Exit" if pnl > 0 else ("Risk Exit" if pnl < 0 else "Flat Exit")
    if "adjust" in sl or "roll" in sl:
        if "ce" in sl:
            return "Adjustment Roll (CE)"
        if "pe" in sl:
            return "Adjustment Roll (PE)"
        return "Adjustment Roll"
    if "target" in sl or "tp" in sl or "profit hit" in sl:
        return "Target Hit"
    if "trail" in sl:
        return "Trailing Defense"
    if "max entries" in sl or "reversal" in sl or "flip" in sl:
        return "Reversal Exit"
    if "initial sl" in sl or "hard sl" in sl or "stop_loss" in sl or "stop loss" in sl or "sl hit" in sl or sl == "sl":
        return "Risk Defense Exit"
    if "eod" in sl or "square-off" in sl or "square off" in sl or "time" in sl:
        return "EOD Square-Off"
    if "expire" in sl or "expiry" in sl:
        return "Expiry Settlement"
    # Fallback: strip parenthetical details, digits with currency/percent/time
    clean = re.sub(r"\([^)]*\)", "", s).strip()
    clean = re.sub(r"\b\d{1,2}:\d{2}(:\d{2})?\s*(ist|am|pm)?\b", "", clean, flags=re.I).strip()
    return clean[:28] if clean else "Session Exit"


def parse_float(val: Any) -> float:
    if val is None:
        return 0.0
    s = str(val).replace(",", "").replace("₹", "").replace("$", "").strip()
    if not s:
        return 0.0
    try:
        return float(s)
    except ValueError:
        return 0.0


def load_daily_reasons(cfg: dict[str, Any]) -> dict[str, tuple[str, float | None]]:
    path = cfg.get("daily_summary")
    col = cfg.get("daily_reason_col")
    if not path or not col or not Path(path).exists():
        return {}
    out: dict[str, tuple[str, float | None]] = {}
    with Path(path).open("r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for r in reader:
            dt = str(r.get("Date") or r.get("date") or "").strip()[:10]
            if not dt:
                continue
            reason = r.get(col)
            pnl_raw = r.get("gross_pnl") if r.get("gross_pnl") not in (None, "") else r.get("Day Gross PnL")
            pnl_val = parse_float(pnl_raw) if pnl_raw not in (None, "") else None
            # For straddles with separate CE & PE exit reasons, merge cleanly
            if col == "ce_reason" and r.get("pe_reason"):
                c1 = sanitize_exit_reason(reason)
                c2 = sanitize_exit_reason(r.get("pe_reason"))
                lbl = c1 if c1 == c2 else f"{c1} / {c2}"
            else:
                lbl = sanitize_exit_reason(reason)
            out[dt] = (lbl, pnl_val)
    return out


def resolve_daily_reason(
    dt: str,
    day_pnl: float,
    daily_reasons: dict[str, tuple[str, float | None]],
    pnl_guard: bool,
    tolerance: float = 2.0,
) -> str | None:
    """Return verified native daily exit reason only when date matches (and PnL matches if guarded)."""
    entry = daily_reasons.get(dt)
    if not entry:
        return None
    lbl, ref_pnl = entry
    if pnl_guard and ref_pnl is not None and abs(ref_pnl - day_pnl) > tolerance:
        return None
    return lbl


def downsample(points: list[list[Any]], max_points: int = 120) -> list[list[Any]]:
    if len(points) <= max_points:
        return points
    step = (len(points) - 1) / (max_points - 1)
    result = [points[round(i * step)] for i in range(max_points)]
    result[-1] = points[-1]
    return result


def build_strategy(cfg: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    csv_path: Path | None = cfg.get("csv")
    is_btc = bool(cfg.get("is_btc"))
    currency = cfg.get("currency", "INR")
    cap = float(cfg["capital_inr"])
    unit_qty = int(cfg["unit_qty"])

    if not csv_path or not csv_path.exists():
        summary = {
            "id": cfg["id"],
            "code": cfg["code"],
            "name": cfg["name"],
            "category": cfg["category"],
            "style": cfg.get("style", "short"),
            "type": cfg["type"],
            "underlying": cfg["underlying"],
            "expiry_type": cfg["expiry_type"],
            "capital_inr": cfg["capital_inr"],
            "capital_label": cfg["capital_label"],
            "currency": currency,
            "base_lots": cfg["base_lots"],
            "max_lots": cfg["base_lots"],
            "complexity": cfg["complexity"],
            "complexity_score": cfg["complexity_score"],
            "monthly_license": cfg["monthly_license"],
            "featured": cfg["featured"],
            "tagline": cfg["tagline"],
            "has_report_pdf": bool(cfg.get("pdf_file")),
            "has_csv": False,
            "stats": {
                "trades": 0,
                "sessions": 0,
                "date_from": None,
                "date_to": None,
                "gross_pnl": 0.0,
                "roc_pct": 0.0,
                "win_rate_pct": 0.0,
                "profit_factor": 0.0,
                "max_dd": 0.0,
                "max_dd_pct": 0.0,
                "avg_day_pnl": 0.0,
                "best_day": 0.0,
                "worst_day": 0.0,
                "max_consec_wins": 0,
                "max_consec_losses": 0,
                "exit_reasons": {},
            },
            "equity_curve": [],
            "drawdown_curve": [],
            "monthly_returns": [],
            "recent_sessions": [],
            "locked_preview": [],
            "locked_count": 0,
        }
        return summary, []

    daily_reasons = load_daily_reasons(cfg)
    sessions_map: dict[str, list[dict[str, Any]]] = defaultdict(list)
    max_qty = 0
    total_trades = 0

    with csv_path.open("r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for r in reader:
            if is_btc:
                dt = str(r.get("session_day") or "")[:10]
                if not dt:
                    continue
                total_trades += 1
                pnl = round(parse_float(r.get("gross_usd")), 2)
                side = str(r.get("side") or "CALL").upper()
                strike = str(r.get("strike") or "").replace(".0", "")
                reason = sanitize_exit_reason(r.get("exit_reason"), pnl)
                max_qty = 1
                sessions_map[dt].append({
                    "instrument": f"BTC {strike} {side}",
                    "expiry": str(r.get("expiry") or "—"),
                    "order_type": "SELL",
                    "entry_price": round(parse_float(r.get("credit_pts")), 2),
                    "exit_price": round(parse_float(r.get("exit_pts")), 2),
                    "qty": 1,
                    "pnl": pnl,
                    "exit_reason": reason,
                })
            else:
                ts_raw = r.get("Exit Time") or r.get("Timestamp") or r.get("Entry Time") or ""
                dt = str(ts_raw).strip()[:10]
                if not re.match(r"^\d{4}-\d{2}-\d{2}$", dt):
                    continue
                expiry_chk = str(r.get("Expiry") or "").strip()[:10]
                if re.match(r"^\d{4}-\d{2}-\d{2}$", expiry_chk) and expiry_chk < dt:
                    continue
                pnl = round(parse_float(r.get("PNL") if r.get("PNL") not in (None, "") else r.get("Gross PnL")), 2)
                qty = int(round(parse_float(r.get("Qty"))))
                if qty > max_qty:
                    max_qty = qty
                raw_reason = r.get("Exit Reason")
                reason = sanitize_exit_reason(raw_reason, pnl) if raw_reason else ""
                # Strip any clock-like leakage inside instrument name just in case
                inst = str(r.get("Instrument") or "—").strip()
                expiry = str(r.get("Expiry") or "—").strip()
                order_type = str(r.get("Order Type") or "SELL").strip().upper()
                total_trades += 1
                _tm = re.search(r"(\d{1,2}):(\d{2})", str(ts_raw))
                sessions_map[dt].append({
                    "_exit_time": f"{int(_tm.group(1)):02d}:{_tm.group(2)}" if _tm else None,
                    "instrument": inst,
                    "expiry": expiry,
                    "order_type": order_type,
                    "entry_price": round(parse_float(r.get("Entry Price")), 2),
                    "exit_price": round(parse_float(r.get("Exit Price") or r.get("LTP")), 2),
                    "qty": qty,
                    "pnl": pnl,
                    "exit_reason": reason,
                })

    dates_asc = sorted(sessions_map.keys())
    cum = 0.0
    peak = 0.0
    max_dd = 0.0
    wins = 0
    losses = 0
    gp = 0.0
    gl = 0.0
    best_day = float("-inf")
    worst_day = float("inf")
    cw = cl = max_cw = max_cl = 0
    exit_counter: Counter[str] = Counter()
    monthly: dict[str, dict[str, Any]] = defaultdict(lambda: {"pnl": 0.0, "days": 0, "wins": 0})
    equity_pts: list[list[Any]] = []
    dd_pts: list[list[Any]] = []
    all_sessions_asc: list[dict[str, Any]] = []

    for dt in dates_asc:
        legs = sessions_map[dt]
        day_pnl = round(sum(l["pnl"] for l in legs), 2)
        cum = round(cum + day_pnl, 2)
        if cum > peak:
            peak = cum
        dd = round(peak - cum, 2)
        if dd > max_dd:
            max_dd = dd
        dd_pct = round(-(dd / cap) * 100.0, 2) if cap > 0 and not is_btc else round(-(dd / 1000.0) * 100.0, 2)

        if day_pnl > 0:
            wins += 1
            gp += day_pnl
            cw += 1
            cl = 0
            max_cw = max(max_cw, cw)
        elif day_pnl < 0:
            losses += 1
            gl += abs(day_pnl)
            cl += 1
            cw = 0
            max_cl = max(max_cl, cl)
        else:
            cw = cl = 0

        best_day = max(best_day, day_pnl)
        worst_day = min(worst_day, day_pnl)

        # Resolve native daily exit reason with strict PnL alignment guard when configured
        verified_reason = resolve_daily_reason(dt, day_pnl, daily_reasons, bool(cfg.get("daily_pnl_guard")))
        if verified_reason:
            dom_reason = verified_reason
            # Propagate verified native reason onto legs that lacked their own explicit CSV Exit Reason
            for l in legs:
                if not l["exit_reason"]:
                    l["exit_reason"] = verified_reason
        else:
            has_explicit_leg_reason = any(bool(l["exit_reason"]) for l in legs)
            if has_explicit_leg_reason:
                non_roll = [l["exit_reason"] for l in legs if l["exit_reason"] and "Adjustment Roll" not in l["exit_reason"]]
                pool = non_roll if non_roll else [l["exit_reason"] for l in legs if l["exit_reason"]]
                dom_reason = Counter(pool).most_common(1)[0][0] if pool else "Session Exit"
            else:
                dom_reason = "Profit Exit" if day_pnl > 0 else ("Risk Exit" if day_pnl < 0 else "Flat Exit")
            for l in legs:
                if not l["exit_reason"]:
                    l["exit_reason"] = sanitize_exit_reason(None, l["pnl"])

        exit_counter[dom_reason] += 1

        ym = dt[:7]
        monthly[ym]["pnl"] = round(monthly[ym]["pnl"] + day_pnl, 2)
        monthly[ym]["days"] += 1
        if day_pnl > 0:
            monthly[ym]["wins"] += 1

        equity_pts.append([dt, cum])
        dd_pts.append([dt, dd_pct])

        # Recorded leg-exit batches, chronological. Only emitted when every
        # leg has a clock time; otherwise the frontend falls back to a
        # leg-sequence chart with no clock axis.
        exit_points = []
        if legs and all(l.get("_exit_time") for l in legs):
            batches: dict[str, list[float]] = {}
            for l in legs:
                batches.setdefault(l["_exit_time"], []).append(l["pnl"])
            _acc = 0.0
            for _t in sorted(batches):
                _acc = round(_acc + sum(batches[_t]), 2)
                exit_points.append({"time": _t, "cumulative_pnl": _acc, "legs": len(batches[_t])})
            if abs(exit_points[-1]["cumulative_pnl"] - day_pnl) > 0.011:
                exit_points = []
        for l in legs:
            l.pop("_exit_time", None)
        session_obj = {
            "date": format_display_date(dt),
            "iso_date": dt,
            "kind": "BACKTEST VERIFIED",
            "capital_required": cfg["capital_label"],
            "exit_reason": dom_reason,
            "leg_count": len(legs),
            "pnl": day_pnl,
            "positions": legs,
        }
        if exit_points:
            session_obj["exit_points"] = exit_points
        all_sessions_asc.append(session_obj)

    sessions_desc = list(reversed(all_sessions_asc))
    n_sessions = len(dates_asc)
    max_lots = max(cfg["base_lots"], int(round(max_qty / unit_qty))) if (unit_qty > 0 and not is_btc) else 1
    ref_cap = 1000.0 if is_btc else cap
    max_dd_pct = round((max_dd / ref_cap) * 100.0, 2) if ref_cap > 0 else 0.0
    roc_pct = round((cum / ref_cap) * 100.0, 2) if ref_cap > 0 else 0.0
    pf = round(gp / gl, 2) if gl > 0 else (99.0 if gp > 0 else 0.0)
    wr = round((wins / n_sessions) * 100.0, 1) if n_sessions > 0 else 0.0

    # Last 3 days free; locked preview holds ONLY anonymized metadata (no prices, no strikes, no trade legs)
    recent_3 = sessions_desc[:3]
    older = sessions_desc[3:]
    locked_preview = [
        {
            "date_label": f"Session #{idx + 4}",
            "month": s["iso_date"][:7],
            "leg_count": s["leg_count"],
            "outcome": "PROFIT" if s["pnl"] > 0 else ("LOSS" if s["pnl"] < 0 else "FLAT"),
            "masked_pnl": "+₹•••" if (not is_btc and s["pnl"] >= 0) else ("−₹•••" if not is_btc else ("+$••" if s["pnl"] >= 0 else "−$••")),
        }
        for idx, s in enumerate(older[:6])
    ]

    monthly_list = [
        {"ym": ym, "pnl": monthly[ym]["pnl"], "days": monthly[ym]["days"], "wins": monthly[ym]["wins"]}
        for ym in sorted(monthly.keys())
    ]

    summary = {
        "id": cfg["id"],
        "code": cfg["code"],
        "name": cfg["name"],
        "category": cfg["category"],
        "style": cfg.get("style", "short"),
        "type": cfg["type"],
        "underlying": cfg["underlying"],
        "expiry_type": cfg["expiry_type"],
        "capital_inr": cfg["capital_inr"],
        "capital_label": cfg["capital_label"],
        "currency": currency,
        "base_lots": cfg["base_lots"],
        "max_lots": max_lots,
        "complexity": cfg["complexity"],
        "complexity_score": cfg["complexity_score"],
        "monthly_license": cfg["monthly_license"],
        "featured": cfg["featured"],
        "tagline": cfg["tagline"],
        "has_report_pdf": bool(cfg.get("pdf_file")),
        "has_csv": True,
        "stats": {
            "trades": total_trades,
            "sessions": n_sessions,
            "date_from": dates_asc[0] if dates_asc else None,
            "date_to": dates_asc[-1] if dates_asc else None,
            "gross_pnl": cum,
            "roc_pct": roc_pct,
            "win_rate_pct": wr,
            "profit_factor": pf,
            "max_dd": max_dd,
            "max_dd_pct": max_dd_pct,
            "avg_day_pnl": round(cum / n_sessions, 2) if n_sessions > 0 else 0.0,
            "best_day": 0.0 if best_day == float("-inf") else round(best_day, 2),
            "worst_day": 0.0 if worst_day == float("inf") else round(worst_day, 2),
            "max_consec_wins": max_cw,
            "max_consec_losses": max_cl,
            "exit_reasons": dict(exit_counter.most_common(6)),
        },
        "equity_curve": downsample(equity_pts, 120),
        "drawdown_curve": downsample(dd_pts, 120),
        "monthly_returns": monthly_list,
        "recent_sessions": recent_3,
        "locked_preview": locked_preview,
        "locked_count": len(older),
    }

    return summary, sessions_desc


def main() -> None:
    HISTORY_OUT.mkdir(parents=True, exist_ok=True)
    summaries: list[dict[str, Any]] = []

    for cfg in STRATEGY_CONFIGS:
        summary, full_sessions = build_strategy(cfg)
        summaries.append(summary)
        if full_sessions:
            out_file = HISTORY_OUT / f"{cfg['id']}.json"
            out_file.write_text(
                json.dumps(
                    {
                        "id": cfg["id"],
                        "code": cfg["code"],
                        "name": cfg["name"],
                        "currency": cfg.get("currency", "INR"),
                        "pdf_file": cfg.get("pdf_file"),
                        "csv_file": cfg.get("csv_file"),
                        "total_sessions": len(full_sessions),
                        "sessions": full_sessions,
                    },
                    separators=(",", ":"),
                ),
                encoding="utf-8",
            )
            print(
                f"  ✓ {cfg['code']:6s} ({cfg['id']:8s}) | {len(full_sessions):4d} sessions | "
                f"PnL={summary['stats']['gross_pnl']:11.2f} | DD={summary['stats']['max_dd_pct']:5.1f}% | "
                f"Lic=₹{cfg['monthly_license']}/mo | hist={out_file.stat().st_size // 1024}KB"
            )
        else:
            print(f"  • {cfg['code']:6s} ({cfg['id']:8s}) | paper-only (live telemetry) | Lic=₹{cfg['monthly_license']}/mo")

    bundle = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "STRATEXA Proprietary Tick Lakehouse",
        "reporting_basis": "Pure Gross Return (0 brokerage, 0 slippage, 0 taxes)",
        "strategies": summaries,
    }
    PRIVATE_OUT.mkdir(parents=True, exist_ok=True)
    private_path = PRIVATE_OUT / "portal_summary.json"
    private_path.write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")
    summary_path = PUBLIC / "portal_summary.json"
    summary_path.write_text(json.dumps(redact_summary(bundle), separators=(",", ":")), encoding="utf-8")
    print(f"\nWrote PRIVATE full summary to {private_path} and REDACTED public "
          f"summary to {summary_path} across {len(summaries)} strategies.")


if __name__ == "__main__":
    main()
