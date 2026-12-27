from __future__ import annotations
import json, smtplib, time
from email.message import EmailMessage
from pathlib import Path
import httpx
from .config import Settings

class EmailService:
    def __init__(self, settings: Settings): self.s = settings
    def send(self, to: str, subject: str, body: str) -> str:
        if not self.s.email_configured: return "not_configured"
        msg = EmailMessage(); msg["From"] = self.s.smtp_from; msg["To"] = to; msg["Subject"] = subject
        msg.set_content(body)
        with smtplib.SMTP(self.s.smtp_host, self.s.smtp_port, timeout=15) as smtp:
            if self.s.smtp_use_tls: smtp.starttls()
            if self.s.smtp_username: smtp.login(self.s.smtp_username, self.s.smtp_password)
            smtp.send_message(msg)
        return "sent"

async def verify_google_id_token(settings: Settings, credential: str) -> dict:
    """Verify via Google's tokeninfo endpoint; audience/expiry/issuer checked here."""
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": credential})
    if r.status_code != 200: raise ValueError("Invalid Google credential")
    data = r.json()
    if data.get("aud") != settings.google_client_id: raise ValueError("Google credential audience mismatch")
    if data.get("iss") not in {"accounts.google.com", "https://accounts.google.com"}: raise ValueError("Google credential issuer mismatch")
    if int(data.get("exp", 0)) < int(time.time()): raise ValueError("Google credential expired")
    if str(data.get("email_verified")).lower() != "true" or not data.get("email") or not data.get("sub"):
        raise ValueError("Google account email is not verified")
    return data

class RazorpayClient:
    def __init__(self, settings: Settings): self.s = settings
    async def create_order(self, amount_paise: int, receipt: str, notes: dict) -> dict:
        async with httpx.AsyncClient(timeout=15, auth=(self.s.razorpay_key_id, self.s.razorpay_key_secret)) as c:
            r = await c.post("https://api.razorpay.com/v1/orders", json={
                "amount": amount_paise, "currency": "INR", "receipt": receipt, "notes": notes})
        if r.status_code >= 400: raise RuntimeError("Razorpay order creation failed")
        return r.json()
    async def fetch_payment(self, payment_id: str) -> dict:
        async with httpx.AsyncClient(timeout=15, auth=(self.s.razorpay_key_id, self.s.razorpay_key_secret)) as c:
            r = await c.get(f"https://api.razorpay.com/v1/payments/{payment_id}")
        if r.status_code >= 400: raise RuntimeError("Razorpay payment lookup failed")
        return r.json()

class LiveFeed:
    def __init__(self, settings: Settings):
        self.s = settings; self._cache = None; self._cached_at = 0.0; self._source = None
    async def get(self) -> tuple[dict | None, dict]:
        now = time.time()
        if self._cache is not None and now - self._cached_at < self.s.live_feed_cache_seconds:
            return self._cache, {"status": "live", "source": self._source, "age_seconds": round(now-self._cached_at, 1)}
        errors = []
        for url in self.s.live_feed_urls:
            try:
                async with httpx.AsyncClient(timeout=8) as c:
                    r = await c.get(url, headers={"Accept": "application/json"})
                if r.status_code == 200:
                    data = r.json(); self._cache, self._cached_at, self._source = data, now, url
                    return data, {"status": "live", "source": url, "age_seconds": 0}
                errors.append(f"{url}: HTTP {r.status_code}")
            except Exception as e: errors.append(f"{url}: {type(e).__name__}")
        if self._cache is not None:
            return self._cache, {"status": "stale", "source": self._source,
                                  "age_seconds": round(now-self._cached_at, 1), "errors": errors}
        return None, {"status": "unavailable", "source": None, "age_seconds": None, "errors": errors}

STRATEGY_FEED_KEYS = {
 "strat_1":"strategy_1","strat_2":"strategy_2","strat_3":"strategy_3","strat_4a":"strategy_4a",
 "strat_4b":"strategy_4b","strat_5":"strategy_5","strat_6":"strategy_6","strat_7":"strategy_7",
 "strat_7b":"strategy_8","strat_8":"strategy_9","strat_9":"strategy_10","strat_10":"strategy_11",
 "strat_11":"strategy_12","strat_btc":"strategy_btc","strat_bc":"big_candle_itm1_h400",
 "strat_orb":"opt_orb30_step2010","strat_4l":"short_4lot_r2_notp","strat_hw":"hw_buy_ce",
 "strat_dm":"decay_momentum"}

def filter_live_for_strategies(data: dict, strategy_ids: list[str]) -> dict:
    out = {"spots": data.get("spots"), "last_update": data.get("last_update"), "strategies": {}}
    for sid in strategy_ids:
        key = STRATEGY_FEED_KEYS.get(sid, sid)
        if key in data: out["strategies"][sid] = data[key]
        elif sid in data: out["strategies"][sid] = data[sid]
    return out

class ReportStore:
    """Reads private report data on OVH. Never point this at a public web root in production."""
    def __init__(self, settings: Settings): self.s = settings
    def _summary(self) -> dict:
        if not self.s.report_summary_path: raise FileNotFoundError("REPORT_SUMMARY_PATH not configured")
        return json.loads(Path(self.s.report_summary_path).read_text())
    def strategy(self, strategy_id: str) -> dict | None:
        for s in self._summary().get("strategies", []):
            if strategy_id in {s.get("id"), s.get("code")}: return s
        return None
    def history(self, strategy_id: str) -> dict | None:
        if not self.s.report_history_dir: return None
        # Resolve code -> id first so APEX and strat_2 both work, without path traversal.
        strat = self.strategy(strategy_id)
        sid = strat.get("id") if strat else strategy_id
        if not sid or "/" in sid or ".." in sid: return None
        p = Path(self.s.report_history_dir) / f"{sid}.json"
        return json.loads(p.read_text()) if p.exists() else None
