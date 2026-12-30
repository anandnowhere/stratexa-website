import hashlib, hmac, json
from conftest import register
from stratexa_api import main as main_mod

ADMIN = {"X-Admin-Key": "test-admin-key"}
PREBUILT = "prebuilt-9-20-am-short-straddle-strangle"


def verify_phone(client, email="a@example.com"):
    code = client.post("/customer/phone/start",
                       json={"phone": "+919999999999"}).json()["code"]
    r = client.post("/admin/phone-verifications/confirm", headers=ADMIN,
                    json={"customer_email": email, "code": code})
    assert r.status_code == 200, r.text


def razorpay_client(settings, monkeypatch, captured_amount=None):
    """App with Razorpay configured; order creation + payment fetch mocked.
    No live payment is ever made in tests."""
    from fastapi.testclient import TestClient
    s2 = settings.__class__(**{**settings.__dict__,
                               "razorpay_key_id": "rzp_test_mock",
                               "razorpay_key_secret": "mock-secret",
                               "razorpay_webhook_secret": "whsec"})
    calls = {}

    class FakeRazorpay:
        def __init__(self, s):
            pass

        async def create_order(self, amount_paise, receipt, notes):
            calls["create"] = {"amount": amount_paise, "receipt": receipt, "notes": notes}
            return {"id": "order_mock123", "amount": amount_paise, "currency": "INR"}

        async def fetch_payment(self, payment_id):
            return {"id": payment_id, "status": "captured", "currency": "INR",
                    "amount": captured_amount if captured_amount is not None
                    else calls["create"]["amount"],
                    "order_id": "order_mock123", "notes": calls["create"]["notes"]}

    monkeypatch.setattr(main_mod, "RazorpayClient", FakeRazorpay)
    return TestClient(main_mod.create_app(s2)), calls


def test_prebuilt_catalog_shared_source(client):
    r = client.get("/public/prebuilt-catalog")
    assert r.status_code == 200
    body = r.json()
    assert len(body["prebuilt"]) == 7
    assert body["pricing"]["first_month_paise"] == 749800  # 5000+999+1499
    assert body["pricing"]["recurring_paise"] == 149900
    assert all(x["setup_paise"] == 500000 for x in body["prebuilt"])


def test_quote_marketplace_and_prebuilt_breakdown(client):
    register(client)
    q = client.post("/customer/orders/quote",
                    json={"kind": "marketplace", "strategy_id": "APEX", "lots": 1}).json()
    # APEX license ₹2,500 (private summary) + ₹999 onboarding + ₹1,499 Pro Care
    assert q["breakdown"]["item_paise"] == 250000
    assert q["breakdown"]["onboarding_paise"] == 99900
    assert q["breakdown"]["pro_care_paise"] == 149900
    assert q["breakdown"]["total_paise"] == 499800
    assert q["breakdown"]["recurring_paise"] == 399900
    assert q["phone_verification_required"] is True
    q2 = client.post("/customer/orders/quote",
                     json={"kind": "prebuilt", "strategy_id": PREBUILT, "lots": 2}).json()
    assert q2["breakdown"]["total_paise"] == 749800
    assert q2["breakdown"]["recurring_paise"] == 149900
    assert client.post("/customer/orders/quote",
                       json={"kind": "marketplace", "strategy_id": "NOPE"}).status_code == 404
    assert client.post("/customer/orders/quote",
                       json={"kind": "marketplace", "strategy_id": "APEX",
                             "lots": 5}).status_code == 422


def test_order_phone_gate_and_unconfigured_checkout_saves_request(client):
    register(client)
    r = client.post("/customer/orders", json={"kind": "prebuilt", "strategy_id": PREBUILT,
                                              "confirm": True})
    assert r.status_code == 403 and r.json()["phone_verification_required"] is True
    verify_phone(client)
    r = client.post("/customer/orders", json={"kind": "prebuilt", "strategy_id": PREBUILT,
                                              "lots": 2, "broker": "My Broker",
                                              "capital_inr": 300000,
                                              "params": {"leg_sl_pct": 25,
                                                         "api_key": "must-not-store"},
                                              "confirm": True})
    assert r.status_code == 503, r.text  # Razorpay not configured in fixture
    oid = r.json()["deployment_order_id"]
    orders = client.get("/customer/orders").json()["orders"]
    assert orders[0]["id"] == oid and orders[0]["status"] == "awaiting_payment"
    assert orders[0]["total_paise"] == 749800
    assert "api_key" not in orders[0]["params"]  # credentials never stored
    dash = client.get("/customer/dashboard").json()
    assert dash["orders"][0]["id"] == oid
    reps = client.get("/customer/reports").json()
    assert reps["orders"][0]["id"] == oid


