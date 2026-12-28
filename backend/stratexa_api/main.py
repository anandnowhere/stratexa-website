from __future__ import annotations
import hashlib, hmac, json, re, secrets, time
import httpx
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, EmailStr, Field
from .config import Settings
from .db import Database
from .security import hash_password, verify_password, new_token, token_hash, hmac_sha256_hex
from .services import EmailService, LiveFeed, PrivateDataUnavailable, RazorpayClient, ReportStore, filter_live_for_strategies, verify_google_id_token

def now() -> datetime: return datetime.now(timezone.utc)
def iso(dt: datetime) -> str: return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
def err(status: int, message: str): raise HTTPException(status, detail={"error": message})

class RegisterIn(BaseModel):
    name: str = Field(default="", max_length=120); email: EmailStr; password: str = Field(min_length=8, max_length=200)
    username: str = Field(default="", max_length=80); phone: str = Field(default="", max_length=40)
class LoginIn(BaseModel):
    email: EmailStr | None = None; username: str | None = Field(default=None, max_length=80)
    identifier: str | None = Field(default=None, max_length=160); password: str = Field(max_length=200)
class AssignedStrategyIn(BaseModel):
    strategy_key: str = Field(min_length=1, max_length=80); name: str = Field(min_length=1, max_length=160)
    mode: str = Field(default="PAPER", max_length=20); portal_url: str = Field(default="", max_length=300)
    description: str = Field(default="", max_length=500); sort_order: int = 0
    section: str = Field(default="subscribed", max_length=20)  # subscribed | prebuilt | own
    broker: str = Field(default="", max_length=80); capital_inr: float | None = None
    status: str = Field(default="deployed", max_length=40)
    settings_enabled: bool = False
    settings_schema: list[dict] = []; settings: dict = {}
    snapshot: dict = {}  # last-known portal snapshot (pnl/metrics/positions/history), admin/feed supplied
class SettingsUpdateIn(BaseModel):
    settings: dict = {}; confirm: bool = False
class AdminCustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=120); username: str = Field(min_length=3, max_length=80)
    email: EmailStr | None = None; password: str = Field(min_length=8, max_length=200)
    strategies: list[AssignedStrategyIn] = []
class AdminPasswordIn(BaseModel):
    username: str = Field(min_length=3, max_length=80); password: str = Field(min_length=8, max_length=200)
class SquareOffIn(BaseModel):
    strategy_key: str | None = Field(default=None, max_length=80); confirm: bool = False
class GoogleIn(BaseModel): credential: str = Field(min_length=10, max_length=5000)
class ResetRequestIn(BaseModel): email: EmailStr
class ResetConfirmIn(BaseModel): token: str = Field(min_length=10, max_length=500); password: str = Field(min_length=8, max_length=200)
class UnlockOrderIn(BaseModel): strategy_id: str = Field(min_length=1, max_length=80); amount_paise: int = 9900
class UnlockVerifyIn(BaseModel):
    strategy_id: str = Field(min_length=1, max_length=80); razorpay_payment_id: str = Field(min_length=4, max_length=100)
    razorpay_order_id: str | None = None; razorpay_signature: str | None = None
class LeadIn(BaseModel):
    name: str = Field(min_length=1, max_length=120); email: EmailStr; phone: str = Field(default="", max_length=40)
    strategy_interest: str = Field(default="", max_length=160); message: str = Field(min_length=1, max_length=4000)
    source: str = Field(default="website", max_length=80); website: str = Field(default="", max_length=200)  # honeypot
class EntitlementIn(BaseModel):
    customer_email: EmailStr; strategy_id: str = Field(min_length=1, max_length=80); kind: str = "history_unlock"
class PhoneStartIn(BaseModel): phone: str = Field(min_length=10, max_length=20)
class AdminPhoneConfirmIn(BaseModel):
    customer_id: int | None = None; customer_email: EmailStr | None = None; code: str = Field(min_length=6, max_length=6)
class AdminConfirmIn(BaseModel):
    customer_email: EmailStr; strategy_id: str; razorpay_payment_id: str; amount_paise: int = 9900

