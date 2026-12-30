from __future__ import annotations
import csv, hashlib, io, json, re, smtplib, time, zlib
from dataclasses import dataclass
from datetime import date, datetime, timezone
from email.message import EmailMessage
from pathlib import Path
from zoneinfo import ZoneInfo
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


# --- Authenticated current-session trades (free login, not public) ---
_STANDALONE_FEED_IDS = {v: k for k, v in STRATEGY_FEED_KEYS.items()
                        if k in {"strat_bc", "strat_orb", "strat_4l", "strat_hw", "strat_dm"}}
def _f(v):
    try:
        x = float(str(v).replace(",", "")); return x if x == x and abs(x) != float("inf") else None
    except (TypeError, ValueError): return None
def _generic_reason(raw, is_open):
    if is_open: return "Open"
    r = str(raw or "").lower()
    if "trail" in r or "tsl" in r: return "Trailing"
    if "target" in r or re.search(r"\btp\b", r) or "profit" in r: return "Target"
    if "adjust" in r or "roll" in r or "hedge" in r or "revers" in r or "flip" in r: return "Adjustment"
    if "square" in r or "eod" in r: return "Square-off"
    if "time" in r or "expir" in r or "session" in r: return "Time Exit"
    if "stop" in r or re.search(r"\bsl\b", r) or "risk" in r or "loss" in r: return "Stop Loss"
    return "Square-off"
def _clean_instrument(v):
    s = re.sub(r"\b(Fyers|Shoonya|Finvasia)\b", "", str(v or ""), flags=re.I)
    s = re.sub(r"\b(?:C-)?FN\d{5,}\b", "", s)
    s = re.sub(r"\b\d{1,2}:\d{2}(:\d{2})?\b", "", s)
    return re.sub(r"\s{2,}", " ", s).strip(" |-") or "—"
def _leg_date(p, session):
    for k in ("entry_time", "entry_date", "date", "exit_time", "exit_date"):
        d = str(p.get(k) or "")[:10]
        if re.fullmatch(r"20\d{2}-\d{2}-\d{2}", d): return d
    return session
