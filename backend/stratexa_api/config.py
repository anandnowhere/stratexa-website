from __future__ import annotations
import os
from dataclasses import dataclass, field

def _bool(name: str, default: bool) -> bool:
    v = os.getenv(name)
    return default if v is None else v.strip().lower() in {"1", "true", "yes", "on"}

@dataclass(frozen=True)
class Settings:
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    database_path: str = field(default_factory=lambda: os.getenv("DATABASE_PATH", "stratexa.db"))
    session_cookie_name: str = field(default_factory=lambda: os.getenv("SESSION_COOKIE_NAME", "stratexa_session"))
    session_ttl_days: int = field(default_factory=lambda: int(os.getenv("SESSION_TTL_DAYS", "30")))
    cookie_secure: bool = field(default_factory=lambda: _bool("COOKIE_SECURE", True))
    cookie_samesite: str = field(default_factory=lambda: os.getenv("COOKIE_SAMESITE", "lax"))
    cors_origins: tuple[str, ...] = field(default_factory=lambda: tuple(
        x.strip() for x in os.getenv("CORS_ORIGINS", "https://stratexa.in,https://www.stratexa.in").split(",") if x.strip()))
    rate_limit_per_minute: int = field(default_factory=lambda: int(os.getenv("RATE_LIMIT_PER_MINUTE", "120")))
    auth_rate_limit_per_minute: int = field(default_factory=lambda: int(os.getenv("AUTH_RATE_LIMIT_PER_MINUTE", "20")))
    admin_api_key: str = field(default_factory=lambda: os.getenv("ADMIN_API_KEY", ""))
    admin_emails: tuple[str, ...] = field(default_factory=lambda: tuple(
        x.strip().lower() for x in os.getenv("ADMIN_EMAILS", "hello@stratexa.in").split(",") if x.strip()))
    google_client_id: str = field(default_factory=lambda: os.getenv("GOOGLE_CLIENT_ID", ""))
    razorpay_key_id: str = field(default_factory=lambda: os.getenv("RAZORPAY_KEY_ID", ""))
    razorpay_key_secret: str = field(default_factory=lambda: os.getenv("RAZORPAY_KEY_SECRET", ""))
    razorpay_webhook_secret: str = field(default_factory=lambda: os.getenv("RAZORPAY_WEBHOOK_SECRET", ""))
    unlock_amount_paise: int = field(default_factory=lambda: int(os.getenv("UNLOCK_AMOUNT_PAISE", "24900")))
    live_feed_urls: tuple[str, ...] = field(default_factory=lambda: tuple(
        x.strip() for x in os.getenv("LIVE_FEED_URLS", "https://dashboard.stratexa.in/api/status").split(",") if x.strip()))
    live_feed_cache_seconds: int = field(default_factory=lambda: int(os.getenv("LIVE_FEED_CACHE_SECONDS", "5")))
    # Loopback-only raw feed (leg detail). Never expose publicly; the
    # current-trades endpoint reads it server-side only (allowlisted output).
    internal_feed_url: str = field(default_factory=lambda: os.getenv(
        "INTERNAL_FEED_URL", "http://127.0.0.1:8000/api/internal/status"))
    intraday_recorder_enabled: bool = field(default_factory=lambda: _bool("INTRADAY_RECORDER_ENABLED", True))
    intraday_recorder_interval_seconds: int = field(default_factory=lambda: int(os.getenv("INTRADAY_RECORDER_INTERVAL_SECONDS", "30")))
    # Entitlement-gated report data lives only in this OVH-private directory
    # (never in the GitHub Pages public/ tree). Individual paths may override.
    private_data_dir: str = field(default_factory=lambda: os.getenv(
        "PRIVATE_DATA_DIR", "/var/lib/stratexa-api/private"))
    report_summary_path: str = field(default_factory=lambda: os.getenv("REPORT_SUMMARY_PATH", ""))
    report_history_dir: str = field(default_factory=lambda: os.getenv("REPORT_HISTORY_DIR", ""))
    report_files_dir: str = field(default_factory=lambda: os.getenv("REPORT_FILES_DIR", ""))
    report_manifest_path: str = field(default_factory=lambda: os.getenv("REPORT_MANIFEST_PATH", ""))
    # Daily generation dir on OVH that sync_latest_reports.py copies FROM
    # (read-only there); entitled downloads are served only from files_dir.
    report_source_dir: str = field(default_factory=lambda: os.getenv(
        "REPORT_SOURCE_DIR", "/home/ubuntu/STRATEXA/Website/public/reports"))
    report_alert_email: str = field(default_factory=lambda: os.getenv(
        "REPORT_ALERT_EMAIL", "hello@stratexa.in"))
    smtp_host: str = field(default_factory=lambda: os.getenv("SMTP_HOST", ""))
    smtp_port: int = field(default_factory=lambda: int(os.getenv("SMTP_PORT", "587")))
    smtp_username: str = field(default_factory=lambda: os.getenv("SMTP_USERNAME", ""))
    smtp_password: str = field(default_factory=lambda: os.getenv("SMTP_PASSWORD", ""))
    smtp_from: str = field(default_factory=lambda: os.getenv("SMTP_FROM", "hello@stratexa.in"))
    smtp_use_tls: bool = field(default_factory=lambda: _bool("SMTP_USE_TLS", True))
    leads_email: str = field(default_factory=lambda: os.getenv("LEADS_EMAIL", "hello@stratexa.in"))
    customer_portal_tokens: str = field(default_factory=lambda: os.getenv("CUSTOMER_PORTAL_TOKENS", ""))
    # Central portal sync: PORTAL_SYNC_TARGETS=Krishna=https://...,Sandip=https://...
    # with per-customer tokens in PORTAL_SYNC_TOKEN_<USERNAME> (env file only).
    portal_sync_enabled: bool = field(default_factory=lambda: _bool("PORTAL_SYNC_ENABLED", True))
    portal_sync_targets: str = field(default_factory=lambda: os.getenv("PORTAL_SYNC_TARGETS", ""))
    portal_sync_market_interval_seconds: int = field(default_factory=lambda: int(
        os.getenv("PORTAL_SYNC_MARKET_INTERVAL_SECONDS", "20")))
    portal_sync_off_interval_seconds: int = field(default_factory=lambda: int(
        os.getenv("PORTAL_SYNC_OFF_INTERVAL_SECONDS", "300")))
    public_site_url: str = field(default_factory=lambda: os.getenv("PUBLIC_SITE_URL", "https://www.stratexa.in").rstrip("/"))

    @property
    def summary_path(self) -> str:
        return self.report_summary_path or f"{self.private_data_dir}/portal_summary.json"
    @property
    def history_dir(self) -> str:
        return self.report_history_dir or f"{self.private_data_dir}/portal_history"
    @property
    def files_dir(self) -> str:
        return self.report_files_dir or f"{self.private_data_dir}/reports"
    @property
    def manifest_path(self) -> str:
        return self.report_manifest_path or f"{self.private_data_dir}/report_pipeline/manifest.json"
    @property
    def razorpay_configured(self) -> bool:
        return bool(self.razorpay_key_id and self.razorpay_key_secret)
    @property
    def email_configured(self) -> bool:
        return bool(self.smtp_host and self.smtp_from)
