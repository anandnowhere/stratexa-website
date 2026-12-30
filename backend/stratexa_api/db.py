from __future__ import annotations
import sqlite3, threading
from contextlib import contextmanager
from pathlib import Path

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY);
INSERT OR IGNORE INTO schema_version(version) VALUES (1);
CREATE TABLE IF NOT EXISTS customers(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL UNIQUE,
 password_hash TEXT, google_sub TEXT UNIQUE, is_admin INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL, last_seen_at TEXT);
CREATE TABLE IF NOT EXISTS password_resets(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL,
 delivery_status TEXT NOT NULL DEFAULT 'pending_owner');
CREATE TABLE IF NOT EXISTS payments(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER REFERENCES customers(id),
 strategy_id TEXT, purpose TEXT NOT NULL DEFAULT 'unlock', amount_paise INTEGER NOT NULL,
 currency TEXT NOT NULL DEFAULT 'INR', status TEXT NOT NULL DEFAULT 'created',
 razorpay_order_id TEXT UNIQUE, razorpay_payment_id TEXT UNIQUE, receipt TEXT,
 raw_status TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, captured_at TEXT);
CREATE TABLE IF NOT EXISTS entitlements(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 strategy_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'history_unlock', payment_id INTEGER REFERENCES payments(id),
 granted_by TEXT NOT NULL DEFAULT 'payment', created_at TEXT NOT NULL, revoked_at TEXT,
 UNIQUE(customer_id,strategy_id,kind));
CREATE TABLE IF NOT EXISTS webhook_events(
 id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL, event_id TEXT NOT NULL,
 event_type TEXT, payload_hash TEXT NOT NULL, processed_at TEXT NOT NULL, UNIQUE(provider,event_id));
