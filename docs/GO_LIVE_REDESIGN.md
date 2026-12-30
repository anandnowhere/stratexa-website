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

## Backend (OVHcloud, `api.stratexa.in`) — staging deployed
Implemented with HttpOnly secure session cookies, CORS restricted to
`https://stratexa.in` and `https://www.stratexa.in`, rate limiting,
password hashing, and database backups with tested restore:

- `POST /auth/register` `{name,email,password}`
- `POST /auth/login` `{email,password}`
- `POST /auth/google` `{credential}` — verify Google ID token server-side
  against the configured OAuth client ID/audience.
- `POST /auth/logout`, `GET /auth/me`
- `GET /customer/dashboard` — payments, unlocks/reports, live entitlements
- `GET /customer/entitlements` — strategy IDs unlocked for the account
- `POST /payments/unlock-order` `{strategy_id, amount_paise: 24900}`
- `POST /payments/unlock-verify` `{strategy_id, razorpay_payment_id}` —
  verify with Razorpay server-side (captured, ₹249, account/strategy binding)
  before granting entitlement. A payment ID alone must never unlock.
- `POST /webhooks/razorpay` — verify webhook signature; handle
  `payment.captured`; idempotent entitlement/payment recording.

Live feed: `dashboard.stratexa.in/api/status` on OVHcloud with HTTPS/CORS.
Retire `anand.stratexa.in` fallback only after OVH cutover is verified.
**Never run legacy Anand AWS and OVH live execution simultaneously** —
stop/disable legacy services/crons before enabling OVH live execution to
prevent duplicate orders.

## Verified staging state (2026-12-28 IST)
- [x] Backend live at `api.stratexa.in` on OVH: separate `stratexa-api`
  systemd service (127.0.0.1:8010), own venv, separate Nginx site,
  Let's Encrypt HTTPS, behind Cloudflare orange cloud with Full (Strict).
  Bot Fight Mode disabled (it challenged non-browser API traffic);
  API cache bypass/no-store verified (`cf-cache-status: DYNAMIC`,
  `cache-control: no-store`, never `HIT`).
- [x] Staging frontend live at `app.stratexa.in`, built from this PR branch
  with private-data prepare + strict guard, separate Nginx site,
  Let's Encrypt HTTPS, Cloudflare proxied, `noindex`.
- [x] Google OAuth configured (origins: apex, `www`, and staging `app`);
  Google sign-in verified on staging.
- [x] Razorpay **test mode** configured; test ₹249 checkout captured,
  entitlement granted and entitled full report verified. Browser
  unlock-verify path works.
- [ ] Razorpay webhook deliveries returned 400 invalid signature —
  webhook secret mismatch to fix and retest (see blockers).
- [x] Google Workspace SMTP configured (existing Google MX/SPF/DKIM,
  DMARC present); test email sent successfully.
- [x] Private data migrated to the OVH private directory (79 files,
  manifest written); unentitled monthly view verified current-month-only
  with earlier months locked; entitled full report verified.
- [x] Daily local backups (DB + env + private data) with SHA-256 checksum
  and restore-integrity check verified; 14-day retention.
- [x] CI private-data guard enabled in deploy + PR workflows; guard run
  reported passing.
- [x] Existing `anand_*` services and the existing Nginx default site
  untouched throughout staging deployment.

## Remaining go-live blockers
- [ ] Fix Razorpay webhook secret mismatch; retest webhook delivery →
  entitlement without relying on browser unlock-verify.
- [ ] Swap Razorpay test keys/webhook to live keys/webhook (secrets in
  server env only) and update the public frontend key ID in
  `public/config.js`; retest with a small live payment/refund plan.
- [ ] Off-server backup copy (current backups are on the same OVH disk)
  with tested restore.
- [ ] Market-hours live PnL feed verification and `dashboard` cutover,
  with the legacy AWS duplicate-execution safeguard: stop/disable legacy
  execution before OVH live execution; never run both live.
- [ ] Final content/legal/prices/GST sign-off; public vs customer-only
  strategies decision.
- [ ] Customer entitlements/import for 3 external clients + 1 internal
  desk; leads destination confirmation.
- [ ] Hostinger registrar/email scope confirmation (DNS is in Cloudflare;
  email MX/SPF/DKIM are Google Workspace).
- [ ] Rotate the old ops passcode; owner decision on git-history exposure
  (previously published private values cannot be unpublished by this PR).
- [ ] Decide whether `app.stratexa.in` stays as staging after launch; if
  not, remove its API CORS origin and Google OAuth origin.
- [ ] Launch window + rollback tag; merge this PR only on owner approval,
  then verify GitHub Pages deploy, private static URLs 404, login,
  unlock, reports and live ticker on production.

## Backend implementation (this branch)
The OVH API is implemented in `backend/` (FastAPI + SQLite; staging runbook
in `backend/deploy/DEPLOY_OVH.md`): auth/sessions, Google verification when
configured, Razorpay order/verify/webhook with idempotency, ₹249
entitlements, gated monthly/full reports, entitled live proxy, leads and
admin basics, with tests in `backend/tests/`. Staging decisions for the
actual OVH host (Ubuntu 26.04, Python 3.14.4): separate `stratexa-api`
systemd service with its own venv on 127.0.0.1:8010 (8000 belongs to the
existing `anand_dashboard.service`; all `anand_*` services and the existing
Nginx default site stay untouched), new Nginx server block for
`api.stratexa.in`, Let's Encrypt via Certbot while DNS-only, optional
Cloudflare orange-cloud Full (Strict) with cache/WAF bypass only after
staging verification. Requirements pin the FastAPI/Pydantic/Uvicorn
versions proven on that host's Python 3.14. It is deployed to staging
(`api.stratexa.in`, with the staging frontend at `app.stratexa.in`);
see the verified staging checklist above. Production launch still
requires the remaining blockers, including the Razorpay webhook-secret
fix and test→live key swap. `main` remains untouched until owner-approved
merge.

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