def create_app(settings: Settings | None = None) -> FastAPI:
    s = settings or Settings(); db = Database(s.database_path)
    email_svc, live_feed, reports = EmailService(s), LiveFeed(s), ReportStore(s)
    app = FastAPI(title="Stratexa Customer API", version="1.0.0")
    app.state.settings, app.state.db = s, db
    app.add_middleware(CORSMiddleware, allow_origins=list(s.cors_origins), allow_credentials=True,
                       allow_methods=["GET", "POST", "DELETE", "OPTIONS"], allow_headers=["Content-Type", "Authorization", "X-Admin-Key"])
    buckets: dict[str, deque] = defaultdict(deque)

    @app.exception_handler(HTTPException)
    async def http_exc(_, exc: HTTPException):
        detail = exc.detail if isinstance(exc.detail, dict) else {"error": str(exc.detail)}
        return JSONResponse(detail, status_code=exc.status_code)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        ip = request.client.host if request.client else "unknown"
        is_auth = request.url.path.startswith("/auth/")
        limit = s.auth_rate_limit_per_minute if is_auth else s.rate_limit_per_minute
        key, cutoff = f"{ip}:{request.url.path}", time.time() - 60
        q = buckets[key]
        while q and q[0] < cutoff: q.popleft()
        if len(q) >= limit:
            return JSONResponse({"error": "Too many requests"}, status_code=429, headers={"Retry-After": "60"})
        q.append(time.time())
        origin = request.headers.get("origin")
        if request.method in {"POST", "DELETE", "PUT", "PATCH"} and origin and origin not in s.cors_origins \
           and request.url.path not in {"/webhooks/razorpay"} and s.app_env == "production":
            return JSONResponse({"error": "Origin not allowed"}, status_code=403)
        response = await call_next(request)
        response.headers.update({"X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
            "Strict-Transport-Security": "max-age=31536000; includeSubDomains"})
        return response

    def audit(actor, action, entity="", entity_id="", detail=""):
        db.execute("INSERT INTO audit_log(actor,action,entity,entity_id,detail,created_at) VALUES(?,?,?,?,?,?)",
                   (actor, action, entity, str(entity_id), detail[:500], iso(now())))
    def normalize_phone(raw):
        digits=re.sub(r"\D","",raw or "")
        if len(digits)==10: digits="91"+digits
        if len(digits)==12 and digits.startswith("91"): return "+"+digits
        if 11<=len(digits)<=15: return "+"+digits
        return None
    def phone_state(row):
        keys=row.keys(); status=row["phone_verification_status"] if "phone_verification_status" in keys and row["phone_verification_status"] else "unverified"
        return status
    def public_customer(row):
        keys=row.keys(); status=phone_state(row)
        return {"id": row["id"], "name": row["name"], "email": row["email"],
            "username": row["username"] if "username" in keys else None, "is_admin": bool(row["is_admin"]),
            "phone": row["phone"] if "phone" in keys else "",
            "phone_verification_status": status,
            "phone_verified": status=="verified",
            "phone_verification_required": status in {"unverified","pending"}}
    def _json_or(raw, fallback):
        try:
            v=json.loads(raw or "")
            return v if isinstance(v,type(fallback)) else fallback
        except Exception: return fallback
    def strategy_view(r):
        d=dict(r); snap=_json_or(d.pop("snapshot_json","{}"),{})
        d["settings_enabled"]=bool(d.get("settings_enabled"))
        d["settings_schema"]=_json_or(d.pop("settings_schema_json","[]"),[])
        d["settings"]=_json_or(d.pop("settings_json","{}"),{})
        d["snapshot"]=snap
        d["pnl_inr"]=snap.get("pnl_inr", snap.get("today_pnl_inr"))
        d["pnl_label"]=snap.get("pnl_label") or ("Last known P&L" if d["pnl_inr"] is not None else "Portal link required")
        d["snapshot_at"]=snap.get("as_of")
        return d
    def assigned_strategies(customer_id):
        return [strategy_view(r) for r in db.all("""SELECT strategy_key,name,mode,portal_url,description,sort_order,
            section,broker,capital_inr,status,settings_enabled,settings_schema_json,settings_json,settings_status,snapshot_json
            FROM customer_strategies WHERE customer_id=? ORDER BY sort_order,strategy_key""",(customer_id,))]
    def assigned_strategy(customer_id, strategy_key):
        r=db.one("""SELECT strategy_key,name,mode,portal_url,description,sort_order,
            section,broker,capital_inr,status,settings_enabled,settings_schema_json,settings_json,settings_status,snapshot_json
            FROM customer_strategies WHERE customer_id=? AND strategy_key=?""",(customer_id,strategy_key))
        return strategy_view(r) if r else None
    def start_session(response: Response, customer_id: int):
        token = new_token(); exp = now() + timedelta(days=s.session_ttl_days)
        db.execute("INSERT INTO sessions(customer_id,token_hash,expires_at,created_at) VALUES(?,?,?,?)",
                   (customer_id, token_hash(token), iso(exp), iso(now())))
        response.set_cookie(s.session_cookie_name, token, max_age=s.session_ttl_days*86400, httponly=True,
                            secure=s.cookie_secure, samesite=s.cookie_samesite, path="/")
        return token
    def current_customer(request: Request):
        token = request.cookies.get(s.session_cookie_name)
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "): token = auth[7:].strip()
        if not token: err(401, "Sign in required")
        row = db.one("""SELECT c.* FROM sessions x JOIN customers c ON c.id=x.customer_id
                        WHERE x.token_hash=? AND x.expires_at>?""", (token_hash(token), iso(now())))
        if not row: err(401, "Session expired or invalid")
        return row
    def optional_customer(request: Request):
        try: return current_customer(request)
        except HTTPException: return None
    def require_admin(request: Request, x_admin_key: str | None = Header(default=None)):
        if s.admin_api_key and x_admin_key and hmac.compare_digest(x_admin_key, s.admin_api_key): return {"email": "owner-api-key", "is_admin": 1}
        row = optional_customer(request)
        if row and row["is_admin"]: return row
        err(403, "Admin access required")
    def entitlements_for(customer_id: int):
        rows = db.all("""SELECT strategy_id,kind,payment_id,created_at FROM entitlements
                         WHERE customer_id=? AND revoked_at IS NULL ORDER BY created_at""", (customer_id,))
        return [dict(r) for r in rows]
    def has_entitlement(customer_id: int, strategy_id: str) -> bool:
        # Accept strategy code or internal id interchangeably when report data resolves it.
        ids = {strategy_id}
        try:
            strat = reports.strategy(strategy_id)
            if strat: ids.update({strat.get("id"), strat.get("code")})
        except Exception: pass
        return any(db.one("""SELECT id FROM entitlements WHERE customer_id=? AND strategy_id=? AND revoked_at IS NULL""",
                          (customer_id, x)) for x in ids if x)
    def grant_entitlement(customer_id, strategy_id, payment_id, granted_by):
        with db.tx() as c:
            c.execute("""INSERT INTO entitlements(customer_id,strategy_id,kind,payment_id,granted_by,created_at)
                         VALUES(?,?,'history_unlock',?,?,?)
                         ON CONFLICT(customer_id,strategy_id,kind) DO UPDATE SET revoked_at=NULL,
                           payment_id=COALESCE(excluded.payment_id,entitlements.payment_id),granted_by=excluded.granted_by""",
                      (customer_id, strategy_id, payment_id, granted_by, iso(now())))

    @app.get("/health")
    def health(): return {"status": "ok", "service": "stratexa-api", "time": iso(now())}
    @app.get("/health/ready")
    def ready():
        db.one("SELECT 1")
        return {"status": "ready", "google_configured": bool(s.google_client_id),
                "razorpay_configured": s.razorpay_configured, "email_configured": s.email_configured,
                "private_data_available": reports.available()}

    @app.post("/auth/register")
    def register(body: RegisterIn, response: Response):
        email = body.email.lower(); username = body.username.strip() or None
        phone = normalize_phone(body.phone)
        if not phone: err(422, "A valid WhatsApp phone number is required to create an account")
        if username and not re.fullmatch(r"[A-Za-z0-9_.-]{3,80}", username): err(422, "Username must be 3-80 letters, numbers, dot, dash or underscore")
        if db.one("SELECT id FROM customers WHERE email=?", (email,)): err(409, "An account with this email already exists")
        if username and db.one("SELECT id FROM customers WHERE lower(username)=lower(?)", (username,)): err(409, "That username is already taken")
        cur = db.execute("INSERT INTO customers(name,email,username,phone,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                         (body.name.strip(), email, username, phone, hash_password(body.password), iso(now()), iso(now())))
        start_session(response, cur.lastrowid); audit(username or email, "auth.register", "customer", cur.lastrowid)
        return {"customer": public_customer(db.one("SELECT * FROM customers WHERE id=?", (cur.lastrowid,)))}
    @app.post("/auth/login")
    def login(body: LoginIn, response: Response):
        ident=(body.identifier or body.username or (str(body.email) if body.email else "")).strip()
        if not ident: err(422, "Username or email required")
        row=db.one("SELECT * FROM customers WHERE lower(username)=lower(?) OR email=?",(ident,ident.lower()))
        if not row or not verify_password(body.password, row["password_hash"]): err(401, "Invalid username/email or password")
        start_session(response, row["id"]); audit(row["username"] or row["email"], "auth.login", "customer", row["id"])
        return {"customer": public_customer(row)}
    @app.post("/auth/google")
    async def google(body: GoogleIn, response: Response):
        if not s.google_client_id: err(503, "Google sign-in is not configured yet")
        try: data = await verify_google_id_token(s, body.credential)
        except Exception: err(401, "Google sign-in could not be verified")
        email, sub, name = data["email"].lower(), data["sub"], data.get("name", "")
        row = db.one("SELECT * FROM customers WHERE google_sub=? OR email=?", (sub, email))
        if row:
            db.execute("UPDATE customers SET google_sub=?,name=CASE WHEN name='' THEN ? ELSE name END,updated_at=? WHERE id=?",
                       (sub, name, iso(now()), row["id"])); cid = row["id"]
        else:
            cid = db.execute("INSERT INTO customers(name,email,google_sub,created_at,updated_at) VALUES(?,?,?,?,?)",
                             (name, email, sub, iso(now()), iso(now()))).lastrowid
        start_session(response, cid); audit(email, "auth.google", "customer", cid)
        return {"customer": public_customer(db.one("SELECT * FROM customers WHERE id=?", (cid,)))}
    @app.post("/auth/logout")
    def logout(request: Request, response: Response):
        token = request.cookies.get(s.session_cookie_name)
        if token: db.execute("DELETE FROM sessions WHERE token_hash=?", (token_hash(token),))
        response.delete_cookie(s.session_cookie_name, path="/")
        return {"status": "signed_out"}
    @app.get("/auth/me")
    def me(request: Request): return public_customer(current_customer(request))
    @app.post("/auth/password-reset/request")
    def reset_request(body: ResetRequestIn):
        row = db.one("SELECT * FROM customers WHERE email=?", (body.email.lower(),))
        if row:
            token = new_token(); status = "pending_owner"
            if s.email_configured:
                try:
                    status = email_svc.send(row["email"], "Reset your Stratexa password",
                        f"Reset your password within 1 hour:\n{s.public_site_url}/login.html?reset_token={token}\n"
                        "If you did not request this, ignore this email.")
                except Exception: status = "send_failed"
            db.execute("""INSERT INTO password_resets(customer_id,token_hash,expires_at,created_at,delivery_status)
                          VALUES(?,?,?,?,?)""", (row["id"], token_hash(token), iso(now()+timedelta(hours=1)), iso(now()), status))
            audit(row["email"], "auth.reset_request", "customer", row["id"], status)
        return {"status": "ok", "message": "If an account exists, reset instructions will follow. "
                "If email delivery is not configured, contact hello@stratexa.in for an owner-issued code."}
    @app.post("/auth/password-reset/confirm")
    def reset_confirm(body: ResetConfirmIn):
        row = db.one("""SELECT * FROM password_resets WHERE token_hash=? AND used_at IS NULL AND expires_at>?""",
                     (token_hash(body.token), iso(now())))
        if not row: err(400, "Reset code is invalid or expired")
        with db.tx() as c:
            c.execute("UPDATE customers SET password_hash=?,updated_at=? WHERE id=?", (hash_password(body.password), iso(now()), row["customer_id"]))
            c.execute("UPDATE password_resets SET used_at=? WHERE id=?", (iso(now()), row["id"]))
            c.execute("DELETE FROM sessions WHERE customer_id=?", (row["customer_id"],))
        return {"status": "password_updated"}

    @app.get("/customer/entitlements")
    def my_entitlements(request: Request):
        row = current_customer(request); items = entitlements_for(row["id"])
        return {"entitlements": items, "unlocks": items}
    @app.get("/customer/payments")
    def my_payments(request: Request):
        row = current_customer(request)
        rows = db.all("SELECT id,strategy_id,purpose,amount_paise,currency,status,razorpay_order_id,razorpay_payment_id,created_at,captured_at FROM payments WHERE customer_id=? ORDER BY created_at DESC", (row["id"],))
        return {"payments": [dict(r) for r in rows]}
    @app.get("/customer/dashboard")
    def dashboard(request: Request):
        row=current_customer(request); ents=entitlements_for(row["id"]); assigned=assigned_strategies(row["id"])
        payments=my_payments(request)["payments"]
        known=[x["pnl_inr"] for x in assigned if isinstance(x.get("pnl_inr"),(int,float))]
        snaps=[x.get("snapshot") or {} for x in assigned]
        capitals=[x["capital_inr"] for x in assigned if isinstance(x.get("capital_inr"),(int,float))]
        open_counts=[snap.get("open_positions") for snap in snaps if isinstance(snap.get("open_positions"),(int,float))]
        pos_values=[snap.get("position_value_inr") for snap in snaps if isinstance(snap.get("position_value_inr"),(int,float))]
        greek_keys=("delta","gamma","theta","vega")
        greeks={k:sum(float((snap.get("greeks") or {})[k]) for snap in snaps if isinstance((snap.get("greeks") or {}).get(k),(int,float))) for k in greek_keys}
        has_greeks=any(isinstance((snap.get("greeks") or {}).get(k),(int,float)) for snap in snaps for k in greek_keys)
        total_capital=sum(capitals) if capitals else None
        total_pnl=sum(known) if known else None
        sections={k:[x for x in assigned if x.get("section")==k] for k in ("subscribed","prebuilt","own")}
        return {"customer":public_customer(row),"strategies":assigned,"sections":sections,
                "aggregate":{"strategy_count":len(assigned),"live_count":sum(1 for x in assigned if x["mode"]=="LIVE"),
                "paper_count":sum(1 for x in assigned if x["mode"]!="LIVE"),
                "known_pnl_inr":total_pnl,"known_pnl_count":len(known),
                "capital_inr":total_capital,"pnl_pct":(100*total_pnl/total_capital if total_pnl is not None and total_capital else None),
                "open_positions":sum(open_counts) if open_counts else None,
                "position_value_inr":sum(pos_values) if pos_values else None,
                "as_of":max([x["snapshot_at"] for x in assigned if x.get("snapshot_at")],default=None),
                "execution_mode":("Live" if assigned and all(x["mode"]=="LIVE" for x in assigned) else "Paper" if assigned and all(x["mode"]!="LIVE" for x in assigned) else "Live + Paper" if assigned else "—"),
                "greeks":greeks if has_greeks else None,
                "pnl_note":"Aggregate uses last-known portal snapshots; open the strategy portal for streaming MTM until portal tokens are linked." if len(known)<len(assigned) else "Aggregate of last-known strategy P&L snapshots."},
                "payments":payments,"unlocks":ents,
                "reports":ents,"live":{"entitled_strategies":[e["strategy_id"] for e in ents],
                "assigned_strategies":[x["strategy_key"] for x in assigned],"endpoint":"/customer/live"},
                "profile":{"name":row["name"],"username":row["username"],"email":row["email"],"phone":row["phone"],
                "phone_verification_status":phone_state(row),"phone_verified":phone_state(row)=="verified",
                "phone_verification_required":phone_state(row) in {"unverified","pending"}}}
    @app.post("/customer/phone/start")
    def phone_start(body: PhoneStartIn, request: Request):
        row=current_customer(request); phone=normalize_phone(body.phone)
        if not phone: err(422,"Enter a valid WhatsApp phone number")
        if phone_state(row)=="verified" and row["phone"]==phone:
            return {"status":"verified","phone":phone,"phone_verified":True}
        recent=db.one("SELECT COUNT(*) c FROM phone_verifications WHERE customer_id=? AND created_at>?",
                      (row["id"], iso(now()-timedelta(hours=1))))["c"]
        if recent>=3: err(429,"Too many verification codes requested. Try again in an hour.")
        code=f"{secrets.randbelow(1000000):06d}"
        db.execute("UPDATE customers SET phone=?,phone_verification_status='pending',updated_at=? WHERE id=?",
                   (phone,iso(now()),row["id"]))
        db.execute("""INSERT INTO phone_verifications(customer_id,phone,code_hash,expires_at,created_at,method)
                      VALUES(?,?,?,?,?,'whatsapp_manual')""",
                   (row["id"],phone,token_hash(code),iso(now()+timedelta(minutes=30)),iso(now())))
        audit(row["username"] or row["email"],"customer.phone_verification_start","customer",row["id"],"pending")
        text=f"Hi Stratexa, verify my phone {phone}. My verification code is {code}."
        from urllib.parse import quote
        return {"status":"pending","phone":phone,"phone_verified":False,"code":code,
                "expires_in_minutes":30,
                "whatsapp_url":"https://wa.me/919150087233?text="+quote(text),
                "message":"No OTP has been sent to you. Send this code to Stratexa on WhatsApp from the number above; verification stays pending until the Stratexa desk confirms it."}
    @app.get("/customer/phone/status")
    def phone_status(request: Request):
        row=current_customer(request); status=phone_state(row)
        return {"phone":row["phone"],"phone_verification_status":status,
                "phone_verified":status=="verified",
                "phone_verification_required":status in {"unverified","pending"}}
    @app.get("/admin/phone-verifications")
    def admin_phone_pending(request: Request, admin=Depends(require_admin)):
        rows=db.all("""SELECT c.id customer_id,c.name,c.email,c.username,c.phone,
                       v.id verification_id,v.expires_at,v.created_at FROM customers c
                       JOIN phone_verifications v ON v.customer_id=c.id
                       WHERE c.phone_verification_status='pending' AND v.confirmed_at IS NULL
                       ORDER BY v.created_at DESC LIMIT 100""")
        return {"pending":[dict(r) for r in rows]}
    @app.post("/admin/phone-verifications/confirm")
    def admin_phone_confirm(body: AdminPhoneConfirmIn, request: Request, admin=Depends(require_admin)):
        if body.customer_id: row=db.one("SELECT * FROM customers WHERE id=?",(body.customer_id,))
        elif body.customer_email: row=db.one("SELECT * FROM customers WHERE email=?",(str(body.customer_email).lower(),))
        else: err(422,"customer_id or customer_email required")
        if not row: err(404,"Customer not found")
        v=db.one("""SELECT * FROM phone_verifications WHERE customer_id=? AND confirmed_at IS NULL
                    AND expires_at>? ORDER BY created_at DESC LIMIT 1""",(row["id"],iso(now())))
        if not v: err(400,"No active verification code for this customer")
        if v["attempts"]>=5: err(429,"Too many incorrect attempts; ask the customer to request a new code")
        if not hmac.compare_digest(token_hash(body.code.strip()),v["code_hash"]):
            db.execute("UPDATE phone_verifications SET attempts=attempts+1 WHERE id=?",(v["id"],))
            err(400,"Verification code does not match")
        with db.tx() as c:
            c.execute("UPDATE phone_verifications SET confirmed_at=? WHERE id=?",(iso(now()),v["id"]))
            c.execute("""UPDATE customers SET phone=?,phone_verification_status='verified',
                         phone_verified_at=?,updated_at=? WHERE id=?""",(v["phone"],iso(now()),iso(now()),row["id"]))
        audit(str(admin["email"]),"admin.phone_verified","customer",row["id"],"whatsapp_manual")
        return {"status":"verified","customer":public_customer(db.one("SELECT * FROM customers WHERE id=?",(row["id"],)))}
    @app.get("/customer/strategies/{strategy_key}")
    def strategy_detail(strategy_key: str, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        snap=x.get("snapshot") or {}
        return {"strategy":x,"metrics":snap.get("metrics") or {},"positions":snap.get("positions") or [],
                "closed_positions":snap.get("closed_positions") or [],
                "orders":snap.get("orders") or [],"alerts":snap.get("alerts") or [],
                "notes":snap.get("notes") or [],"greeks":snap.get("greeks"),
                "history":snap.get("history") or [],"trades":snap.get("trades") or [],
                "reports":snap.get("reports") or [],
                "data_status":"snapshot" if snap else "portal_link_required",
                "message":None if snap else "Streaming metrics, positions/LTPs and trade history open in your authenticated customer portal until portal tokens are linked to the central dashboard."}
    @app.get("/customer/strategies/{strategy_key}/settings")
    def strategy_settings(strategy_key: str, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        if not x["settings_enabled"]: err(403,"Editable settings are not provided for this strategy")
        return {"strategy_key":strategy_key,"schema":x["settings_schema"],"settings":x["settings"],
                "settings_status":x.get("settings_status"),"write_back":"pending_portal_sync",
                "message":"Saved settings are validated and audited here, then synced to the bot by Stratexa. They do not change a live bot instantly."}
    @app.post("/customer/strategies/{strategy_key}/settings")
    def update_strategy_settings(strategy_key: str, body: SettingsUpdateIn, request: Request):
        row=current_customer(request); x=assigned_strategy(row["id"],strategy_key)
        if not x: err(404,"Strategy not assigned to this account")
        if not x["settings_enabled"]: err(403,"Editable settings are not provided for this strategy")
        if not body.confirm: err(400,"Settings confirmation required")
        schema={f.get("key"):f for f in x["settings_schema"] if isinstance(f,dict) and f.get("key")}
        unknown=set(body.settings)-set(schema)
        if unknown: err(422,f"Unknown settings: {', '.join(sorted(unknown))}")
        cleaned=dict(x["settings"])
        for key,val in body.settings.items():
            f=schema[key]; typ=f.get("type","text")
            if typ=="number":
                if isinstance(val,bool) or not isinstance(val,(int,float)): err(422,f"{key} must be a number")
                if f.get("min") is not None and val<f["min"]: err(422,f"{key} is below the allowed minimum")
                if f.get("max") is not None and val>f["max"]: err(422,f"{key} is above the allowed maximum")
            elif typ=="boolean":
                if not isinstance(val,bool): err(422,f"{key} must be true or false")
            elif typ=="select":
                if val not in (f.get("options") or []): err(422,f"{key} is not an allowed option")
            elif typ=="time":
                if not isinstance(val,str) or not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d",val): err(422,f"{key} must be HH:MM")
            else:
                if not isinstance(val,str) or len(val)>200: err(422,f"{key} must be short text")
            cleaned[key]=val
        db.execute("""UPDATE customer_strategies SET settings_json=?,settings_status='pending_portal_sync',updated_at=?
                      WHERE customer_id=? AND strategy_key=?""",(json.dumps(cleaned),iso(now()),row["id"],strategy_key))
        audit(row["username"] or row["email"],"customer.settings_update","customer_strategy",strategy_key,
              ",".join(sorted(body.settings.keys())))
        return {"status":"pending_portal_sync","strategy_key":strategy_key,"settings":cleaned,
                "message":"Settings saved, validated and audited. Stratexa will sync them to the bot; no live change has been made yet."}
    @app.post("/customer/square-off")
    async def square_off(body: SquareOffIn, request: Request):
        row=current_customer(request)
        if not body.confirm: err(400,"Square-off confirmation required")
        assigned=assigned_strategies(row["id"])
        if body.strategy_key: assigned=[x for x in assigned if x["strategy_key"]==body.strategy_key]
        if not assigned: err(404,"No assigned strategy found for this account")
        portal_urls=sorted({x["portal_url"] for x in assigned if x["portal_url"]})
        # Existing Krishna/Sandip portal emergency_exit is account-wide, not per-strategy.
        per_strategy_only=bool(body.strategy_key)
        tokens={}
        try: tokens=json.loads(s.customer_portal_tokens or "{}")
        except Exception: tokens={}
        token=tokens.get((row["username"] or "").lower()) or tokens.get(str(row["id"]))
        audit(row["username"] or row["email"],"customer.square_off_request","customer",row["id"],body.strategy_key or "all")
        if per_strategy_only or not token or not portal_urls:
            return JSONResponse({"status":"portal_confirmation_required",
                "message":("Per-strategy square-off is confirmed in your authenticated customer portal (portal emergency exit is account-wide today). Open your portal and confirm there; this request has been audited." if per_strategy_only else "Square-off is authenticated in your customer portal. Open your portal and confirm Square Off there; this request has been audited."),
                "portal_urls":portal_urls,"strategies":[x["strategy_key"] for x in assigned]},status_code=409)
        results=[]
        async with httpx.AsyncClient(timeout=15) as client:
            for url in portal_urls:
                try:
                    r=await client.post(url.rstrip("/")+"/api/emergency_exit",headers={"X-Auth-Token":token})
                    results.append({"portal_url":url,"status_code":r.status_code})
                except Exception: results.append({"portal_url":url,"status_code":None})
        ok=all(x["status_code"] and x["status_code"]<300 for x in results)
        audit(row["username"] or row["email"],"customer.square_off_proxy","customer",row["id"],str(results)[:400])
        return JSONResponse({"status":"submitted" if ok else "portal_error","results":results},status_code=200 if ok else 502)
    @app.get("/customer/live")
    async def customer_live(request: Request):
        row = current_customer(request); ids = [e["strategy_id"] for e in entitlements_for(row["id"])]
        if not ids: return {"status": "no_entitlements", "strategies": {}, "message": "No live strategies are entitled to this account yet."}
        data, meta = await live_feed.get()
        if data is None: return JSONResponse({"status": "unavailable", "strategies": {}, **meta}, status_code=503)
        return {**meta, **filter_live_for_strategies(data, ids)}

    @app.post("/payments/unlock-order")
    async def unlock_order(body: UnlockOrderIn, request: Request):
        row = current_customer(request)
        if phone_state(row) in {"unverified","pending"}:
            return JSONResponse({"error":"Verify your WhatsApp phone number before purchase",
                "phone_verification_required":True,"phone_verification_status":phone_state(row)},status_code=403)
        if body.amount_paise != s.unlock_amount_paise: err(400, "Unlock amount must be ₹99")
        if has_entitlement(row["id"], body.strategy_id): return {"status": "already_unlocked", "strategy_id": body.strategy_id}
        if not s.razorpay_configured: err(503, "Razorpay checkout is not configured yet")
        receipt = f"unlock_{row['id']}_{secrets.token_hex(6)}"
        cur = db.execute("""INSERT INTO payments(customer_id,strategy_id,purpose,amount_paise,status,receipt,created_at,updated_at)
                            VALUES(?,?,'unlock',?,'created',?,?,?)""",
                         (row["id"], body.strategy_id, s.unlock_amount_paise, receipt, iso(now()), iso(now())))
        try:
            order = await RazorpayClient(s).create_order(s.unlock_amount_paise, receipt,
                {"customer_id": str(row["id"]), "strategy_id": body.strategy_id, "purpose": "unlock"})
        except Exception:
            db.execute("UPDATE payments SET status='order_failed',updated_at=? WHERE id=?", (iso(now()), cur.lastrowid))
            err(502, "Could not create Razorpay order")
        db.execute("UPDATE payments SET razorpay_order_id=?,updated_at=? WHERE id=?", (order["id"], iso(now()), cur.lastrowid))
        return {"order_id": order["id"], "razorpay_order_id": order["id"], "key_id": s.razorpay_key_id,
                "amount_paise": s.unlock_amount_paise, "currency": "INR", "strategy_id": body.strategy_id}
    def record_captured_payment(customer_id, strategy_id, payment_id, order_id, amount, actor):
        existing = db.one("SELECT * FROM payments WHERE razorpay_payment_id=?", (payment_id,))
        if existing:
            if existing["customer_id"] != customer_id or existing["strategy_id"] != strategy_id:
                err(409, "This payment has already been used for another account or strategy")
            pid = existing["id"]
            if existing["status"] != "captured":
                db.execute("UPDATE payments SET status='captured',captured_at=?,updated_at=? WHERE id=?", (iso(now()), iso(now()), pid))
        else:
            local = db.one("SELECT * FROM payments WHERE razorpay_order_id=?", (order_id,)) if order_id else None
            if local:
                if local["customer_id"] != customer_id or local["strategy_id"] != strategy_id: err(409, "Order does not belong to this account or strategy")
                pid = local["id"]
                db.execute("""UPDATE payments SET razorpay_payment_id=?,status='captured',amount_paise=?,captured_at=?,updated_at=? WHERE id=?""",
                           (payment_id, amount, iso(now()), iso(now()), pid))
            else:
                pid = db.execute("""INSERT INTO payments(customer_id,strategy_id,purpose,amount_paise,status,razorpay_order_id,razorpay_payment_id,created_at,updated_at,captured_at)
                                    VALUES(?,?,'unlock',?,'captured',?,?,?,?,?)""",
                                 (customer_id, strategy_id, amount, order_id, payment_id, iso(now()), iso(now()), iso(now()))).lastrowid
        grant_entitlement(customer_id, strategy_id, pid, actor); audit(actor, "payment.captured", "payment", pid, strategy_id)
        return pid
    @app.post("/payments/unlock-verify")
    async def unlock_verify(body: UnlockVerifyIn, request: Request):
        row = current_customer(request)
        if has_entitlement(row["id"], body.strategy_id):
            return {"status": "unlocked", "strategy_id": body.strategy_id, "already_unlocked": True}
        if not s.razorpay_configured: err(503, "Payment verification is not configured yet; unlock remains pending owner confirmation")
        if body.razorpay_order_id and body.razorpay_signature:
            expected = hmac_sha256_hex(s.razorpay_key_secret, f"{body.razorpay_order_id}|{body.razorpay_payment_id}".encode())
            if not hmac.compare_digest(expected, body.razorpay_signature): err(400, "Razorpay checkout signature is invalid")
        try: payment = await RazorpayClient(s).fetch_payment(body.razorpay_payment_id)
        except Exception: err(502, "Could not verify payment with Razorpay")
        notes = payment.get("notes") or {}
        if payment.get("status") != "captured" or int(payment.get("amount", 0)) != s.unlock_amount_paise or payment.get("currency") != "INR":
            err(402, "Payment is not a captured ₹99 unlock payment")
        if notes.get("customer_id") and str(notes["customer_id"]) != str(row["id"]): err(409, "Payment belongs to another account")
        if notes.get("strategy_id") and notes["strategy_id"] != body.strategy_id: err(409, "Payment belongs to another strategy")
        order_id = body.razorpay_order_id or payment.get("order_id")
        pid = record_captured_payment(row["id"], body.strategy_id, body.razorpay_payment_id, order_id, s.unlock_amount_paise, row["email"])
        return {"status": "unlocked", "strategy_id": body.strategy_id, "payment_id": pid}
    @app.post("/webhooks/razorpay")
    async def razorpay_webhook(request: Request):
        raw = await request.body()
        if not s.razorpay_webhook_secret: err(503, "Razorpay webhook is not configured")
        signature = request.headers.get("x-razorpay-signature", "")
        if not hmac.compare_digest(hmac_sha256_hex(s.razorpay_webhook_secret, raw), signature): err(400, "Invalid webhook signature")
        try: payload = json.loads(raw)
        except Exception: err(400, "Invalid webhook payload")
        event_id = request.headers.get("x-razorpay-event-id") or hashlib.sha256(raw).hexdigest()
        if db.one("SELECT id FROM webhook_events WHERE provider='razorpay' AND event_id=?", (event_id,)):
            return {"status": "duplicate_ignored"}
        db.execute("INSERT INTO webhook_events(provider,event_id,event_type,payload_hash,processed_at) VALUES('razorpay',?,?,?,?)",
                   (event_id, payload.get("event"), hashlib.sha256(raw).hexdigest(), iso(now())))
        if payload.get("event") == "payment.captured":
            entity = (((payload.get("payload") or {}).get("payment") or {}).get("entity") or {})
            notes = entity.get("notes") or {}; order_id = entity.get("order_id")
            local = db.one("SELECT * FROM payments WHERE razorpay_order_id=?", (order_id,)) if order_id else None
            customer_id = int(notes["customer_id"]) if str(notes.get("customer_id", "")).isdigit() else (local["customer_id"] if local else None)
            strategy_id = notes.get("strategy_id") or (local["strategy_id"] if local else None)
            if customer_id and strategy_id and int(entity.get("amount", 0)) == s.unlock_amount_paise:
                record_captured_payment(customer_id, strategy_id, entity["id"], order_id, s.unlock_amount_paise, "razorpay-webhook")
        return {"status": "ok"}

    @app.get("/reports/{strategy_id}/monthly")
    def monthly_report(strategy_id: str, request: Request):
        try: strat = reports.strategy(strategy_id)
        except PrivateDataUnavailable:
            return JSONResponse({"status": "private_data_unavailable", "entitled": False,
                "monthly_returns": [], "error": "Report history has not been imported to the backend yet"},
                status_code=503)
        if not strat: err(404, "Strategy not found")
        customer = optional_customer(request)
        entitled = bool(customer and has_entitlement(customer["id"], strat["id"]))
        current_ym = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m")
        rows = strat.get("monthly_returns") or []
        visible = rows if entitled else [r for r in rows if r.get("ym") == current_ym]
        locked_yms = [] if entitled else sorted(r["ym"] for r in rows if r.get("ym") and r["ym"] != current_ym)
        return {"strategy_id": strat["id"], "code": strat.get("code"), "entitled": entitled,
                "current_month": current_ym, "monthly_returns": visible,
                "locked_months": locked_yms, "locked_months_count": len(locked_yms),
                "monthly_years": sorted({r["ym"][:4] for r in rows if r.get("ym")})}
    @app.get("/reports/{strategy_id}")
    def full_report(strategy_id: str, request: Request):
        row = current_customer(request)
        try: strat = reports.strategy(strategy_id)
        except PrivateDataUnavailable:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "Report history has not been imported to the backend yet"}, status_code=503)
        if not strat: err(404, "Strategy not found")
        if not has_entitlement(row["id"], strat["id"]): err(403, "Unlock this strategy history to access the full report")
        history = reports.history(strat["id"])
        if history is None:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "Full report history has not been imported to the backend yet"}, status_code=503)
        stats = strat.get("stats") or {}
        rows = strat.get("monthly_returns") or []
        worst_month = min(rows, key=lambda r: r.get("pnl", 0), default=None)
        # Recovery time: longest peak-to-recovery span on the equity curve.
        recovery = None
        curve = [float(pt[1]) for pt in (strat.get("equity_curve") or []) if len(pt) > 1]
        if len(curve) > 1:
            peak, peak_i, worst_span = curve[0], 0, 0
            for i, v in enumerate(curve):
                if v >= peak:
                    worst_span = max(worst_span, i - peak_i); peak, peak_i = v, i
            recovery = max(worst_span, len(curve) - 1 - peak_i)
        risk_detail = {
            "worst_day": stats.get("worst_day"), "best_day": stats.get("best_day"),
            "worst_month": worst_month, "max_dd": stats.get("max_dd"),
            "max_dd_pct": stats.get("max_dd_pct"),
            "max_consec_losses": stats.get("max_consec_losses"),
            "max_consec_wins": stats.get("max_consec_wins"),
            "recovery_sessions": recovery,
        }
        return {"strategy": {k: strat.get(k) for k in ("id", "code", "name", "stats", "monthly_returns",
                        "recent_sessions", "equity_curve", "drawdown_curve")},
                "risk_detail": risk_detail, "history": history}
    @app.get("/reports/{strategy_id}/files/{kind}")
    def report_file(strategy_id: str, kind: str, request: Request):
        row = current_customer(request)
        if kind not in {"pdf", "csv"}: err(404, "Unknown report file type")
        try: strat = reports.strategy(strategy_id)
        except PrivateDataUnavailable:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "Report files have not been imported to the backend yet"}, status_code=503)
        if not strat: err(404, "Strategy not found")
        if not has_entitlement(row["id"], strat["id"]): err(403, "Unlock this strategy history to download its report files")
        path = reports.report_file(strat["id"], kind)
        if path is None:
            return JSONResponse({"status": "private_data_unavailable",
                "error": "Report file has not been imported to the backend yet"}, status_code=503)
        audit(row["email"], "report.download", "strategy", strat["id"], kind)
        return FileResponse(path, filename=path.name,
                            media_type="application/pdf" if kind == "pdf" else "text/csv")

    @app.post("/leads", status_code=201)
    def create_lead(body: LeadIn):
        if body.website: return {"status": "received"}  # honeypot: accept silently, store nothing
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", str(body.email)): err(422, "Valid email required")
        cur = db.execute("""INSERT INTO leads(name,email,phone,strategy_interest,message,source,created_at)
                            VALUES(?,?,?,?,?,?,?)""", (body.name.strip(), str(body.email).lower(), body.phone.strip(),
                            body.strategy_interest.strip(), body.message.strip(), body.source.strip(), iso(now())))
        status = "stored"
        if s.email_configured and s.leads_email:
            try: status = email_svc.send(s.leads_email, f"Stratexa consultation lead: {body.name}",
                    f"Name: {body.name}\nEmail: {body.email}\nPhone: {body.phone}\nInterest: {body.strategy_interest}\n\n{body.message}")
            except Exception: status = "notification_failed"
        db.execute("UPDATE leads SET notification_status=? WHERE id=?", (status, cur.lastrowid))
        return {"status": "received", "lead_id": cur.lastrowid, "notification_status": status}

    @app.get("/admin/customers")
    def admin_customers(request: Request, admin=Depends(require_admin)):
        return {"customers": [public_customer(r) for r in db.all("SELECT * FROM customers ORDER BY created_at DESC")]}
    @app.post("/admin/customers")
    def admin_create_customer(body: AdminCustomerIn, request: Request, admin=Depends(require_admin)):
        username=body.username.strip()
        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,80}",username): err(422,"Invalid username")
        email=str(body.email).lower() if body.email else f"{username.lower()}@customers.stratexa.in"
        row=db.one("SELECT * FROM customers WHERE lower(username)=lower(?) OR email=?",(username,email))
        if row:
            cid=row["id"]; db.execute("UPDATE customers SET name=?,username=?,email=?,password_hash=?,updated_at=? WHERE id=?",
                (body.name.strip(),username,email,hash_password(body.password),iso(now()),cid))
            db.execute("DELETE FROM sessions WHERE customer_id=?",(cid,))
        else:
            cid=db.execute("INSERT INTO customers(name,email,username,password_hash,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                (body.name.strip(),email,username,hash_password(body.password),iso(now()),iso(now()))).lastrowid
        with db.tx() as c:
            c.execute("DELETE FROM customer_strategies WHERE customer_id=?",(cid,))
            for x in body.strategies:
                section=x.section.lower() if x.section.lower() in {"subscribed","prebuilt","own"} else "subscribed"
                c.execute("""INSERT INTO customer_strategies(customer_id,strategy_key,name,mode,portal_url,description,sort_order,
                    section,broker,capital_inr,status,settings_enabled,settings_schema_json,settings_json,snapshot_json,created_at,updated_at)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",(cid,x.strategy_key,x.name,x.mode.upper(),x.portal_url,x.description,x.sort_order,
                    section,x.broker,x.capital_inr,x.status,1 if x.settings_enabled else 0,
                    json.dumps(x.settings_schema),json.dumps(x.settings),json.dumps(x.snapshot),iso(now()),iso(now())))
        audit(str(admin["email"]),"admin.customer_provision","customer",cid,username)
        return {"status":"provisioned","customer":public_customer(db.one("SELECT * FROM customers WHERE id=?",(cid,))),
                "strategies":assigned_strategies(cid)}
    @app.post("/admin/customers/password")
    def admin_set_password(body: AdminPasswordIn, request: Request, admin=Depends(require_admin)):
        row=db.one("SELECT * FROM customers WHERE lower(username)=lower(?)",(body.username.strip(),))
        if not row: err(404,"Customer not found")
        db.execute("UPDATE customers SET password_hash=?,updated_at=? WHERE id=?",(hash_password(body.password),iso(now()),row["id"]))
        db.execute("DELETE FROM sessions WHERE customer_id=?",(row["id"],))
        audit(str(admin["email"]),"admin.customer_password_reset","customer",row["id"],body.username)
        return {"status":"password_updated","username":row["username"]}
    @app.post("/admin/entitlements")
    def admin_grant(body: EntitlementIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.customer_email).lower(),))
        if not row: err(404, "Customer not found")
        grant_entitlement(row["id"], body.strategy_id, None, "admin"); audit(str(admin["email"]), "admin.grant", "customer", row["id"], body.strategy_id)
        return {"status": "granted", "customer_email": row["email"], "strategy_id": body.strategy_id}
    @app.delete("/admin/entitlements")
    def admin_revoke(body: EntitlementIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.customer_email).lower(),))
        if not row: err(404, "Customer not found")
        db.execute("UPDATE entitlements SET revoked_at=? WHERE customer_id=? AND strategy_id=? AND kind=?",
                   (iso(now()), row["id"], body.strategy_id, body.kind))
        audit(str(admin["email"]), "admin.revoke", "customer", row["id"], body.strategy_id)
        return {"status": "revoked"}
    @app.post("/admin/payments/confirm")
    def admin_confirm(body: AdminConfirmIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.customer_email).lower(),))
        if not row: err(404, "Customer not found")
        pid = record_captured_payment(row["id"], body.strategy_id, body.razorpay_payment_id, None, body.amount_paise, "admin-confirmation")
        return {"status": "unlocked", "payment_id": pid, "strategy_id": body.strategy_id}
    @app.get("/admin/leads")
    def admin_leads(request: Request, admin=Depends(require_admin)):
        return {"leads": [dict(r) for r in db.all("SELECT * FROM leads ORDER BY created_at DESC LIMIT 200")]}
    @app.post("/admin/password-reset-code")
    def admin_reset_code(body: ResetRequestIn, request: Request, admin=Depends(require_admin)):
        row = db.one("SELECT * FROM customers WHERE email=?", (str(body.email).lower(),))
        if not row: err(404, "Customer not found")
        token = new_token()
        db.execute("""INSERT INTO password_resets(customer_id,token_hash,expires_at,created_at,delivery_status)
                      VALUES(?,?,?,?, 'owner_whatsapp')""", (row["id"], token_hash(token), iso(now()+timedelta(hours=1)), iso(now())))
        audit(str(admin["email"]), "admin.reset_code", "customer", row["id"])
        return {"reset_token": token, "expires_in_minutes": 60,
                "delivery": "Send this one-time code to the customer through WhatsApp; never log it."}
    return app

app = create_app()
