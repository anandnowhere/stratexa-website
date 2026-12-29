import json

from stratexa_api import main as main_mod
from stratexa_api import portal_sync as sync_mod

ADMIN = {"X-Admin-Key": "test-admin-key"}


def _provision(client, username, strategies):
    r = client.post("/admin/customers", headers=ADMIN, json={
        "name": username, "username": username,
        "password": "temporary-test-password", "strategies": strategies})
    assert r.status_code == 200, r.text


def _payload(customer="Krishna", pnl=3968.25):
    return {
        "schema_version": 1, "customer": customer, "as_of": "2026-12-29T12:20:00+05:30",
        "account": {"available": True, "source": "broker_limits",
                    "capital_inr": 88947.76, "capital_source": "broker_cash_balance",
                    "cash_inr": 88947.76, "margin_available_inr": 75730.72,
                    "margin_used_inr": None, "peak_margin_inr": 12483.25,
                    "realised_pnl_today_inr": 5096.0, "unrealised_pnl_inr": 0.0,
                    "open_positions_count": 0, "position_value_inr": 0.0,
                    "as_of": "2026-12-29T12:20:00+05:30", "error": None,
                    "positions": [], "orders": []},
        "strategies": [{
            "strategy_key": "krishna-decay", "name": "Decay Momentum", "mode": "LIVE",
            "status": "IN_POSITION", "session_date": "2026-12-29",
            "as_of": "2026-12-29T12:20:00+05:30", "spot": 25327.7,
            "today": {"date": "2026-12-29", "pnl_inr": pnl, "realised_inr": 0.0,
                      "unrealised_inr": pnl, "wins": 0, "losses": 0,
                      "closed_count": 0, "open_count": 1},
            "open_legs": [{"instrument": "NIFTY29DEC26P25400", "option_type": "PE",
                           "strike": 25400, "side": "Long", "qty": 65,
                           "entry_price": 89.6, "ltp": 150.65, "pnl_inr": pnl,
                           "status": "open", "order_id": "123", "expiry": "29-DEC-2026",
                           "position_value_inr": 9792.25}],
            "closed_legs": [], "orders": [{"order_id": "123", "status": "COMPLETE"}],
            "position_value_inr": 9792.25, "lots": 1, "lot_size": 65,
            "deploy_date": "2026-11-15",
            "settings": {"current": {"lots": 1, "decay_trigger_pct": 10.0},
                         "editable": True, "write_back": "central_sync"},
            "config_public": {"hard_exit_time": "15:00:00"},
            "trades": [{"date": "2026-12-28", "pnl_inr": 3038.75, "instrument": "X"}],
            "daily_pnl": [{"date": "2026-12-28", "pnl": 3038.75},
                          {"date": "2026-12-24", "pnl": -2232.75}],
            "backtests": [{"id": "BT_1", "title": "Backtest", "kind": "backtest",
                           "summary": {"net_pnl_inr": 51767.35},
                           "files": [{"file_id": "abc123", "name": "report_BT_1.pdf",
                                      "kind": "pdf", "size_bytes": 10}]}],
            "notifications": [{"event_id": "krishna-decay:exit:1",
                               "time_ist": "2026-12-29T12:00:00+05:30", "level": "info",
                               "title": "Trade closed", "message": "Shoonya FN234755 closed",
                               "strategy_key": "krishna-decay"}],
        }],
        "notifications": [{"event_id": "krishna-decay:exit:1",
                           "time_ist": "2026-12-29T12:00:00+05:30", "level": "info",
                           "title": "Trade closed", "message": "Shoonya FN234755 closed",
                           "strategy_key": "krishna-decay"}],
    }


