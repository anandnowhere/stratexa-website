# Deploying the Stratexa API on OVHcloud (staging)

Staging deployment record + runbook. As of 2026-12-28 IST the staging API
is live at `api.stratexa.in` and the staging frontend at
`app.stratexa.in` (built from this PR branch, `noindex`), both behind
Cloudflare orange cloud with Full (Strict) against Let's Encrypt origin
certs. Bot Fight Mode is disabled (it challenged non-browser API traffic);
API cache bypass/no-store is verified (`cf-cache-status: DYNAMIC`).
Google OAuth, Razorpay test mode, Google Workspace SMTP and private-data
migration are configured and verified; the Razorpay webhook secret
mismatch (400 invalid signature) remains to fix/retest, and test keys must
be swapped to live keys at launch. Existing `anand_*` services and the
Nginx default site remain untouched. Production `main` is not merged.

## Host facts this runbook is written for (verified by owner, 2026-12-28)

- Ubuntu 26.04.1 LTS, Python 3.14.4, SSH user `ubuntu`.
- Existing services must stay untouched: `anand_dashboard.service` owns
  `127.0.0.1:8000`, and several other `anand_*` bot services are active.
  **Never stop, restart, or reconfigure `anand_*` services for this API.**
- Existing Nginx: only the `default` site is enabled, serving
  `anand.stratexa.in` and proxying to `127.0.0.1:8000` with a self-signed
  cert. **Do not edit or replace that default site.**
- This API is a separate service: `stratexa-api` (systemd), its own venv
  (never `anand_bot/venv`), Uvicorn on **`127.0.0.1:8010`**, behind a new
  separate Nginx server block for `api.stratexa.in`. No Caddy on this host
  (`Caddyfile.example` is only for a future clean host).
- `requirements.txt` pins FastAPI/Pydantic/Uvicorn versions already proven
  to have working Python 3.14 wheels on this host; no Python downgrade.

## 1. DNS

- `api.stratexa.in` A record → OVH host, **DNS-only (grey cloud)** for
  Certbot issuance and direct staging verification.
- Apex + `www` stay on GitHub Pages. Do not touch `dashboard` /
  `anand.stratexa.in` in this step — the live-feed cutover is separate and
  subject to the duplicate-execution safeguard in §7.
- Email: SPF/DKIM/DMARC for the chosen provider/from-address (later step).

## 2. Server setup (as `ubuntu`, with sudo)

Preflight — confirm 8010 is still free and existing services are as expected:

```bash
python3 --version
sudo ss -ltnp | grep -E ':(80|443|8000|8010)\b' || true
systemctl list-units 'anand_*' --no-pager
ls -l /etc/nginx/sites-enabled/
```

Install only what's missing; do not upgrade/restart existing services:

```bash
sudo apt update
sudo apt install -y git curl python3 python3-venv certbot python3-certbot-nginx

sudo useradd --system --home /opt/stratexa-api --shell /usr/sbin/nologin stratexa-api
sudo mkdir -p /opt/stratexa-api /var/lib/stratexa-api/private/portal_history /var/lib/stratexa-api/private/reports
sudo chmod 700 /var/lib/stratexa-api/private
sudo chown -R stratexa-api:stratexa-api /opt/stratexa-api /var/lib/stratexa-api

sudo -u stratexa-api git clone --branch redesign/customer-hub --single-branch \
  https://github.com/anandnowhere/stratexa-website.git /opt/stratexa-api/repo
sudo ln -s /opt/stratexa-api/repo/backend /opt/stratexa-api/backend

sudo -u stratexa-api python3 -m venv /opt/stratexa-api/backend/.venv
sudo -u stratexa-api /opt/stratexa-api/backend/.venv/bin/pip install -r /opt/stratexa-api/backend/requirements.txt

sudo cp /opt/stratexa-api/backend/.env.example /etc/stratexa-api.env
sudo chown root:stratexa-api /etc/stratexa-api.env
sudo chmod 600 /etc/stratexa-api.env
# Fill /etc/stratexa-api.env on the server only. Secrets never in chat/GitHub.
```

## 3. systemd service (port 8010)

```bash
sudo cp /opt/stratexa-api/backend/deploy/stratexa-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now stratexa-api
systemctl status stratexa-api --no-pager
curl -fsS http://127.0.0.1:8010/health
curl -fsS http://127.0.0.1:8010/health/ready
```

`/health/ready` may report private data unavailable until §5 is done; that
is honest staging state, not a failure to hide. If the service fails, check
`journalctl -u stratexa-api -n 100 --no-pager`. Do not "fix" port conflicts
by touching the service on 8000 — this API belongs on 8010.

