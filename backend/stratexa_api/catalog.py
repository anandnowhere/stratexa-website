"""Server-side catalog + pricing for Marketplace subscriptions and the
Pre-built & Custom library.

This module is the single shared data source for the seven pre-built
templates: the dashboard Create/Custom tab and the public strategies page
read it through ``GET /public/prebuilt-catalog``, and order pricing is
computed here on the server (never trusted from the browser).
Marketplace monthly-license prices come from the private portal summary
on OVH (``ReportStore``), not from the public JSON.
"""
from __future__ import annotations

ONBOARDING_PAISE = 999_00       # ₹999 one-time, once per customer
PRO_CARE_PAISE = 1499_00        # ₹1,499/month: VPS + static IP + maintenance
PREBUILT_SETUP_PAISE = 5000_00  # ₹5,000 one-time setup per pre-built template

# IDs match the compare selection slugs used on strategies.html
# (compare.js: "prebuilt-" + slug(name)) so a compare selection made on the
# public page carries into the dashboard unchanged.
PREBUILT_CATALOG = [
    {
        "id": "prebuilt-supertrend-automated-strategy",
        "name": "Supertrend Automated Strategy",
        "badge": "Trend-Following",
        "description": "Automated long/short trend-following execution triggered by Supertrend flips. Customizable ATR period and multiplier, with a dynamic trailing stop-loss that locks in profits as trends accelerate.",
        "markets": "Indian Equities & F&O · Currency Derivatives · Crypto",
        "horizon": "Intraday or Positional",
        "params": "ATR period & multiplier · ATR trailing stop",
        "capital": "Flexible",
        "setup_paise": PREBUILT_SETUP_PAISE,
    },
    {
        "id": "prebuilt-adx-slope-momentum-strategy",
        "name": "ADX Slope & Momentum Strategy",
        "badge": "Momentum Filter",
        "description": "Evaluates the ADX slope combined with directional movement (+DI/-DI) to enter only when true trend momentum is accelerating (ADX > 25 rising), eliminating choppy sideways whipsaws.",
        "markets": "Futures & Options · Currency Derivatives · Crypto",
        "horizon": "Intraday or Positional",
        "params": "ADX threshold & slope · whipsaw filter",
        "capital": "Flexible",
        "setup_paise": PREBUILT_SETUP_PAISE,
    },
    {
        "id": "prebuilt-call-only-systematic-sell-strategy",
        "name": "Call-Only Systematic Sell Strategy",
        "badge": "Theta Decay",
        "description": "Systematically writes OTM or ATM Call options on resistance rejections or bearish regime shifts, with delta-based stop-loss and disciplined exits to harvest theta decay.",
        "markets": "Index & Stock Options · Crypto Options",
        "horizon": "Intraday or Positional",
        "params": "Strike selection · delta-based stop loss",
        "capital": "Flexible",
        "setup_paise": PREBUILT_SETUP_PAISE,
    },
    {
        "id": "prebuilt-server-side-stop-loss-target-engine",
        "name": "Server-Side Stop Loss & Target Engine",
        "badge": "Risk Protection",
        "description": "SL and Target levels are held in-memory on the dedicated server — never posted to the broker order book. On trigger, a fast IOC market exit fires via API, bypassing terminal freezes and stop-hunting.",
        "markets": "Indian Equities & F&O · Currency Derivatives · Crypto",
        "horizon": "Intraday or Positional",
        "params": "SL / target levels · hidden from order book",
        "capital": "Flexible",
        "setup_paise": PREBUILT_SETUP_PAISE,
    },
    {
        "id": "prebuilt-9-20-am-short-straddle-strangle",
        "name": "9:20 AM Short Straddle / Strangle",
        "badge": "Theta Decay",
        "description": "Enters ATM or OTM CE + PE simultaneously at 9:20 AM, with individual leg stop-loss (25% or 30% configurable), profit trailing on the winning leg, and MTM-based target booking.",
        "markets": "Index Options · Crypto Options",
        "horizon": "Intraday Only",
        "params": "Entry time · leg SL 25-30% · MTM target",
        "capital": "Flexible",
        "setup_paise": PREBUILT_SETUP_PAISE,
    },
    {
        "id": "prebuilt-opening-range-breakout-orb-15-30-min",
        "name": "Opening Range Breakout (ORB 15/30 Min)",
        "badge": "Breakout",
        "description": "Calculates the high and low of the opening 15-minute or 30-minute range and enters on volume-confirmed breakout or breakdown, with an ATR trailing stop-loss.",
        "markets": "Equities · Futures · Currency · Crypto",
        "horizon": "Intraday or Positional",
        "params": "Range window 15/30 min · ATR trailing stop",
        "capital": "Flexible",
        "setup_paise": PREBUILT_SETUP_PAISE,
    },
    {
        "id": "prebuilt-multi-ema-trend-rider-9-21-50-ema",
        "name": "Multi-EMA Trend Rider (9/21/50 EMA)",
        "badge": "EMA Pullback",
        "description": "Confirms trend with the 50 EMA filter and executes precision pullback entries on 9 and 21 EMA retests, with ATR-based trailing stop-loss for multi-day trends.",
        "markets": "Equities · Futures · Currency · Crypto",
        "horizon": "Intraday or Positional",
        "params": "EMA 9/21/50 · ATR trailing stop",
        "capital": "Flexible",
        "setup_paise": PREBUILT_SETUP_PAISE,
    },
]

PREBUILT_BY_ID = {item["id"]: item for item in PREBUILT_CATALOG}


def quote_breakdown(*, kind: str, item_paise: int, onboarding_due: bool) -> dict:
    """First-month / recurring breakdown in paise.

    Marketplace: first = monthly license + onboarding (once) + Pro Care;
    recurring = license + Pro Care.
    Pre-built: first = one-time setup + onboarding (once) + Pro Care;
    recurring = Pro Care only.
    """
    onboarding = ONBOARDING_PAISE if onboarding_due else 0
    total = item_paise + onboarding + PRO_CARE_PAISE
    recurring = (item_paise if kind == "marketplace" else 0) + PRO_CARE_PAISE
    return {
        "kind": kind,
        "item_paise": item_paise,
        "onboarding_paise": onboarding,
        "onboarding_due": bool(onboarding_due),
        "pro_care_paise": PRO_CARE_PAISE,
        "total_paise": total,
        "recurring_paise": recurring,
        "currency": "INR",
    }