def parse_current_trades(data: dict, strategy_id: str) -> dict | None:
    """Allowlisted current/last-session legs from the internal feed.
    Strips spot, order/trade ids, broker, client and rule text."""
    if not isinstance(data, dict): return None
    sd = None
    key = STRATEGY_FEED_KEYS.get(strategy_id, strategy_id)
    if isinstance(data.get(key), dict): sd = data[key]
    elif isinstance(data.get(strategy_id), dict): sd = data[strategy_id]
    else:
        for bot in data.get("standalone_bots") or []:
            if isinstance(bot, dict) and _STANDALONE_FEED_IDS.get(str(bot.get("id"))) == strategy_id:
                sd = bot; break
    if sd is None: return None
    session = str(sd.get("session_date") or data.get("session_date")
                  or str(data.get("last_update") or "")[:10] or "")[:10]
    open_raw = sd.get("positions") or sd.get("open_legs") or sd.get("open_positions") or []
    closed_raw = sd.get("closed_positions") or sd.get("closed_legs") or []
    open_raw = [p for p in open_raw if isinstance(p, dict) and p.get("active") is not False]
    closed_raw = [p for p in closed_raw if isinstance(p, dict)]
    # Public window: current session + previous 2 trading sessions only.
    # Older legs stay behind the ₹249 history unlock, never in this payload.
    dates = sorted({_leg_date(p, session) for p in closed_raw if _leg_date(p, session) <= session},
                   reverse=True)
    if session not in dates and open_raw:
        dates = [session] + dates
    sessions = dates[:3]
    if not sessions:
        sessions = [session]
    session = sessions[0]
    closed = [p for p in closed_raw if _leg_date(p, session) in sessions]
    legs = []
    for p, is_open in [(p, True) for p in open_raw] + [(p, False) for p in closed]:
        side = str(p.get("side") or p.get("order_type") or "SELL").upper()
        side = "BUY" if "BUY" in side else "SELL"
        qty = _f(p.get("qty") if p.get("qty") is not None else p.get("quantity")) or 1
        entry = _f(p.get("entry_price") if p.get("entry_price") is not None else p.get("entry"))
        exit_px = None if is_open else _f(p.get("exit_price") if p.get("exit_price") is not None else p.get("exit"))
        ltp = _f(p.get("current_price") if p.get("current_price") is not None else p.get("ltp")) if is_open else exit_px
        pnl = _f(p.get("pnl") if p.get("pnl") is not None else p.get("unrealized_pnl"))
        if pnl is None and entry is not None and ltp is not None:
            pnl = (entry - ltp) * qty if side == "SELL" else (ltp - entry) * qty
        pnl = round(pnl or 0.0, 2)
        legs.append({
            "entry_date": _leg_date(p, session),
            "instrument": _clean_instrument(p.get("instrument") or p.get("tsym") or p.get("symbol") or sd.get("name")),
            "expiry": str(p.get("expiry") or p.get("expiry_date") or "—")[:20],
            "side": side, "qty": int(qty) if float(qty).is_integer() else qty,
            "entry_price": entry, "exit_price": exit_px, "ltp": ltp,
            "realised_pnl": pnl if not is_open else 0.0,
            "unrealised_pnl": pnl if is_open else 0.0,
            "gross_pnl": pnl,
            "status": "Open" if is_open else "Closed",
            "exit_reason": _generic_reason(p.get("exit_reason") or p.get("reason"), is_open),
        })
    realised = round(sum(l["realised_pnl"] for l in legs), 2)
    unrealised = round(sum(l["unrealised_pnl"] for l in legs), 2)
    session_totals = {}
    for d in sessions:
        dl = [l for l in legs if l["entry_date"] == d]
        session_totals[d] = {
            "realised_pnl": round(sum(l["realised_pnl"] for l in dl), 2),
            "unrealised_pnl": round(sum(l["unrealised_pnl"] for l in dl), 2),
            "gross_pnl": round(sum(l["gross_pnl"] for l in dl), 2),
            "open_count": sum(1 for l in dl if l["status"] == "Open"),
            "closed_count": sum(1 for l in dl if l["status"] == "Closed")}
    return {"strategy_id": strategy_id, "session_date": session, "sessions": sessions,
            "session_totals": session_totals,
            "currency": sd.get("currency") or "INR", "status": sd.get("status") or "",
            "legs": legs, "open_count": len(open_raw), "closed_count": len(closed),
            "realised_pnl": realised, "unrealised_pnl": unrealised,
            "gross_pnl": round(realised + unrealised, 2),
            "basis": "Gross before brokerage/slippage/taxes · today + past 2 sessions public · full history ₹249"}

IST = ZoneInfo("Asia/Kolkata")
REPORT_MAX_BYTES = 64 * 1024 * 1024
_FILENAME_DATE_RE = re.compile(
    r"(20\d{2})[-_.](\d{2})[-_.](\d{2})|(20\d{2})(\d{2})(\d{2})"
    r"|(\d{2})[-_.](\d{2})[-_.](20\d{2})")
# CSV columns that must never reach an entitled download: spot (reveals
# strategy logic) and internal-broker / account identifiers.
_FORBIDDEN_CSV_TOKENS = ("spot", "clientid", "fyers", "shoonya",
                         "finvasia", "orderid", "tradeid", "portalurl")
# Exact broker-identity columns only: a legit "brokerage" column passes.
_FORBIDDEN_CSV_EXACT = {"broker", "brokername", "brokerid", "brokeraccount"}
_PDF_FORBIDDEN = (b"spot at entry", b"spot at exit", b"spot_at_entry",
                  b"spot_at_exit", b"spot entry", b"spot exit",
                  b"entry spot", b"exit spot", b"fyers")

def filename_date(name: str) -> date | None:
    """First plausible YYYY-MM-DD / YYYYMMDD / DD-MM-YYYY date in a name."""
    for m in _FILENAME_DATE_RE.finditer(name or ""):
        g = m.groups()
        try:
            if g[0]: return date(int(g[0]), int(g[1]), int(g[2]))
            if g[3]: return date(int(g[3]), int(g[4]), int(g[5]))
            return date(int(g[8]), int(g[7]), int(g[6]))
        except ValueError:
            continue
    return None