CREATE TABLE IF NOT EXISTS leads(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT DEFAULT '',
 strategy_interest TEXT DEFAULT '', message TEXT NOT NULL, source TEXT DEFAULT 'website',
 status TEXT NOT NULL DEFAULT 'new', notification_status TEXT NOT NULL DEFAULT 'stored',
 created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL,
 entity TEXT DEFAULT '', entity_id TEXT DEFAULT '', detail TEXT DEFAULT '', created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_sessions_customer ON sessions(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments(customer_id,created_at);
CREATE INDEX IF NOT EXISTS idx_entitlements_customer ON entitlements(customer_id,revoked_at);
CREATE TABLE IF NOT EXISTS customer_strategies(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 strategy_key TEXT NOT NULL, name TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'PAPER',
 portal_url TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(customer_id,strategy_key));
CREATE INDEX IF NOT EXISTS idx_customer_strategies_customer ON customer_strategies(customer_id,sort_order);
CREATE TABLE IF NOT EXISTS customer_strategy_notes(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 strategy_key TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_customer_strategy_notes_customer
 ON customer_strategy_notes(customer_id,strategy_key,created_at);
CREATE TABLE IF NOT EXISTS intraday_mtm(
 strategy_id TEXT NOT NULL, date TEXT NOT NULL, minute INTEGER NOT NULL,
 mtm REAL NOT NULL, realized REAL NOT NULL DEFAULT 0, unrealized REAL NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'recorded',
 updated_at TEXT NOT NULL, PRIMARY KEY(strategy_id,date,minute));
CREATE INDEX IF NOT EXISTS idx_intraday_mtm_date ON intraday_mtm(date,strategy_id);
CREATE TABLE IF NOT EXISTS portal_snapshots(
 customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 strategy_key TEXT NOT NULL, as_of TEXT NOT NULL, payload_json TEXT NOT NULL,
 updated_at TEXT NOT NULL, PRIMARY KEY(customer_id,strategy_key));
CREATE TABLE IF NOT EXISTS portal_account_snapshots(
 customer_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
 as_of TEXT NOT NULL, payload_json TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS portal_intraday(
 customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 strategy_key TEXT NOT NULL, date TEXT NOT NULL, minute INTEGER NOT NULL,
 mtm REAL NOT NULL, realised REAL NOT NULL DEFAULT 0, unrealised REAL NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL, PRIMARY KEY(customer_id,strategy_key,date,minute));
CREATE INDEX IF NOT EXISTS idx_portal_intraday_date ON portal_intraday(date,customer_id,strategy_key);
CREATE TABLE IF NOT EXISTS portal_notifications(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 strategy_key TEXT, event_id TEXT NOT NULL, time_ist TEXT, level TEXT NOT NULL DEFAULT 'info',
 title TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
 UNIQUE(customer_id,event_id));
CREATE INDEX IF NOT EXISTS idx_portal_notifications_customer
 ON portal_notifications(customer_id,created_at DESC);
CREATE TABLE IF NOT EXISTS portal_sync_state(
 customer_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
 last_attempt_at TEXT, last_success_at TEXT, last_error TEXT,
 status TEXT NOT NULL DEFAULT 'never');

CREATE TABLE IF NOT EXISTS deployment_orders(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, strategy_id TEXT NOT NULL, strategy_code TEXT NOT NULL DEFAULT '',
 strategy_name TEXT NOT NULL DEFAULT '', lots INTEGER NOT NULL DEFAULT 1,
 capital_inr REAL, broker TEXT NOT NULL DEFAULT '', params_json TEXT NOT NULL DEFAULT '{}',
 item_paise INTEGER NOT NULL, onboarding_paise INTEGER NOT NULL DEFAULT 0,
 pro_care_paise INTEGER NOT NULL DEFAULT 0, total_paise INTEGER NOT NULL,
 recurring_paise INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'INR',
 status TEXT NOT NULL DEFAULT 'created', status_note TEXT NOT NULL DEFAULT '',
 payment_id INTEGER REFERENCES payments(id), razorpay_order_id TEXT UNIQUE,
 notification_status TEXT NOT NULL DEFAULT 'stored',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, paid_at TEXT);
CREATE INDEX IF NOT EXISTS idx_deployment_orders_customer
 ON deployment_orders(customer_id,created_at DESC);
CREATE TABLE IF NOT EXISTS strategy_requests(
 id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 kind TEXT NOT NULL DEFAULT 'custom', strategy_name TEXT NOT NULL DEFAULT '',
 rules TEXT NOT NULL DEFAULT '', underlying TEXT NOT NULL DEFAULT '',
 timeframe TEXT NOT NULL DEFAULT '', entry_rules TEXT NOT NULL DEFAULT '',
 exit_rules TEXT NOT NULL DEFAULT '', stop_loss TEXT NOT NULL DEFAULT '',
 target TEXT NOT NULL DEFAULT '', max_loss TEXT NOT NULL DEFAULT '',
 capital_inr REAL, broker TEXT NOT NULL DEFAULT '',
 contact_name TEXT NOT NULL DEFAULT '', contact_email TEXT NOT NULL DEFAULT '',
 contact_phone TEXT NOT NULL DEFAULT '', consent_nda INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'new', admin_note TEXT NOT NULL DEFAULT '',
 notification_status TEXT NOT NULL DEFAULT 'stored',
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_strategy_requests_customer
 ON strategy_requests(customer_id,created_at DESC);
"""

class Database:
    def __init__(self, path: str):
        self.path = path
        self._lock = threading.RLock()
        if path != ":memory:":
            Path(path).expanduser().parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.executescript(SCHEMA)
            cols={r[1] for r in self._conn.execute("PRAGMA table_info(customers)")}
            if "username" not in cols:
                self._conn.execute("ALTER TABLE customers ADD COLUMN username TEXT")
            if "phone" not in cols:
                self._conn.execute("ALTER TABLE customers ADD COLUMN phone TEXT DEFAULT ''")
            # Phone verification (mandatory for new accounts; existing rows grandfathered)
            if "phone_verification_status" not in cols:
                self._conn.execute("ALTER TABLE customers ADD COLUMN phone_verification_status TEXT DEFAULT 'unverified'")
                # Accounts that existed before this migration keep portal/dashboard access;
                # they are prompted to verify but not locked out.
                self._conn.execute("UPDATE customers SET phone_verification_status='grandfathered'")
            if "phone_verified_at" not in cols:
                self._conn.execute("ALTER TABLE customers ADD COLUMN phone_verified_at TEXT")
            self._conn.execute("""CREATE TABLE IF NOT EXISTS phone_verifications(
             id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
             phone TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
             attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, confirmed_at TEXT,
             method TEXT NOT NULL DEFAULT 'whatsapp_manual', rejected_at TEXT)""")
            self._conn.execute("""CREATE TABLE IF NOT EXISTS email_otps(
             id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'signup',
             code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
             expires_at TEXT NOT NULL, created_at TEXT NOT NULL, consumed_at TEXT)""")
            self._conn.execute("CREATE INDEX IF NOT EXISTS idx_email_otps_email ON email_otps(email,purpose,created_at)")
            pv_cols={r[1] for r in self._conn.execute("PRAGMA table_info(phone_verifications)")}
            if "rejected_at" not in pv_cols:
                self._conn.execute("ALTER TABLE phone_verifications ADD COLUMN rejected_at TEXT")
            # Deployed-dashboard assignment metadata (Tradetron-style sections/settings).
            cs_cols={r[1] for r in self._conn.execute("PRAGMA table_info(customer_strategies)")}
            for col,ddl in {
                "section":"ALTER TABLE customer_strategies ADD COLUMN section TEXT NOT NULL DEFAULT 'subscribed'",
                "broker":"ALTER TABLE customer_strategies ADD COLUMN broker TEXT NOT NULL DEFAULT ''",
                "capital_inr":"ALTER TABLE customer_strategies ADD COLUMN capital_inr REAL",
                "status":"ALTER TABLE customer_strategies ADD COLUMN status TEXT NOT NULL DEFAULT 'deployed'",
                "settings_enabled":"ALTER TABLE customer_strategies ADD COLUMN settings_enabled INTEGER NOT NULL DEFAULT 0",
                "settings_schema_json":"ALTER TABLE customer_strategies ADD COLUMN settings_schema_json TEXT NOT NULL DEFAULT '[]'",
                "settings_json":"ALTER TABLE customer_strategies ADD COLUMN settings_json TEXT NOT NULL DEFAULT '{}'",
                "settings_status":"ALTER TABLE customer_strategies ADD COLUMN settings_status TEXT NOT NULL DEFAULT 'synced'",
                "snapshot_json":"ALTER TABLE customer_strategies ADD COLUMN snapshot_json TEXT NOT NULL DEFAULT '{}'",
            }.items():
                if col not in cs_cols: self._conn.execute(ddl)
            pay_cols={r[1] for r in self._conn.execute("PRAGMA table_info(payments)")}
            for col,ddl in {
                "deployment_order_id":"ALTER TABLE payments ADD COLUMN deployment_order_id INTEGER",
                "breakdown_json":"ALTER TABLE payments ADD COLUMN breakdown_json TEXT NOT NULL DEFAULT '{}'",
            }.items():
                if col not in pay_cols: self._conn.execute(ddl)
            self._conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_username ON customers(username) WHERE username IS NOT NULL")
            self._conn.commit()
    @contextmanager
    def tx(self):
        with self._lock:
            try:
                yield self._conn
                self._conn.commit()
            except Exception:
                self._conn.rollback(); raise
    def one(self, sql, params=()):
        with self._lock: return self._conn.execute(sql, params).fetchone()
    def all(self, sql, params=()):
        with self._lock: return self._conn.execute(sql, params).fetchall()
    def execute(self, sql, params=()):
        with self.tx() as c: return c.execute(sql, params)