def test_sync_store_dashboard_detail_isolation(client, settings):
    _provision(client, "Krishna", [{
        "strategy_key": "krishna-decay", "name": "Decay Momentum", "mode": "LIVE",
        "section": "own", "portal_url": "https://krishna.stratexa.in",
        "settings_enabled": True,
        "settings_schema": [{"key": "lots", "label": "Lots", "type": "number", "min": 1, "max": 5}],
        "settings": {"lots": 1}}])
    _provision(client, "Sandip", [{
        "strategy_key": "sandip-1000", "name": "10:00 Short Straddle", "mode": "LIVE",
        "section": "own", "portal_url": "https://sandip.stratexa.in"}])

    app = client.app
    db = app.state.db
    krishna_id = db.one("SELECT id FROM customers WHERE username='Krishna'")["id"]
    stored = sync_mod.store_payload(db, krishna_id, _payload())
    sync_mod.record_sync_state(db, krishna_id, ok=True)
    assert stored["strategies"] == 1 and stored["notifications"] == 1
    # Idempotent re-store: no duplicate notifications.
    stored2 = sync_mod.store_payload(db, krishna_id, _payload())
    assert stored2["notifications"] == 0

    assert client.get("/customer/dashboard").status_code == 401
    assert client.post("/auth/login", json={"identifier": "Krishna",
                                            "password": "temporary-test-password"}).status_code == 200
    d = client.get("/customer/dashboard").json()
    assert "krishna.stratexa.in" not in json.dumps(d)
    assert "portal_url" not in json.dumps(d)
    assert "Shoonya" not in json.dumps(d) and "FN234755" not in json.dumps(d)
    s = d["summary"]
    assert s["capital_inr"] == 88947.76 and s["margin_available_inr"] == 75730.72
    assert s["margin_used_inr"] is None and s["peak_margin_inr"] == 12483.25
    assert s["today_pnl_inr"] == 3968.25 and s["live_pnl_inr"] == 3968.25
    assert s["open_positions"] == 1 and s["position_value_inr"] == 9792.25
    assert s["sync"]["status"] == "ok" and s["greeks"] is None
    assert d["sections"]["own"][0]["capital"]["scope"] == "account_shared"
    assert d["profile"]["member_since"] == "2026-11-15"
    assert d["profile"]["email_is_placeholder"] is True
    assert len(d["notifications"]) == 1

    detail = client.get("/customer/strategies/krishna-decay").json()
    assert detail["data_status"] == "synced"
    assert detail["positions"][0]["instrument"] == "NIFTY29DEC26P25400"
    assert detail["payoff"]["available"] is True
    assert detail["statistics"]["available"] is True
    assert detail["statistics"]["metrics"]["total_pnl"] == 806.0
    assert detail["backtests"][0]["files"][0]["file_id"] == "abc123"
    assert detail["settings"]["current"]["lots"] == 1
    assert client.get("/customer/strategies/sandip-1000").status_code == 404
    assert client.get("/customer/reports").json()["backtests"][0]["id"] == "BT_1"
    assert client.get("/customer/notifications").json()["count"] == 1
    profile = client.get("/customer/profile").json()["profile"]
    assert profile["services"][0]["strategy_key"] == "krishna-decay"

    client.post("/auth/logout")
    assert client.post("/auth/login", json={"identifier": "Sandip",
                                            "password": "temporary-test-password"}).status_code == 200
    d2 = client.get("/customer/dashboard").json()
    assert [x["strategy_key"] for x in d2["strategies"]] == ["sandip-1000"]
    assert d2["summary"]["capital_inr"] is None  # Krishna capital never leaks
    assert client.get("/customer/strategies/krishna-decay").status_code == 404
    assert client.get("/customer/reports/download",
                      params={"strategy_key": "sandip-1000", "file_id": "abc123"}).status_code == 404