def validate_csv_bytes(data: bytes) -> tuple[bool, str]:
    if not data.strip():
        return False, "empty_csv"
    text = data[:65536].decode("utf-8-sig", "replace")
    first = next((ln for ln in text.splitlines() if ln.strip()), "")
    try:
        headers = next(csv.reader(io.StringIO(first)))
    except Exception:
        return False, "unparseable_csv_header"
    headers = [h.strip() for h in headers if h.strip()]
    if len(headers) < 2:
        return False, "csv_header_too_few_columns"
    for h in headers:
        norm = re.sub(r"[^a-z0-9]", "", h.lower())
        if norm in _FORBIDDEN_CSV_EXACT or \
                any(tok in norm for tok in _FORBIDDEN_CSV_TOKENS):
            return False, f"forbidden_csv_column:{h}"
    return True, "ok"

def validate_pdf_bytes(data: bytes) -> tuple[bool, str]:
    if not data.startswith(b"%PDF"):
        return False, "missing_pdf_header"
    if b"%%EOF" not in data[-4096:]:
        return False, "truncated_pdf_no_eof"
    # Raw-byte scan plus FlateDecode stream scan (stdlib zlib only, no
    # heavy PDF dependency). Compressed text that is not Flate, or text
    # drawn as glyph ids, will not be caught here -- the daily generator
    # must still emit the approved spot-free format; this is a guardrail.
    haystacks = [data.lower()]
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", data, re.S):
        try:
            haystacks.append(zlib.decompress(m.group(1)).lower())
        except Exception:
            pass
    for hay in haystacks:
        for needle in _PDF_FORBIDDEN:
            if needle in hay:
                return False, f"forbidden_pdf_text:{needle.decode()}"
    return True, "ok"

def validate_report_bytes(kind: str, data: bytes) -> tuple[bool, str]:
    if len(data) > REPORT_MAX_BYTES:
        return False, "report_too_large"
    if kind == "pdf":
        return validate_pdf_bytes(data)
    if kind == "trades":
        from .trade_report import validate_trade_csv_bytes
        return validate_trade_csv_bytes(data)
    return validate_csv_bytes(data)

def validate_report_file(path: Path, kind: str) -> tuple[bool, str]:
    try:
        if path.stat().st_size > REPORT_MAX_BYTES:
            return False, "report_too_large"
        return validate_report_bytes(kind, path.read_bytes())
    except OSError as e:
        return False, f"unreadable:{type(e).__name__}"

def _norm_stem(stem: str) -> str:
    return re.sub(r"[\s]+", "_", str(stem or "").strip().lower())

def report_refs(strat: dict | None, record: dict | None, kind: str) -> tuple[str, list[str], set[str]]:
    """(exact filename from the history record, candidate stems, generic stems).

    Stems cover the record's pdf_file/csv_file stems (both kinds, since a
    daily pair often shares one base name) plus CODE_id / id_CODE / id /
    code, so dated variants like STEM_2026-12-29.pdf and
    CODE_strat_7_2026-12-29.pdf map to the strategy.
    """
    record = record or {}
    exact = Path(str(record.get(f"{kind}_file") or record.get(f"{kind}_url") or "")).name
    stems: list[str] = []
    for k in (kind, "pdf" if kind == "csv" else "csv"):
        ref = Path(str(record.get(f"{k}_file") or record.get(f"{k}_url") or "")).name
        if ref:
            stems.append(_norm_stem(Path(ref).stem))
    sid = _norm_stem((strat or {}).get("id") or "")
    code = _norm_stem((strat or {}).get("code") or "")
    for s in (f"{code}_{sid}" if code and sid else "", f"{sid}_{code}" if code and sid else "",
              sid, code):
        if s:
            stems.append(s)
    seen, out = set(), []
    for s in stems:
        if s and s not in seen:
            seen.add(s); out.append(s)
    # Bare id/code stems are generic: APEX_2026-12-29.pdf maps to APEX, but
    # APEX_PRO_2026-12-29.pdf must not (it may be another strategy).
    generic = {s for s in (sid, code) if s and s not in
               {_norm_stem(Path(str(record.get(f"{k}_file") or "")).stem)
                for k in ("pdf", "csv")}}
    return exact, out, generic

