import re
import stratexa_api.main as main_mod

def _capture(monkeypatch):
    sent=[]
    monkeypatch.setattr(main_mod.EmailService,"send",lambda self,to,subj,body:(sent.append((to,body)),"sent")[1])
    return sent

def test_otp_signup_flow(client,settings,monkeypatch):
    object.__setattr__(settings,"smtp_host","smtp.example.com")
    sent=_capture(monkeypatch)
    body={"name":"New","email":"newotp@example.com","username":"newotp","phone":"+91 98765 43210"}
    r=client.post("/auth/signup/otp/request",json=body); assert r.status_code==200,r.text
    code=re.search(r"\b(\d{6})\b",sent[0][1]).group(1)
    # resend cooldown
    assert client.post("/auth/signup/otp/request",json=body).status_code==429
    # wrong code
    bad="000000" if code!="000000" else "111111"
    r=client.post("/auth/signup/otp/verify",json={**body,"password":"correct horse","code":bad})
    assert r.status_code==400 and "Incorrect OTP" in r.json()["error"]
    r=client.post("/auth/signup/otp/verify",json={**body,"password":"correct horse","code":code})
    assert r.status_code==200,r.text
    assert r.json()["customer"]["email"]=="newotp@example.com"
    assert r.json()["customer"]["phone_verification_required"] is True
    # code single-use / email exists
    assert client.post("/auth/signup/otp/request",json=body).status_code==409

def test_otp_not_configured_no_fake(client):
    r=client.post("/auth/signup/otp/request",json={"email":"x@example.com","phone":"+919876543210"})
    assert r.status_code==503 and "not configured" in r.json()["error"]

def test_validation_message_clear(client):
    r=client.post("/auth/signup/otp/request",json={"email":"bad","phone":""})
    assert r.status_code==422 and "valid email" in r.json()["error"]
