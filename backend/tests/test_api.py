import hashlib, hmac, json
from conftest import register
from stratexa_api import main as main_mod

def test_health_and_cors(client):
    assert client.get("/health").json()["status"] == "ok"
    r = client.options("/auth/login", headers={"Origin": "https://www.stratexa.in",
        "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") == "https://www.stratexa.in"
    r2 = client.options("/auth/login", headers={"Origin": "https://evil.example",
        "Access-Control-Request-Method": "POST"})
    assert r2.headers.get("access-control-allow-origin") != "https://evil.example"

def test_register_login_wrong_password_and_me(client):
    register(client)
    assert client.get("/auth/me").json()["email"] == "a@example.com"
    client.post("/auth/logout")
    assert client.get("/auth/me").status_code == 401
    assert client.post("/auth/login", json={"email": "a@example.com", "password": "wrong password"}).status_code == 401
    assert client.post("/auth/login", json={"email": "a@example.com", "password": "correct horse battery"}).status_code == 200

def test_google_disabled(client):
    assert client.post("/auth/google", json={"credential": "x"*30}).status_code == 503

def test_google_configured(client, settings, monkeypatch):
    settings2 = settings.__class__(**{**settings.__dict__, "google_client_id": "client-123"})
    from fastapi.testclient import TestClient
    async def fake_verify(s, credential):
        assert s.google_client_id == "client-123"
        return {"sub": "g1", "email": "g@example.com", "name": "G"}
    monkeypatch.setattr(main_mod, "verify_google_id_token", fake_verify)
    with TestClient(main_mod.create_app(settings2)) as c:
        r = c.post("/auth/google", json={"credential": "test-token-123"})
        assert r.status_code == 200 and r.json()["customer"]["email"] == "g@example.com"

def test_monthly_lock_and_admin_grant(client):
    r = client.get("/reports/APEX/monthly")
    assert r.status_code == 200
    assert all(x["ym"] != "2020-01" for x in r.json()["monthly_returns"])
    assert client.get("/reports/APEX").status_code == 401
    register(client)
    assert client.get("/reports/APEX").status_code == 403
    h = {"X-Admin-Key": "test-admin-key"}
    assert client.post("/admin/entitlements", headers=h,
        json={"customer_email": "a@example.com", "strategy_id": "strat_2"}).status_code == 200
    full = client.get("/reports/APEX/monthly").json()
    assert {x["ym"] for x in full["monthly_returns"]} == {"2020-01", "2999-01"}
    assert client.get("/reports/APEX").status_code == 200

def test_admin_confirm_and_payment_replay(client):
    register(client, "a@example.com"); client.post("/auth/logout"); register(client, "b@example.com")
    h = {"X-Admin-Key": "test-admin-key"}
    body = {"customer_email": "a@example.com", "strategy_id": "strat_2", "razorpay_payment_id": "pay_test123"}
    assert client.post("/admin/payments/confirm", headers=h, json=body).status_code == 200
    replay = {**body, "customer_email": "b@example.com"}
    assert client.post("/admin/payments/confirm", headers=h, json=replay).status_code == 409
    assert client.post("/admin/payments/confirm", json=body).status_code == 403

def test_webhook_signature_idempotency_and_grant(client, settings):
    register(client)
    # Recreate app with webhook secret + known customer id 1
    s2 = settings.__class__(**{**settings.__dict__, "razorpay_webhook_secret": "whsec"})
    from fastapi.testclient import TestClient
    payload = {"event": "payment.captured", "payload": {"payment": {"entity": {
        "id": "pay_hook123", "order_id": "order_1", "amount": 24900, "currency": "INR",
        "status": "captured", "notes": {"customer_id": "1", "strategy_id": "strat_2"}}}}}
    raw = json.dumps(payload).encode()
    sig = hmac.new(b"whsec", raw, hashlib.sha256).hexdigest()
    with TestClient(main_mod.create_app(s2)) as c:
        assert c.post("/webhooks/razorpay", content=raw, headers={"x-razorpay-signature": "bad"}).status_code == 400
        # login as existing customer in same DB
        assert c.post("/auth/login", json={"email": "a@example.com", "password": "correct horse battery"}).status_code == 200
        assert c.post("/webhooks/razorpay", content=raw, headers={"x-razorpay-signature": sig, "x-razorpay-event-id": "evt1"}).status_code == 200
        assert c.post("/webhooks/razorpay", content=raw, headers={"x-razorpay-signature": sig, "x-razorpay-event-id": "evt1"}).json()["status"] == "duplicate_ignored"
        assert c.get("/customer/entitlements").json()["entitlements"][0]["strategy_id"] == "strat_2"

def test_unlock_verify_not_configured_and_leads(client):
    register(client)
    # Phone verification gate comes before Razorpay configuration
    assert client.post("/payments/unlock-order", json={"strategy_id": "strat_2"}).status_code == 403
    code=client.post("/customer/phone/start",json={"phone":"+919999999999"}).json()["code"]
    client.post("/admin/phone-verifications/confirm",headers={"X-Admin-Key":"test-admin-key"},
                json={"customer_email":"a@example.com","code":code})
    assert client.post("/payments/unlock-order", json={"strategy_id": "strat_2"}).status_code == 503
    assert client.post("/payments/unlock-verify",
        json={"strategy_id": "strat_2", "razorpay_payment_id": "pay_fake123"}).status_code == 503
    r = client.post("/leads", json={"name": "Lead", "email": "lead@example.com", "message": "Interested"})
    assert r.status_code == 201
    assert client.get("/admin/leads", headers={"X-Admin-Key": "test-admin-key"}).json()["leads"]

def test_password_reset_admin_code(client):
    register(client); client.post("/auth/logout")
    assert client.post("/auth/password-reset/request", json={"email": "a@example.com"}).status_code == 200
    code = client.post("/admin/password-reset-code", headers={"X-Admin-Key": "test-admin-key"},
                       json={"email": "a@example.com"}).json()["reset_token"]
    assert client.post("/auth/password-reset/confirm",
        json={"token": code, "password": "new correct password"}).status_code == 200
    assert client.post("/auth/login", json={"email": "a@example.com", "password": "new correct password"}).status_code == 200

def test_rate_limit(settings):
    from fastapi.testclient import TestClient
    s2 = settings.__class__(**{**settings.__dict__, "auth_rate_limit_per_minute": 2})
    with TestClient(main_mod.create_app(s2)) as c:
        codes = [c.post("/auth/login", json={"email": "x@example.com", "password": "nope-nope"}).status_code for _ in range(3)]
    assert codes[-1] == 429

def test_report_files_entitled_only(client):
    assert client.get("/reports/APEX/files/csv").status_code == 401
    register(client)
    assert client.get("/reports/APEX/files/csv").status_code == 403
    h = {"X-Admin-Key": "test-admin-key"}
    client.post("/admin/entitlements", headers=h,
                json={"customer_email": "a@example.com", "strategy_id": "strat_2"})
    full = client.get("/reports/APEX").json()
    assert "risk_detail" in full and "worst_month" in full["risk_detail"]
    assert full["strategy"]["equity_curve"] and full["history"]["has_csv_file"]
    assert "csv_url" not in full["history"] and "pdf_url" not in full["history"]
    csv = client.get("/reports/APEX/files/csv")
    assert csv.status_code == 200 and "2020-01-01" in csv.text
    # Raw imported CSV paused: interim day-level only, no spot/strike/prices.
    for leak in ("spot", "Spot", "24900", "25100", "25000", "entry_price", "exit_price", "instrument"):
        assert leak not in csv.text, leak
        assert leak not in json.dumps(full), leak
    assert "session_pnl_inr" in csv.text
    assert client.get("/reports/APEX/files/pdf").status_code == 200
    assert client.get("/reports/APEX/files/xlsx").status_code == 404
    assert client.get("/health/ready").json()["private_data_available"] is True

def test_private_data_unavailable_honest_state(settings, tmp_path):
    from fastapi.testclient import TestClient
    s2 = settings.__class__(**{**settings.__dict__,
        "private_data_dir": str(tmp_path / "not-imported"),
        "report_summary_path": "", "report_history_dir": "", "report_files_dir": ""})
    with TestClient(main_mod.create_app(s2)) as c:
        r = c.get("/reports/APEX/monthly")
        assert r.status_code == 503 and r.json()["status"] == "private_data_unavailable"
        assert r.json()["monthly_returns"] == []
        assert c.get("/health/ready").json()["private_data_available"] is False

def test_production_refuses_public_private_path(settings, tmp_path):
    from fastapi.testclient import TestClient
    public_summary = tmp_path / "public" / "portal_summary.json"
    public_summary.parent.mkdir()
    public_summary.write_text('{"strategies": []}')
    s2 = settings.__class__(**{**settings.__dict__, "app_env": "production",
        "report_summary_path": str(public_summary)})
    with TestClient(main_mod.create_app(s2)) as c:
        assert c.get("/reports/APEX/monthly").status_code == 503
        assert c.get("/health/ready").json()["private_data_available"] is False

def test_username_customer_isolation_and_squareoff(client):
    h={"X-Admin-Key":"test-admin-key"}
    for username,strategies in [
        ("Krishna",[{"strategy_key":"krishna-decay","name":"Decay Momentum","mode":"LIVE","portal_url":"https://krishna.stratexa.in"}]),
        ("Sandip",[{"strategy_key":"sandip-1000","name":"10:00 Short Straddle","mode":"LIVE","portal_url":"https://sandip.stratexa.in"}])]:
        r=client.post("/admin/customers",headers=h,json={"name":username,"username":username,"password":"temporary-test-password","strategies":strategies})
        assert r.status_code==200, r.text
    assert client.post("/customer/square-off",json={"confirm":True}).status_code==401
    assert client.post("/auth/login",json={"identifier":"Krishna","password":"temporary-test-password"}).status_code==200
    d=client.get("/customer/dashboard").json()
    assert [x["strategy_key"] for x in d["strategies"]]==["krishna-decay"]
    assert client.post("/customer/square-off",json={"confirm":False}).status_code==400
    r=client.post("/customer/square-off",json={"confirm":True})
    assert r.status_code==409 and "portal_urls" not in r.json() and "krishna.stratexa.in" not in r.text
    client.post("/auth/logout")
    assert client.post("/auth/login",json={"identifier":"Sandip","password":"temporary-test-password"}).status_code==200
    assert [x["strategy_key"] for x in client.get("/customer/dashboard").json()["strategies"]]==["sandip-1000"]

def test_register_with_chosen_username_and_phone(client):
    r = client.post("/auth/register", json={"name": "New User", "email": "new@example.com",
        "password": "correct horse battery", "username": "new_trader", "phone": "+919999999999"})
    assert r.status_code == 200, r.text
    assert r.json()["customer"]["username"] == "new_trader"
    client.post("/auth/logout")
    assert client.post("/auth/login", json={"identifier": "new_trader", "password": "correct horse battery"}).status_code == 200
    assert r.json()["customer"]["phone_verification_required"] is True

def test_phone_mandatory_and_whatsapp_pending_flow(client):
    # No phone -> cannot register
    r=client.post("/auth/register",json={"name":"No Phone","email":"np@example.com","password":"correct horse battery"})
    assert r.status_code==422
    register(client,"phone@example.com")
    me=client.get("/auth/me").json()
    assert me["phone_verification_required"] is True and me["phone_verified"] is False
    # Purchase blocked while unverified (before Razorpay config check)
    assert client.post("/payments/unlock-order",json={"strategy_id":"strat_2"}).status_code==403
    start=client.post("/customer/phone/start",json={"phone":"9999999999"})
    assert start.status_code==200, start.text
    body=start.json(); assert body["status"]=="pending" and len(body["code"])==6
    assert "wa.me/919150087233" in body["whatsapp_url"] and "No OTP has been sent" in body["message"]
    assert client.get("/customer/phone/status").json()["phone_verification_status"]=="pending"
    h={"X-Admin-Key":"test-admin-key"}
    assert client.post("/admin/phone-verifications/confirm",headers=h,
        json={"customer_email":"phone@example.com","code":"000000" if body["code"]!="000000" else "111111"}).status_code==400
    ok=client.post("/admin/phone-verifications/confirm",headers=h,
        json={"customer_email":"phone@example.com","code":body["code"]})
    assert ok.status_code==200 and ok.json()["customer"]["phone_verified"] is True
    assert client.get("/auth/me").json()["phone_verification_required"] is False

def test_google_new_account_phone_incomplete(client, settings, monkeypatch):
    settings2=settings.__class__(**{**settings.__dict__,"google_client_id":"client-123"})
    from fastapi.testclient import TestClient
    async def fake_verify(s, credential): return {"sub":"g9","email":"g9@example.com","name":"G9"}
    monkeypatch.setattr(main_mod,"verify_google_id_token",fake_verify)
    with TestClient(main_mod.create_app(settings2)) as c:
        r=c.post("/auth/google",json={"credential":"test-token-123"})
        assert r.status_code==200
        cust=r.json()["customer"]
        assert cust["phone_verification_required"] is True and cust["phone_verified"] is False
        assert c.get("/customer/dashboard").json()["profile"]["phone_verification_required"] is True

def test_deployed_dashboard_sections_settings_isolation(client):
    h={"X-Admin-Key":"test-admin-key"}
    krishna=[{"strategy_key":"krishna-decay","name":"Decay Momentum","mode":"LIVE","section":"own",
      "broker":"Shoonya","capital_inr":500000,"portal_url":"https://krishna.stratexa.in",
      "settings_enabled":True,
      "settings_schema":[{"key":"lots","label":"Lots","type":"number","min":1,"max":5},
                         {"key":"hard_exit_time","label":"Hard exit","type":"time"}],
      "settings":{"lots":1,"hard_exit_time":"15:10"},
      "snapshot":{"pnl_inr":2055,"as_of":"2026-12-24","metrics":{"win_rate":65.9},
                  "positions":[{"instrument":"TEST","ltp":10}],"trades":[{"date":"2026-12-24","pnl_inr":2055}]}},
     {"strategy_key":"krishna-s2","name":"Strategy 2 Momentum","mode":"PAPER","section":"own",
      "portal_url":"https://krishna.stratexa.in","snapshot":{"pnl_inr":-100}}]
    sandip=[{"strategy_key":"sandip-1000","name":"10:00 Short Straddle","mode":"LIVE","section":"subscribed",
      "portal_url":"https://sandip.stratexa.in","snapshot":{"pnl_inr":1228.5}}]
    for username,strategies in [("Krishna",krishna),("Sandip",sandip)]:
        r=client.post("/admin/customers",headers=h,json={"name":username,"username":username,
            "password":"temporary-test-password","strategies":strategies})
        assert r.status_code==200,r.text
    assert client.post("/auth/login",json={"identifier":"Krishna","password":"temporary-test-password"}).status_code==200
    d=client.get("/customer/dashboard").json()
    assert [x["strategy_key"] for x in d["sections"]["own"]]==["krishna-decay","krishna-s2"]
    assert d["sections"]["subscribed"]==[] and d["aggregate"]["known_pnl_inr"]==1955
    detail=client.get("/customer/strategies/krishna-decay")
    assert detail.status_code==200 and detail.json()["metrics"]["win_rate"]==65.9
    assert client.get("/customer/strategies/sandip-1000").status_code==404
    assert client.post("/customer/strategies/krishna-decay/settings",
        json={"settings":{"lots":2},"confirm":False}).status_code==400
    assert client.post("/customer/strategies/krishna-decay/settings",
        json={"settings":{"lots":99},"confirm":True}).status_code==422
    assert client.post("/customer/strategies/krishna-decay/settings",
        json={"settings":{"broker_password":"x"},"confirm":True}).status_code==422
    ok=client.post("/customer/strategies/krishna-decay/settings",
        json={"settings":{"lots":2,"hard_exit_time":"15:15"},"confirm":True})
    assert ok.status_code==200 and ok.json()["status"]=="pending_portal_sync"
    s2s=client.get("/customer/strategies/krishna-s2/settings"); assert s2s.status_code==200 and s2s.json()["editable"] is False
    # Per-strategy square-off is portal-confirmed (portal exit is account-wide), audited, own portal only
    r=client.post("/customer/square-off",json={"strategy_key":"krishna-decay","confirm":True})
    assert r.status_code==409 and "portal_urls" not in r.json() and "krishna.stratexa.in" not in r.text
    client.post("/auth/logout")
    assert client.post("/auth/login",json={"identifier":"Sandip","password":"temporary-test-password"}).status_code==200
    d=client.get("/customer/dashboard").json()
    assert [x["strategy_key"] for x in d["strategies"]]==["sandip-1000"]
    assert client.get("/customer/strategies/krishna-decay").status_code==404
    sss=client.get("/customer/strategies/sandip-1000/settings"); assert sss.status_code==200 and sss.json()["editable"] is False

def _provision(client, username, strategies):
    r = client.post("/admin/customers", headers={"X-Admin-Key": "test-admin-key"},
                    json={"name": username, "username": username,
                          "password": "temporary-test-password", "strategies": strategies})
    assert r.status_code == 200, r.text
    return r
def _login(client, username):
    client.post("/auth/logout")
    assert client.post("/auth/login", json={"identifier": username,
                       "password": "temporary-test-password"}).status_code == 200

def test_strategy_notes_isolation_and_snapshot_merge(client):
    snap = {"notes": [{"title": "Desk note", "body": "From snapshot"}]}
    for username in ("NoteA", "NoteB"):
        _provision(client, username, [{"strategy_key": "shared-key", "name": "Shared",
                                       "snapshot": snap}])
    _login(client, "NoteA")
    created = client.post("/customer/strategies/shared-key/notes",
                          json={"title": "My note", "body": "Watch expiry"})
    assert created.status_code == 201, created.text
    note_id = created.json()["note"]["id"]
    assert created.json()["note"]["source"] == "user"
    notes = client.get("/customer/strategies/shared-key").json()["notes"]
    assert {(n["title"], n["source"]) for n in notes} == {("My note", "user"), ("Desk note", "snapshot")}
    assert client.post("/customer/strategies/shared-key/notes",
                       json={"title": " ", "body": ""}).status_code == 422
    assert client.post("/customer/strategies/not-assigned/notes",
                       json={"title": "x", "body": "y"}).status_code == 404
    _login(client, "NoteB")
    b_notes = client.get("/customer/strategies/shared-key").json()["notes"]
    assert [n["title"] for n in b_notes] == ["Desk note"]  # A's persisted note never leaks
    assert client.delete(f"/customer/strategies/shared-key/notes/{note_id}").status_code == 404
    _login(client, "NoteA")
    assert client.delete(f"/customer/strategies/shared-key/notes/{note_id}").status_code == 200
    assert [n["title"] for n in client.get("/customer/strategies/shared-key").json()["notes"]] == ["Desk note"]
    assert client.delete(f"/customer/strategies/shared-key/notes/{note_id}").status_code == 404

def test_statistics_from_real_daily_series_and_payoff(client):
    pnls = [100, -50, 200, -20, 150] * 5  # 25 sessions, total 1900, 15 wins
    daily = [{"date": f"2026-01-{d:02d}", "pnl": p} for d, p in enumerate(pnls, start=1)]
    daily.append({"date": "2026-01-25", "pnl": 150})  # duplicate day de-dupes (last wins, same value)
    _provision(client, "StatsUser", [{
        "strategy_key": "stats-key", "name": "Stats", "capital_inr": 100000,
        "description": "Daily stats strategy",
        "snapshot": {"daily_pnl": daily, "spot": 25000,
                     "alerts": [{"title": "Margin ok"}],
                     "mtm_series": [{"time": "09:20", "pnl": 10}],
                     "candles": [{"time": "09:15", "close": 25000}],
                     "positions": [
                         {"instrument": "NIFTY 25000 CE", "strike": 25000, "option_type": "CE",
                          "qty": -50, "entry_price": 100, "spot_in": 24900, "spot_out": 25100},
                         {"instrument": "NIFTY 25000 PE", "strike": 25000, "option_type": "PE",
                          "side": "sell", "qty": 50, "entry_price": 90}]}}])
    _login(client, "StatsUser")
    detail = client.get("/customer/strategies/stats-key").json()
    assert detail["description"] == "Daily stats strategy"
    assert detail["notifications"] == detail["alerts"] == [{"title": "Margin ok"}]
    assert detail["candles"] and detail["position_drawers"]["candles"] == detail["candles"]
    assert "spot_in" not in json.dumps(detail) and "spot_out" not in json.dumps(detail)
    st = detail["statistics"]
    assert st["available"] is True and st["locked"] is False and st["sessions"] == 25
    assert st["basis"] == "Gross, before charges"
    assert st["period"] == {"from": "2026-01-01", "to": "2026-01-25"}
    m = st["metrics"]
    assert m["total_pnl"] == 1900 and m["win_rate_pct"] == 60
    assert m["profit_factor"] == round(2250 / 350, 4)
    assert m["best_day"] == {"date": "2026-01-03", "pnl": 200}
    assert m["worst_day"]["pnl"] == -50 and m["max_drawdown_inr"] <= 0
    assert m["max_drawdown_pct"] == round(-100 * abs(m["max_drawdown_inr"]) / 100000, 2)
    assert m["roc_pct"] == 1.9 and m["max_consec_wins"] == 2 and m["max_consec_losses"] == 1
    assert st["daily"][-1]["cumulative"] == 1900 and len(st["calendar"]) == 25
    assert st["monthly"] == [{"ym": "2026-01", "pnl": 1900, "days": 25, "wins": 15}]
    assert sum(b["count"] for b in st["distribution"]) == 25
    assert len(st["rolling_sharpe"]) == 6 and st["weekday"]
    assert st["grade"] in {"A", "B", "C", "D", "E"} and "Sharpe" in st["grade_formula"]
    assert st["cost_lab"]["available"] is False  # no fills/costs in snapshot: not estimated
    assert detail["intraday"]["available"] is True and detail["intraday"]["series"]
    payoff = detail["payoff"]
    assert payoff["available"] is True and "spot" not in payoff  # spot keys stripped from all API payloads
    at_spot = next(p for p in payoff["points"] if p["underlying"] == 25000)
    assert at_spot["pnl"] == 50 * (100 + 90)  # short straddle keeps both premiums at strike
    assert {leg["side"] for leg in payoff["legs"]} == {"Short"}

def test_payoff_unavailable_and_cost_lab_only_with_costs(client):
    _provision(client, "PayoffUser", [{
        "strategy_key": "bare-key", "name": "Bare",
        "snapshot": {"positions": [{"instrument": "NIFTY CE", "qty": -50}],
                     "trades": [{"date": "2026-01-05", "pnl": 500, "charges": 40, "brokerage": 20}],
                     "gross_pnl": 500}}])
    _login(client, "PayoffUser")
    detail = client.get("/customer/strategies/bare-key").json()
    assert detail["payoff"]["available"] is False and "missing" in detail["payoff"]["reason"]
    assert detail["payoff"]["points"] == []
    cost = detail["statistics"]["cost_lab"]
    assert cost["available"] is True and cost["total_costs_inr"] == 60 and cost["net_pnl_inr"] == 440
    assert detail["statistics"]["grade"] == "—"  # <20 sessions: insufficient, not graded

def test_locked_statistics_no_detailed_leak_and_broker_sanitization(client):
    _provision(client, "LockedUser", [{
        "strategy_key": "locked-key", "name": "Locked", "broker": "Fyers", "status": "archived",
        "snapshot": {"report_strategy_id": "strat_2", "source": "Fyers",
                     "source_label": "Rebuilt from Fyers historical prices",
                     "notes": ["Synced via Fyers feed"], "shared": True}}])
    _login(client, "LockedUser")
    dashboard = client.get("/customer/dashboard").json()
    assert dashboard["aggregate"]["archived_count"] == 1
    assert dashboard["aggregate"]["shared_count"] == 1
    assert "Fyers" not in json.dumps(dashboard)
    assert "broker" not in dashboard["strategies"][0]
    assert "portal_url" not in dashboard["strategies"][0]
    detail = client.get("/customer/strategies/locked-key").json()
    assert "Fyers" not in json.dumps(detail)
    assert detail["strategy"]["snapshot"]["source_label"] == "Rebuilt from historical market prices"
    st = detail["statistics"]
    assert st["available"] is False and st["locked"] is True and st["unlock_price_inr"] == 249
    assert st["sessions"] == 10 and st["period"] == {"from": "2020-01", "to": "2999-01"}
    assert st["current_month"] is None and st["monthly"] == []  # neither fixture month is current
    assert all(v is None for v in st["metrics"].values())  # no worst day/DD/streak leak
    assert st["daily"] == [] and st["calendar"] == [] and st["rolling_sharpe"] == []
    assert detail["reports"][-1]["locked"] is True
    # ₹249 entitlement (admin grant stands in for payment) unlocks report statistics.
    h = {"X-Admin-Key": "test-admin-key"}
    email = client.get("/auth/me").json()["email"]
    assert client.post("/admin/entitlements", headers=h,
                       json={"customer_email": email, "strategy_id": "strat_2"}).status_code == 200
    unlocked = client.get("/customer/strategies/locked-key").json()["statistics"]
    assert unlocked["available"] is True and unlocked["locked"] is False
    assert unlocked["source"] == "entitled_report" and unlocked["sessions"] == 1
    assert unlocked["metrics"]["total_pnl"] == 111 and unlocked["grade"] == "—"

def test_profile_email_password_change_sessions_logout_all(client):
    register(client)
    r = client.post("/customer/profile/email", json={"email": "new@example.com"})
    assert r.status_code == 200 and r.json()["profile"]["email"] == "new@example.com"
    assert r.json()["profile"]["email_is_placeholder"] is False
    assert client.post("/customer/profile/email", json={"email": "x@customers.stratexa.in"}).status_code == 422
    # duplicate email rejected
    register(client, email="b@example.com")
    assert client.post("/customer/profile/email", json={"email": "new@example.com"}).status_code == 409
    # password change: wrong current, then correct; other sessions revoked
    assert client.post("/auth/password/change", json={
        "current_password": "wrong", "new_password": "new correct horse"}).status_code == 401
    r = client.post("/auth/password/change", json={
        "current_password": "correct horse battery", "new_password": "new correct horse"})
    assert r.status_code == 200, r.text
    sessions = client.get("/auth/sessions").json()["sessions"]
    assert len(sessions) == 1 and sessions[0]["current"] is True
    assert "token_hash" not in str(sessions)
    assert client.get("/auth/me").status_code == 200  # current session kept
    assert client.post("/auth/logout-all").status_code == 200
    assert client.get("/auth/me").status_code == 401
    # unauthenticated account endpoints
    assert client.post("/customer/profile/email", json={"email": "z@example.com"}).status_code == 401
    assert client.get("/auth/sessions").status_code == 401

def test_phone_gate_purchase_only_admin_desk_and_no_downgrade(client):
    register(client,"desk-flow@example.com")
    # Browsing/dashboard APIs stay open while unverified; purchase is gated.
    assert client.get("/customer/dashboard").status_code==200
    assert client.post("/payments/unlock-order",json={"strategy_id":"strat_2"}).status_code==403
    start=client.post("/customer/phone/start",json={"phone":"9999999999"}).json()
    h={"X-Admin-Key":"test-admin-key"}
    pending=client.get("/admin/phone-verifications",headers=h).json()["pending"]
    mine=[x for x in pending if x["email"]=="desk-flow@example.com"]
    assert len(mine)==1 and mine[0]["phone"]=="+919999999999"
    # Non-admin cannot list/confirm.
    assert client.get("/admin/phone-verifications").status_code==403
    ok=client.post("/admin/phone-verifications/confirm",headers=h,
        json={"customer_id":mine[0]["customer_id"],"code":start["code"]})
    assert ok.status_code==200 and ok.json()["customer"]["phone_verified"] is True
    assert client.get("/customer/phone/status").json()["phone_verification_required"] is False
    # Re-submitting form (even another number) must not downgrade verified.
    again=client.post("/customer/phone/start",json={"phone":"8888888888"})
    assert again.status_code==200 and again.json()["phone_verified"] is True
    assert client.get("/auth/me").json()["phone_verification_required"] is False

def test_admin_phone_reject_then_new_code(client):
    register(client,"reject-flow@example.com")
    start=client.post("/customer/phone/start",json={"phone":"9999999999"}).json()
    h={"X-Admin-Key":"test-admin-key"}
    rej=client.post("/admin/phone-verifications/reject",headers=h,
        json={"customer_email":"reject-flow@example.com","reason":"number mismatch"})
    assert rej.status_code==200 and rej.json()["status"]=="rejected"
    assert client.get("/customer/phone/status").json()["phone_verification_status"]=="unverified"
    assert client.post("/admin/phone-verifications/confirm",headers=h,
        json={"customer_email":"reject-flow@example.com","code":start["code"]}).status_code==400

def test_report_files_generated_when_import_missing(settings, tmp_path):
    """Entitled customer must not get private_data_unavailable when the
    imported PDF/CSV file is absent but private history exists."""
    from fastapi.testclient import TestClient
    import pathlib
    files = pathlib.Path(settings.report_files_dir)
    (files / "APEX_Report.pdf").unlink()
    (files / "APEX_Trades.csv").unlink()
    with TestClient(main_mod.create_app(settings)) as c:
        assert c.get("/reports/APEX/files/pdf").status_code == 401
        register(c)
        assert c.get("/reports/APEX/files/pdf").status_code == 403
        h = {"X-Admin-Key": "test-admin-key"}
        c.post("/admin/entitlements", headers=h,
               json={"customer_email": "a@example.com", "strategy_id": "strat_2"})
        full = c.get("/reports/APEX").json()
        assert full["history"]["has_pdf_file"] and full["history"]["has_csv_file"]
        pdf = c.get("/reports/APEX/files/pdf")
        assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
        assert b"APEX" in pdf.content and len(pdf.content) > 500
        csv_r = c.get("/reports/APEX/files/csv")
        assert csv_r.status_code == 200 and "2020-01-01" in csv_r.text
        assert "111" in csv_r.text and "spot" not in csv_r.text.lower()

def test_current_trades_public_and_parser_strips_private(client):
    # Public current session; internal feed absent in tests -> 503, not 401.
    assert client.get("/public/strategies/strat_2/current-trades").status_code == 503
    assert client.get("/public/strategies/nope/current-trades").status_code == 404
    from stratexa_api.services import parse_current_trades
    data = {"session_date": "2026-12-30", "strategy_2": {
        "session_date": "2026-12-30", "status": "ACTIVE",
        "positions": [{"instrument": "BANKNIFTY26123148000CE", "expiry": "31-DEC-2026",
                       "side": "SELL", "qty": 30, "entry_price": 100, "current_price": 80,
                       "entry_time": "2026-12-30 09:20:00", "spot_at_entry": 48000,
                       "order_id": "123", "broker": "X"}],
        "closed_positions": [
            {"instrument": "BANKNIFTY26123147500PE", "expiry": "31-DEC-2026",
             "order_type": "SELL", "qty": 30, "entry_price": 120, "exit_price": 150,
             "pnl": -900, "entry_time": "2026-12-30 09:20:00",
             "exit_reason": "SL hit at 25% rule", "spot_at_exit": 47900},
            {"instrument": "OLD", "qty": 1, "entry_price": 1, "exit_price": 2,
             "pnl": 1, "entry_time": "2026-12-29 09:20:00"}]}}
    out = parse_current_trades(data, "strat_2")
    assert out["sessions"] == ["2026-12-30", "2026-12-29"]
    assert out["open_count"] == 1 and out["closed_count"] == 2
    assert out["session_totals"]["2026-12-30"]["gross_pnl"] == -300
    assert out["legs"][1]["entry_date"] == "2026-12-30"
    assert out["legs"][1]["exit_reason"] == "Stop Loss"
    blob = json.dumps(out).lower()
    assert "spot" not in blob and "order_id" not in blob and "25%" not in blob
