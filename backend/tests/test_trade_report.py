import csv, hashlib, io, json, pathlib
from stratexa_api.services import ManifestStore
from stratexa_api.trade_report import (TRADE_CSV_HEADERS,
    generate_customer_trade_csv, validate_trade_csv_bytes)

ROWS = [
    {"entry_time": "2026-12-30 09:30:00", "instrument": "NIFTY05JAN27C25300",
     "expiry": "05-JAN-2027", "side": "SELL", "qty": 260,
     "entry_price": 192.20, "exit_price": 83.90, "pnl": 13754.00,
     "status": "Closed", "exit_reason": "EOD square-off at 15:29",
     "spot_at_entry": 26100, "order_id": "x1", "client_id": "c1",
     "target": 50, "sl_trigger": 250},
    {"entry_date": "2026-12-29", "instrument": "NIFTY30DEC26P26000",
     "side": "BUY", "qty": 65, "entry_price": 100, "exit_price": 90,
     "pnl": -650, "status": "Closed", "exit_reason": "SL hit"},
    # zero-quote expired-contract bug leg: excluded
    {"entry_date": "2026-12-30", "instrument": "NIFTY29DEC26C26000",
     "side": "SELL", "qty": 65, "entry_price": 0, "exit_price": 0,
     "pnl": 0, "status": "Closed"},
]

def test_sanitize_allowlist_leak_and_parity():
    data, meta = generate_customer_trade_csv(ROWS)
    assert meta["rows"] == 2 and meta["leak_scan_passed"]
    assert meta["gross_pnl"] == 13104.00
    rows = list(csv.DictReader(io.StringIO(data.decode())))
    assert list(rows[0]) == TRADE_CSV_HEADERS
    assert rows[1]["instrument"] == "NIFTY05JAN27C25300"
    assert rows[1]["exit_reason"] == "Square-off"
    assert rows[0]["exit_reason"] == "Stop Loss"
    text = data.decode().lower()
    for bad in ("spot", "order_id", "client", "target", "sl_trigger",
                "09:30", "15:29"):
        assert bad not in text
    assert validate_trade_csv_bytes(data) == (True, "ok")
    assert not validate_trade_csv_bytes(b"entry_date,spot\n2026-01-01,1\n")[0]

def test_manifest_trades_parity_gate(tmp_path):
    root = tmp_path / "report_pipeline"; (root / "customer" / "trades").mkdir(parents=True)
    data, meta = generate_customer_trade_csv(ROWS)
    f = root / "customer" / "trades" / "strat_4l_QUAD_Full_Trades.csv"
    f.write_bytes(data)
    def manifest(gross):
        entry = {"code": "QUAD", "status": "OK",
                 "leak_scan": {"passed": True},
                 "metrics": {"gross_pnl": gross},
                 "paths": {"customer_trade_csv": str(f)},
                 "files": {"customer_trade_csv": {
                     "sha256": hashlib.sha256(data).hexdigest(),
                     "private": False}}}
        (root / "manifest.json").write_text(json.dumps(
            {"strategies": {"strat_4l": entry}}))
    manifest(13104.00)
    found = ManifestStore(root / "manifest.json").get_customer_file("strat_4l", "trades")
    assert found is not None and found.path == f.resolve()
    manifest(999.00)  # parity mismatch: never served
    assert ManifestStore(root / "manifest.json").get_customer_file(
        "strat_4l", "trades") is None


def test_generic_target_exit_reason_passes_leak_scan():
    rows = [dict(ROWS[0], exit_reason="Target hit at 50 pts")]
    data, meta = generate_customer_trade_csv(rows)
    assert meta["leak_scan_passed"], meta
    parsed = list(csv.DictReader(io.StringIO(data.decode())))
    assert parsed[0]["exit_reason"] == "Target"
    assert validate_trade_csv_bytes(data) == (True, "ok")
    # Non-generic reason text / target logic still rejected.
    bad = data.replace(b",Target\n", b",Target 50 rule\n")
    assert not validate_trade_csv_bytes(bad)[0]