def _stem_matches(stem: str, stems: list[str], generic: set[str] | None = None) -> bool:
    stem = _norm_stem(stem)
    generic = generic or set()
    for base in stems:
        if stem == base:
            return True
        if stem.startswith(base) and len(stem) > len(base) and stem[len(base)] in "_-. ":
            rest = stem[len(base):].strip("_-. ")
            if rest in {"latest", "current", "updated", "report", "reports"}:
                return True
            if base in generic:
                # Generic code/id: only a pure dated suffix counts.
                if _FILENAME_DATE_RE.fullmatch(rest):
                    return True
            elif filename_date(rest) is not None:
                return True
        if stem.endswith(base) and len(stem) > len(base) and stem[-len(base) - 1] in "_-. ":
            if filename_date(stem[: -len(base)]) is not None:
                return True
    return False

def candidate_report_files(directory: Path, strat: dict | None,
                           record: dict | None, kind: str) -> list[Path]:
    """Matching files in `directory` (top level only), newest mtime first;
    filename date then name break mtime ties."""
    exact, stems, generic = report_refs(strat, record, kind)
    if not stems or not directory.is_dir():
        return []
    out = []
    for path in directory.iterdir():
        if not path.is_file() or path.suffix.lower() != f".{kind}":
            continue
        if exact and path.name.lower() == exact.lower():
            out.append(path)
        elif _stem_matches(path.stem, stems, generic):
            out.append(path)
    def key(path: Path):
        try:
            mtime = path.stat().st_mtime
        except OSError:
            mtime = 0.0
        fdate = filename_date(path.name)
        return (mtime, fdate.toordinal() if fdate else 0, path.name.lower())
    return sorted(out, key=key, reverse=True)

@dataclass(frozen=True)
class LatestReport:
    path: Path
    kind: str
    updated_at: datetime  # aware, Asia/Kolkata, from file mtime
    @property
    def filename(self) -> str:
        return self.path.name
    @property
    def updated_at_iso(self) -> str:
        return self.updated_at.isoformat(timespec="seconds")
    @property
    def updated_at_human(self) -> str:
        return self.updated_at.strftime("%d %b %Y, %I:%M %p IST")

def ist_from_mtime(mtime: float) -> datetime:
    return datetime.fromtimestamp(mtime, tz=timezone.utc).astimezone(IST)


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

class ManifestStore:
    """Resolves latest customer-safe PDF/CSV from report_pipeline manifest.json.

    Refuses internal/ paths, private-flagged files, failed leak scans,
    non-OK strategies, paths outside the manifest root, and SHA-256
    mismatches. Internal trade CSVs are therefore never served.
    """
    def __init__(self, manifest_path: Path):
        self.manifest_path = Path(manifest_path)
    def _load(self) -> dict:
        return json.loads(self.manifest_path.read_text(encoding="utf-8"))
    def resolve_entry(self, strategy_id_or_code: str) -> dict | None:
        try:
            strats = self._load().get("strategies") or {}
        except (OSError, ValueError):
            return None
        if strategy_id_or_code in strats:
            return strats[strategy_id_or_code]
        for entry in strats.values():
            if str(entry.get("code") or "").upper() == str(strategy_id_or_code).upper():
                return entry
        return None
    def get_customer_file(self, strategy_id_or_code: str, kind: str) -> LatestReport | None:
        if kind not in {"pdf", "csv", "trades"}:
            return None
        entry = self.resolve_entry(strategy_id_or_code)
        if not entry or entry.get("status") != "OK":
            return None
        if not (entry.get("leak_scan") or {}).get("passed"):
            return None
        key = {"pdf": "customer_pdf", "csv": "customer_day_csv",
               "trades": "customer_trade_csv"}[kind]
        raw_path = (entry.get("paths") or {}).get(key)
        fmeta = (entry.get("files") or {}).get(key) or {}
        if not raw_path or fmeta.get("private"):
            return None
        path = Path(raw_path).resolve()
        root = self.manifest_path.resolve().parent
        if root not in path.parents or "internal" in path.parts or not path.is_file():
            return None
        expected = fmeta.get("sha256")
        if expected and _sha256_file(path) != expected:
            return None
        if kind == "trades":
            from .trade_report import trade_csv_gross, validate_trade_csv_bytes
            data = path.read_bytes()
            if not validate_trade_csv_bytes(data)[0]:
                return None
            metrics = entry.get("metrics") or {}
            gross = metrics.get("gross_pnl", metrics.get("total_gross_pnl"))
            if gross is not None and abs(trade_csv_gross(data) - float(gross)) > 0.01:
                return None
        updated = None
        raw_updated = entry.get("report_updated_at_ist")
        if raw_updated:
            try:
                updated = datetime.fromisoformat(str(raw_updated)).astimezone(IST)
            except ValueError:
                updated = None
        return LatestReport(path=path, kind=kind,
                            updated_at=updated or ist_from_mtime(path.stat().st_mtime))


