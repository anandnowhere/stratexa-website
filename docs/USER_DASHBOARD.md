# User Deployed Dashboard (staging design)

Common dashboard for every customer after login (`login.html`), Tradetron-style:
Deployed (Subscribed | Pre-Built | My Own Strategy) · Buy/Deploy ·
Reports & Payments · Profile & Security. Aggregate P&L/status band, strategy
cards (P&L, live/paper, broker, capital), click-through detail (metrics,
positions/LTPs, historical trades, reports), Settings only where
`settings_enabled`, Square Off per strategy / all with double confirmation.

## Data model
`customer_strategies` assignments carry section, broker, capital, status,
settings schema/values/status and a last-known `snapshot_json`
(pnl/metrics/positions/history/trades) supplied by admin provisioning or a
future portal feed sync. Server-side isolation: every endpoint resolves the
strategy under the signed-in customer; another customer's key returns 404.

## Settings (Krishna model)
Krishna portal exposes `/api/config`, `/api/strategy2/config`,
`/api/strategy3/config` (GET/POST); Sandip portal has no config endpoint.
Central settings are schema-validated (number range / boolean / select /
HH:MM), confirmation-gated and audited, then stored as
`pending_portal_sync`. They deliberately do **not** write to a live bot
instantly — write-back per bot (portal token + config endpoint mapping +
apply timing, e.g. next session) is a follow-up.

## Square-off
Existing Krishna/Sandip `POST /api/emergency_exit` is account-wide.
Central Square Off All proxies it when `CUSTOMER_PORTAL_TOKENS` is linked;
otherwise (and for per-strategy requests) it audits the request and returns
`portal_confirmation_required` with the customer's own portal URL. It never
pretends execution.

## Gaps before customer rollout
1. Portal token linking (`CUSTOMER_PORTAL_TOKENS`) + per-portal status sync
   so aggregate/cards/detail stream live MTM/positions/LTPs centrally
   instead of last-known snapshots + portal links.
2. Provisioning automation: purchase → VPS/static IP → assignment row with
   section/broker/capital → dashboard appears (desk-assisted today).
3. Settings write-back per bot with safe apply timing and rollback.
4. Per-strategy square-off endpoint on customer portals.
5. Fresh Krishna/Sandip central passwords via secure provisioning script;
   never reuse passwords shared in chat.
