# Stratexa redesign — go-live architecture

## Frontend (this repo, GitHub Pages)
- Static Vite site on GitHub Pages (`www.stratexa.in`), GA4 `G-M3LCVRSQTK` preserved.
- Dark/light mode, correct logo, scrolling live PnL ticker (`/live-ticker.js`).
- One Strategies hub: Live Marketplace (monthly license, `/portal.html`) |
  Pre-built & Custom (one-time setup, `/strategies.html`).
- Strategy detail shows live session MTM, open positions and LTPs when the
  live feed provides them; otherwise honest awaiting/stale states.
- Monthly Gross P&L: current IST month public; earlier months and year
  totals locked until the backend confirms a customer entitlement.
- Customer Login (`/login.html`) replaces Live Demo. Email/Google UI calls
  the OVH backend; no local/fake accounts. Public config lives in
  `/config.js` (public identifiers only — never secrets).

## Backend (OVHcloud, `api.stratexa.in`) — required before launch
Implement with HttpOnly secure session cookies, CORS restricted to
`https://stratexa.in` and `https://www.stratexa.in`, rate limiting,
password hashing, and database backups with tested restore:

- `POST /auth/register` `{name,email,password}`
- `POST /auth/login` `{email,password}`
- `POST /auth/google` `{credential}` — verify Google ID token server-side
  against the configured OAuth client ID/audience.
- `POST /auth/logout`, `GET /auth/me`
- `GET /customer/dashboard` — payments, unlocks/reports, live entitlements
- `GET /customer/entitlements` — strategy IDs unlocked for the account
- `POST /payments/unlock-order` `{strategy_id, amount_paise: 9900}`
- `POST /payments/unlock-verify` `{strategy_id, razorpay_payment_id}` —
  verify with Razorpay server-side (captured, ₹99, account/strategy binding)
  before granting entitlement. A payment ID alone must never unlock.
- `POST /webhooks/razorpay` — verify webhook signature; handle
  `payment.captured`; idempotent entitlement/payment recording.

Live feed: `dashboard.stratexa.in/api/status` on OVHcloud with HTTPS/CORS.
Retire `anand.stratexa.in` fallback only after OVH cutover is verified.
**Never run legacy Anand AWS and OVH live execution simultaneously** —
stop/disable legacy services/crons before enabling OVH live execution to
prevent duplicate orders.

## Remaining go-live blockers
- OVH backend deployed to staging (`api.stratexa.in` DNS-only record added;
  separate `stratexa-api` service on 127.0.0.1:8010 behind existing Nginx,
  Let's Encrypt via Certbot — see `backend/deploy/DEPLOY_OVH.md`);
  `dashboard` DNS/SSL cutover; DB/backups.
- Google OAuth client ID + authorized origins; email provider + SPF/DKIM/DMARC.
- Razorpay live keys (server env only) + webhook; final prices/GST details.
- Hostinger exact scope (registrar/email; DNS observed in Cloudflare);
  launch target/window.
- Public vs customer-only strategies; customer entitlements (3 external
  clients + 1 internal desk); leads destination; legal/pricing sign-off.
- Rollback: revert GitHub Pages to tagged commit; OVH via systemd/git revert;
  legacy AWS cold standby only.

## Backend implementation (this branch)
The OVH API is implemented in `backend/` (FastAPI + SQLite; staging runbook
in `backend/deploy/DEPLOY_OVH.md`): auth/sessions, Google verification when
configured, Razorpay order/verify/webhook with idempotency, ₹99
entitlements, gated monthly/full reports, entitled live proxy, leads and
admin basics, with tests in `backend/tests/`. Staging decisions for the
actual OVH host (Ubuntu 26.04, Python 3.14.4): separate `stratexa-api`
systemd service with its own venv on 127.0.0.1:8010 (8000 belongs to the
existing `anand_dashboard.service`; all `anand_*` services and the existing
Nginx default site stay untouched), new Nginx server block for
`api.stratexa.in`, Let's Encrypt via Certbot while DNS-only, optional
Cloudflare orange-cloud Full (Strict) with cache/WAF bypass only after
staging verification. Requirements pin the FastAPI/Pydantic/Uvicorn
versions proven on that host's Python 3.14. It is not deployed yet;
staging deployment, Google/email/Razorpay configuration and private
report-data relocation remain go-live blockers.

## Private-data lockdown (this branch)
Locked monthly history and full report payloads are stripped/redacted from
the public frontend (redacted current-month-only summary, placeholders at the
branch tip, `prepare-public` + strict guard on built assets (CI guard
workflows enabled by owner; guard run reported passing), internal
ops/analytics pages excluded and seed data stripped). Backend serves full
monthly/curves/history and PDF/CSV only to entitled customers from
`PRIVATE_DATA_DIR` on OVH. See `docs/PRIVATE_DATA_LOCKDOWN.md` for inventory
and migration. Previously published values remain in git history/live-site
caches — this branch does not erase that exposure; history rewrite is a
separate owner decision.