def test_subscription_order_verify_provisioning_and_onboarding_once(client, settings, monkeypatch):
    register(client)
    verify_phone(client)
    c, calls = razorpay_client(settings, monkeypatch)
    with c:
        assert c.post("/auth/login", json={"email": "a@example.com",
                                           "password": "correct horse battery"}).status_code == 200
        r = c.post("/customer/orders", json={"kind": "marketplace", "strategy_id": "strat_2",
                                             "lots": 1, "confirm": True})
        assert r.status_code == 201, r.text
        body = r.json()
        assert body["amount_paise"] == 499800
        assert calls["create"]["amount"] == 499800
        assert calls["create"]["notes"]["purpose"] == "marketplace_subscription"
        oid = body["deployment_order_id"]
        sig = hmac.new(b"mock-secret", b"order_mock123|pay_mock123",
                       hashlib.sha256).hexdigest()
        v = c.post("/customer/orders/verify",
                   json={"deployment_order_id": oid, "razorpay_payment_id": "pay_mock123",
                         "razorpay_order_id": "order_mock123", "razorpay_signature": sig})
        assert v.status_code == 200, v.text
        assert v.json()["status"] == "provisioning"
        # Idempotent re-verify
        v2 = c.post("/customer/orders/verify",
                    json={"deployment_order_id": oid, "razorpay_payment_id": "pay_mock123"})
        assert v2.json()["already_paid"] is True
        # Duplicate subscription blocked
        dup = c.post("/customer/orders", json={"kind": "marketplace",
                                               "strategy_id": "strat_2", "confirm": True})
        assert dup.status_code == 409
        # Subscription entitlement does NOT unlock detailed history (₹249 gate intact)
        ents = c.get("/customer/entitlements").json()["entitlements"]
        assert [(e["strategy_id"], e["kind"]) for e in ents] == [("strat_2", "subscription")]
        assert c.get("/reports/APEX").status_code == 403
        # Onboarding charged once: next quote has no ₹999
        q = c.post("/customer/orders/quote",
                   json={"kind": "prebuilt", "strategy_id": PREBUILT}).json()
        assert q["breakdown"]["onboarding_paise"] == 0
        assert q["breakdown"]["total_paise"] == 649900
        assert c.get("/customer/orders").json()["onboarding_due"] is False
        # Admin can move provisioning -> deployed
        assert c.get("/admin/orders").status_code == 403
        adm = c.get("/admin/orders", headers=ADMIN).json()["orders"]
        assert adm[0]["id"] == oid and adm[0]["customer_email"] == "a@example.com"
        patched = c.patch(f"/admin/orders/{oid}", headers=ADMIN,
                          json={"status": "deployed", "note": "Linked"})
        assert patched.json()["order"]["status"] == "deployed"
        assert c.patch(f"/admin/orders/{oid}", headers=ADMIN,
                       json={"status": "bogus"}).status_code == 422


def test_order_verify_rejects_wrong_amount_and_signature(client, settings, monkeypatch):
    register(client)
    verify_phone(client)
    c, calls = razorpay_client(settings, monkeypatch, captured_amount=9900)
    with c:
        c.post("/auth/login", json={"email": "a@example.com",
                                    "password": "correct horse battery"})
        r = c.post("/customer/orders", json={"kind": "prebuilt", "strategy_id": PREBUILT,
                                             "confirm": True})
        oid = r.json()["deployment_order_id"]
        bad_sig = c.post("/customer/orders/verify",
                         json={"deployment_order_id": oid,
                               "razorpay_payment_id": "pay_mock123",
                               "razorpay_order_id": "order_mock123",
                               "razorpay_signature": "deadbeef"})
        assert bad_sig.status_code == 400
        # Captured amount is only ₹99, not the ₹7,498 order total
        wrong = c.post("/customer/orders/verify",
                       json={"deployment_order_id": oid,
                             "razorpay_payment_id": "pay_mock123"})
        assert wrong.status_code == 402
        assert c.get("/customer/orders").json()["orders"][0]["status"] == "created"


