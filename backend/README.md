# Stratexa OVH backend API

FastAPI service for `api.stratexa.in`: customer accounts, Google sign-in,
Razorpay-verified ₹249 history unlocks, entitlements, gated monthly/backtest
reports, entitled live-dashboard proxy, consultation leads and admin basics.
The static GitHub Pages frontend calls this API; secrets live only in the OVH
server environment.

## Run locally
Python 3.14 is the staging target (Ubuntu 26.04 / Python 3.14.4 on OVH);
use a dedicated venv for this service, never the existing `anand_bot/venv`.
On the OVH host Uvicorn binds `127.0.0.1:8010` behind the existing Nginx
(see `deploy/DEPLOY_OVH.md`); port 8000 belongs to `anand_dashboard.service`.
```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env   # edit locally; never commit real secrets
set -a; . ./.env; set +a
.venv/bin/uvicorn stratexa_api.main:app --host 127.0.0.1 --port 8010
.venv/bin/python -m pytest -q
```

## Endpoints
- `GET /health`, `GET /health/ready`
- `POST /auth/register|login|google|logout`, `GET /auth/me`
- `POST /auth/password-reset/request|confirm`
- `GET /customer/dashboard|entitlements|payments|live`
- `POST /payments/unlock-order|unlock-verify`, `POST /webhooks/razorpay`
- `GET /reports/{strategy_id}/monthly` (current IST month public; full
  history only with entitlement), `GET /reports/{strategy_id}` (entitled:
  monthly + equity/DD curves + history), `GET /reports/{strategy_id}/files/{pdf,csv}`
  (entitled report download from the private dir)
- `POST /leads`
- Admin (`X-Admin-Key` or promoted admin session): `GET /admin/customers|leads`,
  `POST|DELETE /admin/entitlements`, `POST /admin/payments/confirm`,
  `POST /admin/password-reset-code`

Sessions are opaque tokens stored hashed server-side and sent as HttpOnly
cookies (Bearer also accepted). Passwords use PBKDF2-HMAC-SHA256 (600k rounds).
Google sign-in is disabled until `GOOGLE_CLIENT_ID` is set, then ID tokens are
verified server-side. Razorpay order/verify/webhook paths are disabled until
keys/webhook secret are set in the server environment; a payment ID alone
never unlocks. Email uses SMTP when configured; otherwise password resets are
owner-issued codes (admin endpoint, delivered via WhatsApp) and leads are
stored for admin review — nothing is fake-sent.

## Data and locked reports
SQLite is the default small-scale store (WAL mode). Entitlement-gated report
data lives only under `PRIVATE_DATA_DIR` (default
`/var/lib/stratexa-api/private`, containing `portal_summary.json`,
`portal_history/`, `reports/`); see `docs/PRIVATE_DATA_LOCKDOWN.md` for the
inventory, migration script and guard. Production refuses private paths
inside a public web root, and unimported data returns
`503 private_data_unavailable` instead of simulated values. The public
frontend ships only a redacted summary (current IST month, no curves/history)
and CI fails if gated data reaches the built assets.

## Admin bootstrap
```bash
.venv/bin/python -m stratexa_api.cli create-admin hello@stratexa.in
# or, for an existing customer:
.venv/bin/python -m stratexa_api.cli promote-admin customer@example.com
```