class PrivateDataUnavailable(FileNotFoundError):
    """Private report payloads have not been imported to OVH yet."""

class ReportStore:
    """Reads entitlement-gated report data from the OVH-private directory.

    In production it refuses paths inside a public web root, so a
    misconfiguration can never re-expose locked history through the API
    while the same files are also downloadable statically.
    """
    def __init__(self, settings: Settings):
        self.s = settings
        self._valid_cache: dict[tuple, bool] = {}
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
    def _is_valid(self, path: Path, kind: str) -> bool:
        try:
            st = path.stat()
        except OSError:
            return False
        key = (str(path), kind, st.st_mtime_ns, st.st_size)
        if key not in self._valid_cache:
            self._valid_cache[key] = validate_report_file(path, kind)[0]
        return self._valid_cache[key]

    def _latest(self, strat: dict | None, record: dict | None, kind: str) -> LatestReport | None:
        """Newest VALID report file for a strategy in the private reports
        dir. Invalid newer files (spot CSV, bad/leaky PDF) are skipped in
        favour of the newest older valid file; None means the caller
        falls back to the generated day-level interim report."""
        if kind not in {"pdf", "csv"} or not record:
            return None  # trades: manifest-only, never legacy dir guessing
        files_dir = self._guard_path(Path(self.s.files_dir))
        for path in candidate_report_files(files_dir, strat, record, kind):
            if self._is_valid(path, kind):
                return LatestReport(path=path, kind=kind,
                                    updated_at=ist_from_mtime(path.stat().st_mtime))
        return None

    def latest_report(self, strategy_id: str, kind: str) -> LatestReport | None:
        # Daily report_pipeline manifest is authoritative when present;
        # legacy private reports dir remains the fallback.
        try:
            found = ManifestStore(self._guard_path(Path(self.s.manifest_path))).get_customer_file(strategy_id, kind)
            if found is not None and self._is_valid(found.path, kind):
                return found
        except PrivateDataUnavailable:
            return None
        try:
            strat, record = self._history_record(strategy_id)
            return self._latest(strat, record, kind)
        except PrivateDataUnavailable:
            return None

    def history(self, strategy_id: str) -> dict | None:
        # Resolve code -> id first so APEX and strat_2 both work, without path traversal.
        strat = self.strategy(strategy_id)
        sid = strat.get("id") if strat else strategy_id
        if not sid or "/" in sid or ".." in sid: return None
        p = self._guard_path(Path(self.s.history_dir) / f"{sid}.json")
        if not p.is_file():
            entry = ManifestStore(self._guard_path(Path(self.s.manifest_path))).resolve_entry(sid)
            if not entry:
                return None
            record = {"strategy_id": sid, "sessions": []}
            data = dict(record)
            latest = {k: self.latest_report(sid, k) for k in ("pdf", "csv", "trades")}
            for kind in ("pdf", "csv", "trades"):
                found = latest[kind]
                data[f"has_{kind}_file"] = bool(found)
                data[f"has_{kind}"] = bool(found)
                data[f"{kind}_updated_at"] = found.updated_at_iso if found else None
                data[f"{kind}_updated_at_human"] = found.updated_at_human if found else None
            stamps = [x.updated_at for x in latest.values() if x]
            newest = max(stamps) if stamps else None
            data["report_updated_at"] = newest.isoformat(timespec="seconds") if newest else None
            data["report_updated_at_human"] = (
                newest.strftime("%d %b %Y, %I:%M %p IST") if newest else None)
            data["last_session_date"] = entry.get("last_session_date")
            return data
        record = json.loads(p.read_text())
        # Never hand back public download URLs; files are served entitled-only
        # via /reports/{id}/files/{pdf,csv,trades}. Expose availability + freshness.
        data = dict(record)
        data.pop("pdf_url", None); data.pop("pdf_file", None)
        data.pop("csv_url", None); data.pop("csv_file", None)
        gen = bool(data.get("sessions") or (strat and strat.get("monthly_returns")))
        latest = {k: (self.latest_report(sid, k) or self._latest(strat, record, k)) for k in ("pdf", "csv", "trades")}
        for kind in ("pdf", "csv", "trades"):
            found = latest[kind]
            data[f"has_{kind}_file"] = bool(found or (gen and kind != "trades"))
            data[f"has_{kind}"] = data[f"has_{kind}_file"]
            data[f"{kind}_updated_at"] = found.updated_at_iso if found else None
            data[f"{kind}_updated_at_human"] = found.updated_at_human if found else None
        stamps = [x.updated_at for x in latest.values() if x]
        newest = max(stamps) if stamps else None
        data["report_updated_at"] = newest.isoformat(timespec="seconds") if newest else None
        data["report_updated_at_human"] = (
            newest.strftime("%d %b %Y, %I:%M %p IST") if newest else None)
        return data

    def report_file(self, strategy_id: str, kind: str) -> Path | None:
        """Latest valid entitled report file in the private files dir
        (basename-mapped from the private history record; no traversal)."""
        found = self.latest_report(strategy_id, kind)
        return found.path if found else None

    def report_download(self, strategy_id: str, kind: str) -> tuple[bytes, str, str, datetime | None] | None:
        """(bytes, filename, source, updated_at): the latest valid daily
        file when one exists, else the generated day-level interim report.
        A spot-bearing CSV / leaky PDF is never served."""
        found = self.latest_report(strategy_id, kind)
        if found is not None:
            try:
                return found.path.read_bytes(), found.filename, "latest", found.updated_at
            except OSError:
                pass
        generated = self.generated_report(strategy_id, kind)
        if generated is None:
            return None
        body, filename = generated
        return body, filename, "generated", None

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
        if kind == "trades":
            legs = []
            for sess in sessions:
                for leg in sess.get("positions") or sess.get("legs") or []:
                    if isinstance(leg, dict):
                        legs.append({**leg, "entry_date": leg.get("entry_date")
                                     or sess.get("iso_date") or sess.get("date")})
            if not legs:
                return None
            from .trade_report import generate_customer_trade_csv
            data, meta = generate_customer_trade_csv(legs)
            return (data, f"{code}_Full_Trades.csv") if meta["leak_scan_passed"] else None
        if kind == "csv":
            return self._report_csv(code, sessions), f"{code}_Daywise_Report.csv"
        if kind == "pdf":
            return self._report_pdf(strat, sessions), f"{code}_Report.pdf"
        return None

    @staticmethod
    def _report_csv(code: str, sessions: list) -> bytes:
        """Interim day-level report: no spot, strikes/instruments, or
        entry/exit prices (those reveal strategy logic)."""
        import csv, io
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["strategy", "date", "session_pnl_inr", "cumulative_pnl_inr",
                    "legs", "capital_required_inr", "result", "exit_reason"])
        cumulative = 0.0
        for sess in sessions:
            try:
                pnl = float(sess.get("pnl") or 0)
            except (TypeError, ValueError):
                pnl = 0.0
            cumulative += pnl
            legs = sess.get("leg_count")
            if legs is None:
                legs = len(sess.get("positions") or [])
            w.writerow([code, sess.get("iso_date") or sess.get("date") or "",
                        f"{pnl:.2f}", f"{cumulative:.2f}", legs,
                        sess.get("capital_required", ""),
                        "Win" if pnl > 0 else "Loss" if pnl < 0 else "Flat",
                        sess.get("exit_reason", "")])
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