def test_webhook_subscription_payment_provisions(client, settings, monkeypatch):
    register(client)
    verify_phone(client)
    c, calls = razorpay_client(settings, monkeypatch)
    with c:
        c.post("/auth/login", json={"email": "a@example.com",
                                    "password": "correct horse battery"})
        r = c.post("/customer/orders", json={"kind": "prebuilt", "strategy_id": PREBUILT,
                                             "confirm": True})
        oid = r.json()["deployment_order_id"]
        payload = {"event": "payment.captured", "payload": {"payment": {"entity": {
            "id": "pay_hook_order", "order_id": "order_mock123", "amount": 749800,
            "currency": "INR", "status": "captured",
            "notes": calls["create"]["notes"]}}}}
        raw = json.dumps(payload).encode()
        sig = hmac.new(b"whsec", raw, hashlib.sha256).hexdigest()
        assert c.post("/webhooks/razorpay", content=raw,
                      headers={"x-razorpay-signature": sig,
                               "x-razorpay-event-id": "evt-order-1"}).status_code == 200
        order = c.get("/customer/orders").json()["orders"][0]
        assert order["id"] == oid and order["status"] == "provisioning"
        assert order["paid_at"]
        ents = c.get("/customer/entitlements").json()["entitlements"]
        assert ents[0]["kind"] == "prebuilt_setup"
        # Duplicate webhook ignored; payment replay to unlock purpose refused
        assert c.post("/webhooks/razorpay", content=raw,
                      headers={"x-razorpay-signature": sig,
                               "x-razorpay-event-id": "evt-order-1"}
                      ).json()["status"] == "duplicate_ignored"
        replay = c.post("/payments/unlock-verify",
                        json={"strategy_id": PREBUILT,
                              "razorpay_payment_id": "pay_hook_order"})
        assert replay.status_code in (402, 409)


def test_custom_strategy_request_flow(client):
    register(client)
    body = {"strategy_name": "My ORB", "rules": "Breakout with volume",
            "underlying": "NIFTY", "timeframe": "5m", "entry_rules": "Close above range",
            "exit_rules": "Target or 15:15", "stop_loss": "0.5%", "target": "1%",
            "max_loss": "₹2,000/day", "capital_inr": 200000, "broker": "My Broker",
            "contact_name": "A", "contact_email": "a@example.com",
            "contact_phone": "+919999999999", "consent_nda": True}
    assert client.post("/customer/strategy-requests",
                       json={**body, "consent_nda": False}).status_code == 422
    r = client.post("/customer/strategy-requests", json=body)
    assert r.status_code == 201, r.text
    rid = r.json()["request_id"]
    mine = client.get("/customer/strategy-requests").json()["requests"]
    assert mine[0]["id"] == rid and mine[0]["status"] == "new"
    dash = client.get("/customer/dashboard").json()
    assert dash["strategy_requests"][0]["id"] == rid
    # Isolation: another customer sees none of it
    client.post("/auth/logout")
    register(client, "b@example.com")
    assert client.get("/customer/strategy-requests").json()["requests"] == []
    assert client.get("/customer/orders").json()["orders"] == []
    # Admin list + status flow
    assert client.get("/admin/strategy-requests").status_code == 403
    adm = client.get("/admin/strategy-requests", headers=ADMIN).json()["requests"]
    assert adm[0]["id"] == rid and adm[0]["customer_email"] == "a@example.com"
    patched = client.patch(f"/admin/strategy-requests/{rid}", headers=ADMIN,
                           json={"status": "consultation", "note": "Call booked"})
    assert patched.json()["request"]["status"] == "consultation"
    assert client.patch(f"/admin/strategy-requests/{rid}", headers=ADMIN,
                        json={"status": "bogus"}).status_code == 422
