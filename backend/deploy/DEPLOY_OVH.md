# Deploying the Stratexa API on OVHcloud

This is a runbook, not a deployment record. Nothing here is live until the
owner provides OVH access and the DNS/secrets below are configured.

## 1. DNS (Hostinger, once exact scope is confirmed)
- `api.stratexa.in` A/AAAA → OVH server; `dashboard.stratexa.in` → OVH live feed.
- Apex + `www` stay on GitHub Pages.
- Email: SPF/DKIM/DMARC for the chosen provider/from-address.

## 2. Server setup
```bash
sudo useradd --system --home /opt/stratexa-api --shell /usr/sbin/nologin stratexa-api
sudo mkdir -p /opt/stratexa-api /var/lib/stratexa-api/private/portal_history /var/lib/stratexa-api/private/reports
sudo chmod 700 /var/lib/stratexa-api/private
sudo chown -R stratexa-api:stratexa-api /opt/stratexa-api /var/lib/stratexa-api
# Copy this repo's backend/ to /opt/stratexa-api/backend (git checkout of the
# approved branch or release tarball), then:
cd /opt/stratexa-api/backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
sudo install -m 600 -o root -g stratexa-api /dev/null /etc/stratexa-api.env
# Fill /etc/stratexa-api.env from backend/.env.example. Secrets only there.
sudo cp deploy/stratexa-api.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now stratexa-api
curl -fsS http://127.0.0.1:8000/health
```
Put Caddy (`deploy/Caddyfile.example`, automatic HTTPS) or Nginx+Certbot
(`deploy/nginx-api.stratexa.in.example`) in front; only 80/443 public, API
bound to localhost. Import private report data with `scripts/migrate_private_data.py` from a
trusted pre-lockdown source (see `docs/PRIVATE_DATA_LOCKDOWN.md`) into
`/var/lib/stratexa-api/private/` (0700/0600), set `PRIVATE_DATA_DIR` in the
env file, restart, and verify `/health/ready` reports
`private_data_available: true` plus entitled/unentitled report behaviour
before deploying the lockdown frontend.

## 3. Integrations
- Google: create Web OAuth client; authorized origins
  `https://stratexa.in`, `https://www.stratexa.in`; set `GOOGLE_CLIENT_ID`
  in server env and the public client ID in frontend `public/config.js`.
- Razorpay: live key/secret + webhook secret in server env only; webhook URL
  `https://api.stratexa.in/webhooks/razorpay`, event `payment.captured`;
  public key ID in frontend config.
- Email: SMTP provider credentials in server env; verify SPF/DKIM/DMARC and
  test reset + lead notifications before launch.

## 4. Backups, logs, updates, rollback
- Nightly SQLite backup with the online backup API, copied off-server:
  `sqlite3 /var/lib/stratexa-api/stratexa.db ".backup /var/backups/stratexa-$(date +%F).db"`
  plus private report data; test a restore on a staging path quarterly.
  Postgres migration path: move tables 1:1 when write volume outgrows SQLite.
- Logs: `journalctl -u stratexa-api` with journald size/retention limits, or
  logrotate if file logging is added. Audit table records auth/payment/admin
  actions without secrets.
- Update: deploy approved git ref, reinstall requirements, restart service,
  check `/health/ready`. Rollback: previous git ref + restart; restore DB
  backup only with a tested plan. Frontend rollback is the tagged GitHub
  Pages commit.

## 5. Duplicate-execution safeguard (critical)
Legacy Anand AWS and OVH must never run live execution simultaneously.
Before enabling OVH live strategies/feed cutover: stop and disable legacy
services/crons, verify no orders can fire from legacy, then enable OVH.
Keep legacy as cold standby only. Retire the `anand.stratexa.in` fallback in
frontend config only after OVH feed cutover is verified in market hours.
