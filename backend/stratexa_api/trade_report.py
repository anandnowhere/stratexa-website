"""Customer full trade-by-trade report (₹249 unlock).

Sanitizes the internal ledger to an exact allowlist. Never emits spot,
clock times, target/SL/filter logic, order/client/broker identifiers.
Daily pipeline: generate_customer_trade_csv(internal_rows) ->
(bytes, meta) with leak scan + gross parity; write under
customer/trades/ and register in manifest as customer_trade_csv.
"""
from __future__ import annotations
import csv, io, re
from .services import _clean_instrument, _f, _generic_reason

TRADE_CSV_HEADERS = ["entry_date", "instrument", "expiry", "side", "qty",
                     "entry_price", "exit_price", "realised_pnl",
                     "unrealised_pnl", "gross_pnl", "status", "exit_reason"]
_FORBIDDEN = ("spot", "order_id", "trade_id", "client", "broker", "fyers",
              "shoonya", "finvasia", "target", "stop_loss", "sl_trigger",
              "threshold", "entry_time", "exit_time")
_CLOCK = re.compile(r"\b\d{1,2}:\d{2}(:\d{2})?\b")
# Exact generic labels _generic_reason may emit. "Target" is a label only
# (no level/logic); it must not trip the forbidden-token scan below.
_ALLOWED_EXIT_REASONS = {"Open", "Trailing", "Target", "Adjustment",
                         "Square-off", "Time Exit", "Stop Loss"}

def _date(v) -> str:
    d = str(v or "")[:10]
    return d if re.fullmatch(r"20\d{2}-\d{2}-\d{2}", d) else ""

def _expiry(row, instrument: str) -> str:
    raw = str(row.get("expiry") or row.get("expiry_date") or "").strip()
    if raw and raw not in {"--", "—", "-"}:
        return _CLOCK.sub("", raw)[:20]
    m = re.search(r"(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})",
                  instrument.upper())
    return f"{m.group(1)}-{m.group(2)}-20{m.group(3)}" if m else "—"

def sanitize_trade_row(row: dict) -> dict | None:
    if not isinstance(row, dict):
        return None
    entry_date = _date(row.get("entry_date") or row.get("date")
                       or row.get("entry_time") or row.get("exit_date")
                       or row.get("exit_time"))
    if not entry_date:
        return None
    instrument = _clean_instrument(row.get("instrument") or row.get("tsym")
                                   or row.get("symbol") or row.get("tradingsymbol"))
    side_raw = str(row.get("side") or row.get("order_type") or
                   row.get("transaction_type") or "SELL").upper()
    side = "BUY" if "BUY" in side_raw else "SELL"
    qty = _f(row.get("qty") if row.get("qty") is not None else row.get("quantity")) or 0
    entry = _f(row.get("entry_price") if row.get("entry_price") is not None
               else row.get("entry"))
    exit_px = _f(row.get("exit_price") if row.get("exit_price") is not None
                 else row.get("exit"))
    # Expired-contract zero-quote bug legs are not genuine trades.
    if entry == 0 and exit_px in (None, 0):
        return None
    status_raw = str(row.get("status") or "").lower()
    is_open = status_raw in {"open", "active", "in_trade"} or (
        exit_px is None and status_raw not in {"closed", "square-off", "squared_off"})
    pnl = _f(row.get("gross_pnl") if row.get("gross_pnl") is not None
             else row.get("pnl") if row.get("pnl") is not None
             else row.get("realised_pnl") if row.get("realised_pnl") is not None
             else row.get("unrealised_pnl"))
    if pnl is None and entry is not None and exit_px is not None and qty:
        pnl = (entry - exit_px) * qty if side == "SELL" else (exit_px - entry) * qty
    pnl = round(pnl or 0.0, 2)
    if pnl == 0 and entry == 0:
        return None
    return {
        "entry_date": entry_date, "instrument": instrument,
        "expiry": _expiry(row, instrument), "side": side,
        "qty": int(qty) if float(qty).is_integer() else qty,
        "entry_price": entry, "exit_price": None if is_open else exit_px,
        "realised_pnl": 0.0 if is_open else pnl,
        "unrealised_pnl": pnl if is_open else 0.0,
        "gross_pnl": pnl, "status": "Open" if is_open else "Closed",
        "exit_reason": _generic_reason(row.get("exit_reason") or row.get("reason"), is_open),
    }

def generate_customer_trade_csv(rows) -> tuple[bytes, dict]:
    clean = [r for r in (sanitize_trade_row(x) for x in rows) if r]
    clean.sort(key=lambda r: (r["entry_date"], r["instrument"], r["side"]))
    buf = io.StringIO(); w = csv.DictWriter(buf, fieldnames=TRADE_CSV_HEADERS)
    w.writeheader()
    for r in clean:
        w.writerow({k: ("" if r[k] is None else
                        f"{r[k]:.2f}" if isinstance(r[k], float) else r[k])
                    for k in TRADE_CSV_HEADERS})
    data = buf.getvalue().encode("utf-8")
    ok, reason = validate_trade_csv_bytes(data)
    gross = round(sum(r["gross_pnl"] for r in clean), 2)
    return data, {"rows": len(clean), "gross_pnl": gross,
                  "leak_scan_passed": ok, "leak_scan_reason": reason,
                  "headers": TRADE_CSV_HEADERS}

def validate_trade_csv_bytes(data: bytes) -> tuple[bool, str]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return False, "not_utf8"
    rows = list(csv.reader(io.StringIO(text)))
    if not rows or rows[0] != TRADE_CSV_HEADERS:
        return False, "trade_csv_header_not_allowlist"
    reason_idx = TRADE_CSV_HEADERS.index("exit_reason")
    for row in rows[1:]:
        if len(row) != len(TRADE_CSV_HEADERS):
            return False, "trade_csv_row_width"
        if row[reason_idx] not in _ALLOWED_EXIT_REASONS:
            return False, "non_generic_exit_reason_in_trade_csv"
        for cell in row:
            if _CLOCK.search(cell):
                return False, "clock_time_in_trade_csv"
    # Scan everything except the validated generic exit_reason cells, so a
    # bare "Target" label passes while target levels/logic elsewhere fail.
    scrubbed = "\n".join(",".join(
        "" if i == reason_idx else cell for i, cell in enumerate(row))
        for row in rows).lower()
    for tok in _FORBIDDEN:
        if tok in scrubbed:
            return False, f"forbidden_trade_csv_token:{tok}"
    return True, "ok"

def trade_csv_gross(data: bytes) -> float:
    rows = list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))
    return round(sum(float(r["gross_pnl"] or 0) for r in rows), 2)