def test_settings_writeback_and_squareoff_forwarding(client, monkeypatch):
    _provision(client, "Krishna", [{
        "strategy_key": "krishna-decay", "name": "Decay Momentum", "mode": "LIVE",
        "section": "own", "settings_enabled": True,
        "settings_schema": [{"key": "lots", "label": "Lots", "type": "number", "min": 1, "max": 5}],
        "settings": {"lots": 1}}])
    _provision(client, "Sandip", [{
        "strategy_key": "sandip-1000", "name": "10:00 Short Straddle", "mode": "LIVE",
        "section": "own", "settings_enabled": False}])
    client.app.state.portal_sync_targets = {
        "Krishna": {"url": "https://portal.example", "token": "t"},
        "Sandip": {"url": "https://portal2.example", "token": "t"}}
    calls = []

    def fake_post(target, path, body, timeout=20.0):
        calls.append((target["url"], path, body))
        if path.endswith("/settings"):
            if "portal2" in target["url"]:
                return 409, {"status": "unavailable", "message": "managed on server"}
            return 200, {"status": "synced", "settings": {"lots": body["settings"]["lots"]},
                         "message": "saved"}
        return 200, {"status": "submitted", "requested": [body["strategy_key"]],
                     "skipped_no_position": [], "message": "requested"}

    monkeypatch.setattr(sync_mod, "post_action", fake_post)
    assert client.post("/auth/login", json={"identifier": "Krishna",
                                            "password": "temporary-test-password"}).status_code == 200
    r = client.post("/customer/strategies/krishna-decay/settings",
                    json={"settings": {"lots": 2}, "confirm": True})
    assert r.status_code == 200 and r.json()["status"] == "synced"
    assert r.json()["settings"]["lots"] == 2
    r = client.post("/customer/square-off",
                    json={"strategy_key": "krishna-decay", "confirm": True})
    assert r.status_code == 200 and r.json()["requested"] == ["krishna-decay"]
    assert "portal" not in json.dumps(r.json()).lower().replace("portal_sync", "")
    client.post("/auth/logout")

    assert client.post("/auth/login", json={"identifier": "Sandip",
                                            "password": "temporary-test-password"}).status_code == 200
    got = client.get("/customer/strategies/sandip-1000/settings")
    assert got.status_code == 200 and got.json()["editable"] is False
    r = client.post("/customer/strategies/sandip-1000/settings",
                    json={"settings": {"lots": 2}, "confirm": True})
    assert r.status_code == 409 and r.json()["status"] == "unavailable"


def test_squareoff_unconfigured_is_honest_409(client):
    _provision(client, "Krishna", [{
        "strategy_key": "krishna-decay", "name": "Decay Momentum", "mode": "LIVE",
        "section": "own", "portal_url": "https://krishna.stratexa.in"}])
    assert client.post("/auth/login", json={"identifier": "Krishna",
                                            "password": "temporary-test-password"}).status_code == 200
    r = client.post("/customer/square-off", json={"confirm": True})
    assert r.status_code == 409
    assert "portal_urls" not in r.json() and "krishna.stratexa.in" not in r.text


def test_parse_targets_and_market_hours():
    import os
    os.environ["PORTAL_SYNC_TOKEN_KRISHNA"] = "secret-value"
    targets = sync_mod.parse_targets("Krishna=https://krishna.stratexa.in,Bad=http://x")
    assert list(targets) == ["Krishna"] and targets["Krishna"]["token"] == "secret-value"
    from datetime import datetime
    from zoneinfo import ZoneInfo
    ist = ZoneInfo("Asia/Kolkata")
    assert sync_mod.market_open(datetime(2026, 12, 29, 12, 0, tzinfo=ist)) is True
    assert sync_mod.market_open(datetime(2026, 12, 29, 20, 0, tzinfo=ist)) is False

def test_next_day_waiting_preserves_final_snapshot(client):
    _provision(client, "Krishna", [{"strategy_key": "krishna-decay", "name": "Decay Momentum",
                                   "mode": "LIVE", "section": "own"}])
    db = client.app.state.db
    kid = db.one("SELECT id FROM customers WHERE username='Krishna'")["id"]
    sync_mod.store_payload(db, kid, _payload(pnl=4264.0))
    nxt = _payload(pnl=None)
    nxt["as_of"] = "2026-12-29T20:32:00+05:30"
    nxt["account"] = {**nxt["account"], "capital_inr": None, "margin_available_inr": None}
    s = nxt["strategies"][0]
    s["session_date"] = "2999-01-01"; s["status"] = "WAITING_FOR_ENTRY"
    s["today"] = {"date": "2999-01-01", "pnl_inr": None}
    s["open_legs"] = []; s["closed_legs"] = []
    sync_mod.store_payload(db, kid, nxt)
    assert client.post("/auth/login", json={"identifier": "Krishna",
                                            "password": "temporary-test-password"}).status_code == 200
    d = client.get("/customer/dashboard").json()
    assert d["summary"]["today_pnl_inr"] == 4264.0
    assert d["summary"]["capital_inr"] == 88947.76
    assert d["strategies"][0]["session_date"] == "2026-12-29"