## 4. Nginx server block + Let's Encrypt (DNS-only)

Start from an HTTP-only block so Certbot can complete HTTP-01, keeping the
existing default site untouched:

```bash
sudo tee /etc/nginx/sites-available/api.stratexa.in >/dev/null <<'NGINX'
server {
    listen 80;
    server_name api.stratexa.in;
    client_max_body_size 1m;
    location / {
        proxy_pass http://127.0.0.1:8010;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
NGINX
sudo ln -s /etc/nginx/sites-available/api.stratexa.in /etc/nginx/sites-enabled/api.stratexa.in
sudo nginx -t && sudo systemctl reload nginx
curl -fsS http://api.stratexa.in/health

sudo certbot --nginx -d api.stratexa.in --redirect
sudo nginx -t && sudo systemctl reload nginx
curl -fsS https://api.stratexa.in/health
curl -fsS https://api.stratexa.in/health/ready
```

`deploy/nginx-api.stratexa.in.example` is the reference final state
(HTTPS, TLS 1.2/1.3, security headers, `Cache-Control: no-store`, proxy to
8010). After Certbot runs, diff the generated site against it and align
headers/timeouts without changing the default site. Confirm the existing
dashboard still works exactly as before. Only ports 80/443 are public;
8010 stays bound to localhost — verify with `ss` and the host firewall
without altering rules the existing services rely on.

### Cloudflare orange cloud (enabled for staging)

`api` and `app` are Proxied with SSL/TLS mode **Full (Strict)** against the
Let's Encrypt origin certs. Bot Fight Mode must stay **disabled** for this
zone (or otherwise bypassed for the API hostname): when enabled it returned
403 challenges to non-browser API requests, which would break Razorpay
webhooks. API cache bypass/no-store is verified
(`cf-cache-status: DYNAMIC`, `cache-control: no-store`). Razorpay webhooks
and auth must never be cached or challenged; re-test webhook delivery end
to end after the webhook-secret fix. Consider Nginx `real_ip` for
Cloudflare ranges (kept updated) so rate limiting sees client IPs.

## 5. Private report data

Import with `scripts/migrate_private_data.py` from a trusted pre-lockdown
source (see `docs/PRIVATE_DATA_LOCKDOWN.md`), dry-run first, into
`/var/lib/stratexa-api/private/` (0700/0600). Set
`PRIVATE_DATA_DIR=/var/lib/stratexa-api/private` in `/etc/stratexa-api.env`,
restart only `stratexa-api`, and verify `/health/ready` reports
`private_data_available: true` plus entitled/unentitled report behaviour
before merging/deploying the lockdown frontend.

## 6. Integrations

- Google: create Web OAuth client; authorized origins
  `https://stratexa.in`, `https://www.stratexa.in`; set `GOOGLE_CLIENT_ID`
  in server env and the public client ID in frontend `public/config.js`.
- Razorpay: test keys first for staging, live key/secret + webhook secret
  in server env only at launch; webhook URL
  `https://api.stratexa.in/webhooks/razorpay`, event `payment.captured`;
  public key ID in frontend config.
- Email: SMTP provider credentials in server env; verify SPF/DKIM/DMARC and
  test reset + lead notifications before launch.

## 7. Backups, logs, updates, rollback

- Daily local backup timer (02:30 IST, 14-day retention) covering the
  SQLite DB (online backup API), server env and private data, with SHA-256
  checksum; first backup restore-integrity verified 2026-12-28.
  **Still required:** copy backups off-server and test restore quarterly.
  Postgres migration path: move tables 1:1 when write volume outgrows SQLite.
- Logs: `journalctl -u stratexa-api` with journald size/retention limits, or
  logrotate if file logging is added. Audit table records auth/payment/admin
  actions without secrets.
- Update: `git -C /opt/stratexa-api/repo pull` on the approved branch/ref as
  `stratexa-api`, reinstall requirements into its venv, restart only
  `stratexa-api`, check `/health/ready`. Rollback: previous git ref +
  restart; restore DB backup only with a tested plan. Frontend rollback is
  the tagged GitHub Pages commit.

## 8. Duplicate-execution safeguard (critical)

Legacy Anand AWS and OVH must never run live execution simultaneously.
Before enabling OVH live strategies/feed cutover: stop and disable legacy
services/crons, verify no orders can fire from legacy, then enable OVH.
Keep legacy as cold standby only. This staging API deployment does not
change strategy execution: existing `anand_*` services on OVH stay as they
are, and the `anand.stratexa.in` fallback is retired only after OVH feed
cutover is verified in market hours.
