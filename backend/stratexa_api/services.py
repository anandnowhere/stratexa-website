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

class PrivateDataUnavailable(FileNotFoundError):
    """Private report payloads have not been imported to OVH yet."""

class ReportStore:
    """Reads entitlement-gated report data from the OVH-private directory.

    In production it refuses paths inside a public web root, so a
    misconfiguration can never re-expose locked history through the API
    while the same files are also downloadable statically.
    """
    def __init__(self, settings: Settings): self.s = settings
    def _guard_path(self, path: Path) -> Path:
        if self.s.app_env == "production" and "public" in path.parts:
            raise PrivateDataUnavailable("private data path points into a public web root")
        return path
    def available(self) -> bool:
        try:
            return self._guard_path(Path(self.s.summary_path)).is_file()
        except PrivateDataUnavailable:
            return False
    def _summary(self) -> dict:
        path = self._guard_path(Path(self.s.summary_path))
        if not path.is_file():
            raise PrivateDataUnavailable("private report summary not imported yet")
        return json.loads(path.read_text())
    def strategy(self, strategy_id: str) -> dict | None:
        for s in self._summary().get("strategies", []):
            if strategy_id in {s.get("id"), s.get("code")}: return s
        return None
    def history(self, strategy_id: str) -> dict | None:
        # Resolve code -> id first so APEX and strat_2 both work, without path traversal.
        strat = self.strategy(strategy_id)
        sid = strat.get("id") if strat else strategy_id
        if not sid or "/" in sid or ".." in sid: return None
        p = self._guard_path(Path(self.s.history_dir) / f"{sid}.json")
        if not p.is_file(): return None
        data = json.loads(p.read_text())
        # Never hand back public download URLs; files are served entitled-only
        # via /reports/{id}/files/{pdf,csv}. Expose availability flags instead.
        data = dict(data)
        pdf_ref = data.pop("pdf_url", None) or data.pop("pdf_file", None)
        csv_ref = data.pop("csv_url", None) or data.pop("csv_file", None)
        gen = bool(data.get("sessions"))
        data["has_pdf_file"] = bool(gen or (pdf_ref and self.report_file(sid, "pdf")))
        data["has_csv_file"] = bool(gen or (csv_ref and self.report_file(sid, "csv")))
        return data
    def report_file(self, strategy_id: str, kind: str) -> Path | None:
        """Resolve an entitled report PDF/CSV inside the private files dir.

        The filename comes from the private history record (basename only),
        so callers cannot traverse outside the private directory.
        """
        strat = self.strategy(strategy_id)
        sid = strat.get("id") if strat else strategy_id
        if not sid or "/" in sid or ".." in sid: return None
        hist_path = self._guard_path(Path(self.s.history_dir) / f"{sid}.json")
        if not hist_path.is_file(): return None
        record = json.loads(hist_path.read_text())
        raw = record.get(f"{kind}_file") or record.get(f"{kind}_url") or ""
        name = Path(str(raw)).name
        if not name: return None
        candidate = self._guard_path(Path(self.s.files_dir) / name)
        return candidate if candidate.is_file() else None

    # -- Generated entitled reports (real private data only) ----------------
    # If the original imported PDF/CSV file is absent but the private
    # history record exists, generate the download from that same record
    # instead of returning private_data_unavailable to an entitled customer.
    def _history_record(self, strategy_id: str) -> tuple[dict | None, dict | None]:
        strat = self.strategy(strategy_id)
        sid = strat.get("id") if strat else strategy_id
        if not sid or "/" in sid or ".." in sid:
            return strat, None
        p = self._guard_path(Path(self.s.history_dir) / f"{sid}.json")
        if not p.is_file():
            return strat, None
        return strat, json.loads(p.read_text())

    def generatable(self, strategy_id: str) -> bool:
        try:
            strat, record = self._history_record(strategy_id)
        except PrivateDataUnavailable:
            return False
        return bool(strat and record and (record.get("sessions") or strat.get("monthly_returns")))

    def generated_report(self, strategy_id: str, kind: str) -> tuple[bytes, str] | None:
        """Return (bytes, filename) generated from private data, or None."""
        try:
            strat, record = self._history_record(strategy_id)
        except PrivateDataUnavailable:
            return None
        if not strat or not record:
            return None
        sessions = record.get("sessions") or []
        if not sessions and not strat.get("monthly_returns"):
            return None
        code = str(strat.get("code") or strat.get("id") or "strategy")
        if kind == "csv":
            return self._report_csv(code, sessions), f"{code}_Trades.csv"
        if kind == "pdf":
            return self._report_pdf(strat, sessions), f"{code}_Report.pdf"
        return None

    @staticmethod
    def _report_csv(code: str, sessions: list) -> bytes:
        import csv, io
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["strategy", "date", "instrument", "side", "qty",
                    "entry_price", "exit_price", "leg_pnl", "exit_reason",
                    "session_pnl", "capital_required"])
        for sess in sessions:
            date = sess.get("iso_date") or sess.get("date") or ""
            legs = sess.get("positions") or []
            if legs:
                for leg in legs:
                    w.writerow([code, date, leg.get("instrument", ""),
                                leg.get("order_type", ""), leg.get("qty", ""),
                                leg.get("entry_price", ""), leg.get("exit_price", ""),
                                leg.get("pnl", ""), leg.get("exit_reason", ""),
                                sess.get("pnl", ""), sess.get("capital_required", "")])
            else:
                w.writerow([code, date, "", "", "", "", "", "",
                            sess.get("exit_reason", ""), sess.get("pnl", ""),
                            sess.get("capital_required", "")])
        return buf.getvalue().encode("utf-8")

    @staticmethod
    def _report_pdf(strat: dict, sessions: list) -> bytes:
        from datetime import datetime
        from zoneinfo import ZoneInfo
        code = str(strat.get("code") or strat.get("id") or "Strategy")
        stats = strat.get("stats") or {}
        now = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%d %b %Y, %I:%M %p IST")
        def money(v):
            try:
                n = float(v)
            except (TypeError, ValueError):
                return "-"
            return f"{'-' if n < 0 else ''}Rs {abs(n):,.2f}"
        lines = [
            f"STRATEXA.IN - {code} {strat.get('name') or ''}".strip(),
            f"Entitled full-history report - generated {now}",
            "Gross basis (0 brokerage / slippage / taxes in records).",
            "Past performance does not guarantee future returns. Software and",
            "automation tools only; not investment advice; not SEBI-registered.",
            "",
            f"Sessions: {stats.get('sessions', len(sessions))}   "
            f"Period: {stats.get('date_from', '-')} to {stats.get('date_to', '-')}",
            f"Gross PnL: {money(stats.get('gross_pnl'))}   "
            f"ROC: {stats.get('roc_pct', '-')}%   Capital: {strat.get('capital_label') or money(strat.get('capital_inr'))}",
            f"Max drawdown: {stats.get('max_dd_pct', '-')}% ({money(stats.get('max_dd'))})   "
            f"Worst day: {money(stats.get('worst_day'))}   Best day: {money(stats.get('best_day'))}",
            "",
            "Monthly gross PnL",
        ]
        for r in strat.get("monthly_returns") or []:
            lines.append(f"  {r.get('ym', '')}   {money(r.get('pnl'))}")
        lines += ["", "Day-wise sessions (date - gross PnL - legs - exit)"]
        for sess in sessions:
            lines.append(
                f"  {sess.get('iso_date') or sess.get('date') or ''}   "
                f"{money(sess.get('pnl'))}   {sess.get('leg_count', '')} legs   "
                f"{sess.get('exit_reason') or ''}")
        # Minimal valid multi-page PDF (Helvetica, uncompressed text).
        def esc(t):
            return (str(t).replace("\\", "\\\\").replace("(", "\\(")
                    .replace(")", "\\)").encode("latin-1", "replace").decode("latin-1"))
        per_page = 46
        pages = [lines[i:i + per_page] for i in range(0, len(lines), per_page)] or [[]]
        objects: list[bytes] = []
        def add(body: bytes) -> int:
            objects.append(body)
            return len(objects)
        font_id = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
        page_ids = []
        for page in pages:
            stream = ["BT /F1 11 Tf 48 792 Td 15 TL"]
            for i, line in enumerate(page):
                stream.append(f"({esc(line)}) Tj" + (" T*" if i < len(page) - 1 else ""))
            stream.append("ET")
            data = "\n".join(stream).encode("latin-1", "replace")
            content_id = add(b"<< /Length " + str(len(data)).encode() + b" >>\nstream\n" + data + b"\nendstream")
            page_ids.append((content_id, None))
        kids = []
        # Pages object id is after all page objects; reserve by computing.
        pages_id = len(objects) + len(page_ids) + 1
        final_page_ids = []
        for content_id, _ in page_ids:
            pid = add(f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 595 842] "
                      f"/Contents {content_id} 0 R /Resources << /Font << /F1 {font_id} 0 R >> >> >>".encode())
            final_page_ids.append(pid)
        assert add(("<< /Type /Pages /Kids [" +
                    " ".join(f"{p} 0 R" for p in final_page_ids) +
                    f"] /Count {len(final_page_ids)} >>").encode()) == pages_id
        catalog_id = add(f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode())
        out = bytearray(b"%PDF-1.4\n")
        offsets = []
        for i, body in enumerate(objects, start=1):
            offsets.append(len(out))
            out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
        xref = len(out)
        out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
        for off in offsets:
            out += f"{off:010d} 00000 n \n".encode()
        out += (f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n"
                f"startxref\n{xref}\n%%EOF\n").encode()
        return bytes(out)
