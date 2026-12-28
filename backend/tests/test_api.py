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
        "id": "pay_hook123", "order_id": "order_1", "amount": 9900, "currency": "INR",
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
    assert r.status_code==409 and r.json()["portal_urls"]==["https://krishna.stratexa.in"]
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
    assert client.get("/customer/strategies/krishna-s2/settings").status_code==403
    # Per-strategy square-off is portal-confirmed (portal exit is account-wide), audited, own portal only
    r=client.post("/customer/square-off",json={"strategy_key":"krishna-decay","confirm":True})
    assert r.status_code==409 and r.json()["portal_urls"]==["https://krishna.stratexa.in"]
    client.post("/auth/logout")
    assert client.post("/auth/login",json={"identifier":"Sandip","password":"temporary-test-password"}).status_code==200
    d=client.get("/customer/dashboard").json()
    assert [x["strategy_key"] for x in d["strategies"]]==["sandip-1000"]
    assert client.get("/customer/strategies/krishna-decay").status_code==404
    assert client.get("/customer/strategies/sandip-1000/settings").status_code==403
