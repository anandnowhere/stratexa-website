#!/usr/bin/env python3
"""Private-data lockdown guard for the public Stratexa frontend.

Classification
--------------
Public: strategy metadata, marketing aggregates, current IST month gross P&L,
the latest-3-session free sample, live ticker/detail feed.
Private (OVH only, entitlement-gated): every other monthly P&L row and year
totals derived from them, equity/drawdown series, full session/trade history,
report PDFs/CSVs/XLSX models, billing documents, internal ops/analytics pages.

Commands:
  redact-summary --input PRIVATE.json --output public/portal_summary.json
  prepare-public --root .        # CI checkout: redact + remove private paths
  check --root dist [--strict]   # fail if gated data is in built assets
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from copy import deepcopy
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

LOCKDOWN_MARKER = "STRATEXA PRIVATE DATA LOCKDOWN"
PLACEHOLDER = (
    f"{LOCKDOWN_MARKER}\n"
    "This file previously held entitlement-gated report data. It has been\n"
    "removed from the public website and is available only to entitled\n"
    "customers through the Stratexa backend API. No report values remain here.\n"
)

# Paths (relative to public/ or dist/) that must never ship real content.
FORBIDDEN_PREFIXES = ("portal_history/", "reports/", "billing/")
FORBIDDEN_FILES = {
    "portal_data.json",
    "cumulative_pnl_5year.png",
    "cumulative_returns_acct_5year.png",
    "cumulative_returns_pct_5year.png",
    "business-ops.html",
    "analytics-dashboard.html",
    "rulenix-admin-preview.html",
}
# downloads/ is private except its redirect index page.
DOWNLOADS_ALLOW = {"downloads/index.html"}
PRIVATE_EXTENSIONS = {".csv", ".xlsx", ".xls"}


def current_ym(now: datetime | None = None) -> str:
    return (now or datetime.now(ZoneInfo("Asia/Kolkata"))).strftime("%Y-%m")


def redact_summary(data: dict, ym: str | None = None) -> dict:
    """Return the public portal_summary: current month only, no gated series."""
    ym = ym or current_ym()
    out = deepcopy(data)
    out["public_data_policy"] = {
        "monthly_history": "current_ist_month_only",
        "current_month": ym,
        "full_history": "entitlement_gated_backend_api",
    }
    for strat in out.get("strategies", []):
        rows = strat.get("monthly_returns") or []
        strat["monthly_returns"] = [r for r in rows if r.get("ym") == ym]
        strat["locked_months_count"] = max(0, len(rows) - len(strat["monthly_returns"]))
        strat["monthly_history_locked"] = strat["locked_months_count"] > 0
        # Month identifiers only (no values) so the matrix can show every
        # year row with earlier months locked. Preserve when re-redacting
        # an already-public summary.
        locked_yms = sorted(r["ym"] for r in rows if r.get("ym") and r["ym"] != ym)
        if locked_yms:
            strat["locked_months"] = locked_yms
            strat["monthly_years"] = sorted({x[:4] for x in locked_yms} | {ym[:4]})
        else:
            strat.setdefault("locked_months", [])
            strat.setdefault("monthly_years", [ym[:4]] if strat["monthly_returns"] else [])
        # Basic risk/overall aggregate stays free (exact gross_pnl, max_dd_pct, roc, win rate, current month);
        # detailed risk is ₹99-entitled only and must not leak publicly.
        stats = strat.get("stats") or {}
        for key in ("worst_day", "best_day", "max_dd", "max_consec_losses",
                    "max_consec_wins", "avg_day_pnl", "exit_reasons"):
            stats.pop(key, None)
        strat["stats"] = stats
        # Normalized blurred-preview shape only: 48 pts, 0..1, no dates/values.
        def _shape(pts):
            vals = [float(pt[1]) for pt in (pts or []) if len(pt) > 1]
            if len(vals) < 2: return []
            sel = [vals[round(i * (len(vals) - 1) / 47)] for i in range(48)]
            mn, mx = min(sel), max(sel); sp = (mx - mn) or 1
            return [round((v - mn) / sp, 3) for v in sel]
        existing_preview = strat.get("curve_preview") or {}
        strat["curve_preview"] = {
            "equity_shape": _shape(strat.get("equity_curve")) or existing_preview.get("equity_shape", []),
            "drawdown_shape": _shape(strat.get("drawdown_curve")) or existing_preview.get("drawdown_shape", []),
        }
        strat["equity_curve"] = []
        strat["drawdown_curve"] = []
        strat["locked_preview"] = []
        recent = (strat.get("recent_sessions") or [])[:3]
        for sess in recent:
            if not isinstance(sess, dict):
                continue
            for pos in sess.get("positions") or []:
                if isinstance(pos, dict):
                    # Spot in/out reveals strategy logic; never public.
                    pos.pop("spot_at_entry", None)
                    pos.pop("spot_at_exit", None)
            # exit_points: recorded leg-exit batches only (time, cumulative
            # realised P&L, leg count). Drop anything malformed/inconsistent
            # rather than letting the chart imply an unrecorded path.
            pts = sess.get("exit_points")
            if pts is not None:
                valid = isinstance(pts, list) and bool(pts)
                cleaned = []
                if valid:
                    for x in pts:
                        m = re.fullmatch(r"(\d{1,2}):(\d{2})", str((x or {}).get("time", ""))) if isinstance(x, dict) else None
                        if not m:
                            valid = False; break
                        mins = int(m.group(1)) * 60 + int(m.group(2))
                        try:
                            val = float(x["cumulative_pnl"]); legs = int(x["legs"])
                        except (KeyError, TypeError, ValueError):
                            valid = False; break
                        if not (555 <= mins <= 940 and legs > 0):
                            valid = False; break
                        cleaned.append({"time": f"{int(m.group(1)):02d}:{m.group(2)}",
                                        "cumulative_pnl": round(val, 2), "legs": legs, "_mins": mins})
                if valid:
                    cleaned.sort(key=lambda x: x["_mins"])
                    # Recompute cumulative chronologically is impossible from
                    # cumulative values alone if input was out of order with
                    # wrong running totals; require sorted input to already
                    # end at the session P&L and leg count to match.
                    if abs(cleaned[-1]["cumulative_pnl"] - float(sess.get("pnl") or 0)) > 0.011:
                        valid = False
                    if sess.get("leg_count") and sum(x["legs"] for x in cleaned) != int(sess["leg_count"]):
                        valid = False
                if valid:
                    for x in cleaned:
                        x.pop("_mins", None)
                    sess["exit_points"] = cleaned
                else:
                    sess.pop("exit_points", None)
        strat["recent_sessions"] = recent
        for key in ("pdf_url", "csv_url", "pdf_file", "csv_file"):
            strat.pop(key, None)
    # Server-persisted last completed session (public free sample values only)
    # so ticker/LiveBar/cards never show all-₹0 outside market hours.
    inr = [s for s in out.get("strategies", []) if s.get("has_csv")
           and s.get("currency") != "USD" and s.get("recent_sessions")]
    if inr:
        date = max(s["recent_sessions"][0].get("iso_date", "") for s in inr)
        values = {s["id"]: (s["recent_sessions"][0].get("pnl")
                            if s["recent_sessions"][0].get("iso_date") == date else None)
                  for s in inr}
        out["last_session"] = {
            "date": date,
            "total_pnl": round(sum(v for v in values.values() if v is not None), 2),
            "values": values,
            "note": "Last completed session per strategy from recorded history; "
                    "null = no recorded trade that session. Paper excluded.",
        }
    return out


def is_forbidden(rel: str) -> bool:
    rel = rel.replace("\\", "/").lstrip("/")
    if rel in FORBIDDEN_FILES or rel.startswith(FORBIDDEN_PREFIXES):
        return True
    if rel.startswith("downloads/") and rel not in DOWNLOADS_ALLOW:
        return True
    return Path(rel).suffix.lower() in PRIVATE_EXTENSIONS


def _is_placeholder(path: Path) -> bool:
    try:
        return LOCKDOWN_MARKER in path.read_text(encoding="utf-8", errors="strict")[:512]
    except (UnicodeDecodeError, OSError):
        return False


def _json_violations(rel: str, data, ym: str, trail: str = "") -> list[str]:
    problems: list[str] = []
    if isinstance(data, dict):
        for key, value in data.items():
            where = f"{trail}.{key}" if trail else key
            if key == "monthly_returns" and isinstance(value, list):
                bad = [r.get("ym") for r in value if isinstance(r, dict) and r.get("ym") != ym]
                if bad:
                    problems.append(f"{rel}: monthly_returns contains locked months {bad} at {where}")
            elif key == "locked_months" and isinstance(value, list):
                if any(not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}", v) for v in value):
                    problems.append(f"{rel}: locked_months must contain YYYY-MM identifiers only at {where}")
            elif key in {"worst_day", "best_day", "max_dd", "max_consec_losses",
                         "max_consec_wins", "avg_day_pnl"} and value is not None:
                problems.append(f"{rel}: detailed risk metric {key} leaked publicly at {where}")
            elif key in {"equity_curve", "drawdown_curve"} and value:
                problems.append(f"{rel}: non-empty {key} series at {where}")
            elif key in {"equity_shape", "drawdown_shape"} and isinstance(value, list):
                if len(value) > 64 or any(not isinstance(v, (int, float)) or v < 0 or v > 1 for v in value):
                    problems.append(f"{rel}: curve preview shape not normalized/downsampled at {where}")
            elif key == "sessions" and isinstance(value, list) and len(value) > 3:
                problems.append(f"{rel}: full session history ({len(value)} sessions) at {where}")
            elif key in {"spot_at_entry", "spot_at_exit"}:
                problems.append(f"{rel}: spot in/out leaked publicly at {where}")
            elif key == "exit_points" and isinstance(value, list):
                for x in value:
                    m = re.fullmatch(r"(\d{1,2}):(\d{2})", str((x or {}).get("time", ""))) if isinstance(x, dict) else None
                    if not m or not (555 <= int(m.group(1)) * 60 + int(m.group(2)) <= 940) \
                            or not isinstance(x.get("cumulative_pnl"), (int, float)) \
                            or not isinstance(x.get("legs"), int) or x.get("legs", 0) <= 0 \
                            or set(x.keys()) - {"time", "cumulative_pnl", "legs"}:
                        problems.append(f"{rel}: malformed exit_points at {where}")
                        break
            elif key in {"pdf_url", "csv_url"} and isinstance(value, str) and value.startswith("/"):
                problems.append(f"{rel}: public report download URL at {where}")
            problems.extend(_json_violations(rel, value, ym, where))
    elif isinstance(data, list):
        for i, value in enumerate(data):
            problems.extend(_json_violations(rel, value, ym, f"{trail}[{i}]"))
    return problems


def check_tree(root: Path, ym: str | None = None, strict: bool = False) -> list[str]:
    ym = ym or current_ym()
    problems: list[str] = []
    if not root.exists():
        return [f"{root} does not exist"]
    for path in sorted(p for p in root.rglob("*") if p.is_file()):
        rel = path.relative_to(root).as_posix()
        if is_forbidden(rel):
            if strict:
                problems.append(f"{rel}: private path present in public build")
            elif not _is_placeholder(path):
                problems.append(f"{rel}: private path contains real (non-placeholder) content")
            continue
        if path.suffix.lower() == ".pdf":
            problems.append(f"{rel}: PDF report/document in public build")
        elif path.suffix.lower() == ".json":
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (ValueError, UnicodeDecodeError):
                continue
            problems.extend(_json_violations(rel, data, ym))
        elif path.suffix.lower() in {".html", ".js"}:
            text = path.read_text(encoding="utf-8", errors="ignore")
            for pattern, label in [
                (r"/portal_history/", "portal_history reference"),
                (r"/billing/[^\"' ]+\.pdf", "billing document reference"),
                (r"/downloads/[^\"' ]+\.(?:csv|xlsx|pdf)", "private download reference"),
                (r"/reports/[^\"' ]+\.(?:csv|pdf)", "private report reference"),
            ]:
                if re.search(pattern, text):
                    problems.append(f"{rel}: {label}")
    return problems


def prepare_public(root: Path, ym: str | None = None) -> list[str]:
    """Mutate a CI checkout so Vite cannot copy private data into dist/.

    Redacts public/portal_summary.json to the current IST month and deletes
    private paths from public/ plus internal pages from the build inputs.
    Returns human-readable actions (no private values).
    """
    actions: list[str] = []
    public = root / "public"
    summary = public / "portal_summary.json"
    if summary.exists():
        data = json.loads(summary.read_text(encoding="utf-8"))
        summary.write_text(json.dumps(redact_summary(data, ym), separators=(",", ":")), encoding="utf-8")
        actions.append("redacted public/portal_summary.json to current IST month")
    for rel in sorted(FORBIDDEN_FILES):
        for base in (public, root):
            target = base / rel
            if target.is_file():
                target.unlink()
                actions.append(f"removed {target.relative_to(root).as_posix()}")
    for prefix in FORBIDDEN_PREFIXES:
        target = public / prefix.rstrip("/")
        if target.is_dir():
            shutil.rmtree(target)
            actions.append(f"removed public/{prefix}")
    downloads = public / "downloads"
    if downloads.is_dir():
        for path in sorted(downloads.rglob("*")):
            if path.is_file() and path.relative_to(public).as_posix() not in DOWNLOADS_ALLOW:
                path.unlink()
                actions.append(f"removed {path.relative_to(root).as_posix()}")
    return actions


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("redact-summary"); p.add_argument("--input", required=True)
    p.add_argument("--output", required=True); p.add_argument("--current-ym")
    p = sub.add_parser("prepare-public"); p.add_argument("--root", default=".")
    p.add_argument("--current-ym")
    p = sub.add_parser("check"); p.add_argument("--root", default="dist")
    p.add_argument("--current-ym"); p.add_argument("--strict", action="store_true")
    args = parser.parse_args(argv)

    if args.cmd == "redact-summary":
        data = json.loads(Path(args.input).read_text(encoding="utf-8"))
        Path(args.output).write_text(
            json.dumps(redact_summary(data, args.current_ym), separators=(",", ":")),
            encoding="utf-8")
        print(f"wrote redacted public summary to {args.output}")
        return 0
    if args.cmd == "prepare-public":
        for action in prepare_public(Path(args.root), args.current_ym):
            print(action)
        return 0
    problems = check_tree(Path(args.root), args.current_ym, strict=args.strict)
    if problems:
        print("PRIVATE-DATA GUARD FAILED:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1
    print(f"private-data guard passed for {args.root} (current month {args.current_ym or current_ym()})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
