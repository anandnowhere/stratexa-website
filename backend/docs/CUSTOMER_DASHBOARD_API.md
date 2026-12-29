# Customer dashboard API contract (central portal sync)

The central dashboard is fed by a read-only sync from each customer's own
strategy server. OVH polls `GET /api/central-sync` on the customer portal
(token header, server-to-server only) every 20s in market hours and 5min
outside, and persists snapshots, minute intraday P&L and notifications.
Customers never see portal links; no `portal_url` is returned by any
customer endpoint. Internal broker names and client ids are stripped from
every customer-facing string, and Spot In/Out fields are dropped.

All money fields are INR, gross before charges unless labelled otherwise.
`null` means "not available from the source" — the frontend should show a
dash plus the accompanying `*_reason`/`error` text, never a fabricated 0.
Timestamps ending `_ist` / `as_of` are ISO-8601 with `+05:30`.

## GET /customer/dashboard (session cookie or Bearer)

- `customer`, `profile` — see profile below.
- `sections: {subscribed[], prebuilt[], own[]}` and flat `strategies[]`.
  Each strategy: `strategy_key, name, mode (LIVE|PAPER), section, status,
  status_label, session_date, is_today, as_of_ist, pnl_inr, pnl_label,
  today{date,pnl_inr,realised_inr,unrealised_inr,wins,losses,closed_count,
  open_count}, realised_inr, unrealised_inr, open_positions,
  closed_positions_count, position_value_inr, capital{capital_inr,
  capital_source, margin_available_inr, margin_used_inr, peak_margin_inr,
  scope:"account_shared", as_of, available, error}, capital_inr,
  margin_available_inr, margin_used_inr, spot, lots, deploy_date,
  settings, settings_schema, settings_enabled, data_status
  (synced|snapshot|sync_pending), snapshot{...full synced snapshot...}`.
  Capital is account-level and shared by the customer's live strategies —
  do not sum it per strategy.
- `summary` (also mirrored as legacy `aggregate`): `strategy_count,
  live_count, paper_count, archived_count, shared_count,
  sections{subscribed|prebuilt|own:{count,live_count,paper_count,pnl_inr,
  open_positions,position_value_inr}}, today_pnl_inr, live_pnl_inr,
  paper_pnl_inr, realised_inr, unrealised_inr, wins_today, losses_today,
  capital_inr, capital_source (broker_cash_balance|configured|null),
  capital_as_of, margin_available_inr, margin_used_inr (null — the broker
  limits API does not return it), peak_margin_inr, account_available,
  account_error, broker_realised_today_inr, broker_unrealised_inr,
  brokerage_today_inr, pnl_pct, open_positions, closed_positions,
  position_value_inr, broker_open_positions, broker_position_value_inr,
  greeks (null), greeks_reason, as_of_ist, session_date, is_today,
  execution_mode, sync{status,last_success_at,last_attempt_at,last_error},
  pnl_note`.
- `account` — raw synced account block (capital/margin/broker positions and
  today's broker orders, sanitized).
- `notifications[]` / `alerts[]` — latest 20:
  `{strategy_key,event_id,time_ist,level,title,message}`.
- `payments[]`, `unlocks[]`, `reports[]` (entitlements), `live{...}`.

## GET /customer/strategies/{strategy_key}

404 when not assigned to the signed-in customer (isolation).
`strategy` (as above), `summary{pnl_inr,realised_inr,unrealised_inr,
wins_today,losses_today,open_positions,closed_positions,position_value_inr,
capital,capital_inr,margin_available_inr,margin_used_inr,spot,status,
session_date,is_today,as_of_ist,greeks,greeks_reason,sync}`,
`positions[]` open legs and `closed_positions[]` closed/rejected legs:
`{instrument,option_type,strike,side,qty (signed),lots,entry_price,ltp,
exit_price,entry_time,exit_time,exit_reason,pnl_inr,pnl_points,status
(open|closed|rejected),order_id,sl_price,expiry,position_value_inr}`,
`orders[]`, `alerts[]`/`notifications[]`, `notes[]`, `history[]`/`trades[]`
(normalized ledger rows), `daily_pnl[{date,pnl}]`, `statistics{...}` (real
daily series; grade/metrics/monthly/calendar/distribution/rolling_sharpe/
weekday/risk_flags/cost_lab as before), `intraday{available,date,is_today,
source_label,series[{minute,time,mtm,realised,unrealised}],reason}`,
`payoff{available,spot,points,legs,breakevens,reason}`,
`backtests[]`/`reports[]` entries `{id,strategy_key,title,kind,
generated_at,summary{...},files[{file_id,name,kind,size_bytes,
generated_at}]}`, `backtest_quota`, `settings{current,editable,schema,
status,write_back,reason}`, `config_public`, `square_off{available,
per_strategy,requires_confirmation}`, `data_status`, `sync`, `message`.

## GET /customer/profile

`profile{name,username,email,email_is_placeholder,email_status,phone,
phone_verification_status,phone_verified,phone_verification_required,
member_since (earliest strategy deploy date),account_created_at,plan
(null),plan_note,services[{strategy_key,name,mode,section,status,
deploy_date}]}`, plus `customer`, `sync`, `account`.

## GET /customer/notifications?limit=50

`{notifications[],count,sync}` — newest first, this customer only.

## GET /customer/reports

`{backtests[],reports[],unlocks[],payments[],sync}` across the customer's
strategies. Download a file with
`GET /customer/reports/download?strategy_key=...&file_id=...`
(session required; file must belong to that customer's strategy; proxied
from the strategy server, 25MB cap). 404 unknown file/strategy, 503 when
sync is not configured, 502 when the strategy server cannot serve it.

## Settings

`GET /customer/strategies/{key}/settings` always returns current settings:
`{strategy_key,schema,settings,current,editable,settings_status,
write_back (central_sync|unavailable),message}`.
`POST` with `{settings,confirm:true}`: validated against the schema and
audited, then written to the strategy config on the customer's server.
Responses: `200 {status:"synced",settings,message}` (Krishna),
`200 {status:"pending_portal_sync",...}` when the portal is unreachable,
`409 {status:"unavailable",message}` when write-back is not offered for
that strategy (Sandip — settings are server-managed), `400` without
confirmation, `422` unknown/out-of-range values.

## Square-off

`POST /customer/square-off {strategy_key?,confirm:true}` — per strategy or
all. Sets the existing emergency-exit flag on the customer's server via
the sync channel; the bot closes open positions and halts re-entry.
`200 {status:"submitted"|"no_open_position",requested[],
skipped_no_position[],message,strategies[]}`, `409` when sync is not
configured for the account, `502` when the strategy server cannot confirm,
`400` without confirmation, `404` unknown strategy. No portal links are
ever returned.

## Admin

`GET /admin/portal-sync` — target/sync status per customer (no tokens).
`POST /admin/portal-sync/run` — sync all targets now, returns per-customer
results. Both require the admin key/session as other `/admin/*` routes.

## Known gaps (honest nulls, not zeros)

- Greeks: no strategy feed provides them yet (`greeks:null` + reason).
- Margin used: broker limits API does not return it; peak margin is real.
- Sandip live margin: the broker session is not shared with his dashboard,
  so capital shows the server-configured amount (`capital_source:"configured"`)
  and margin available only when an entry rejection reports it. A fresh
  broker login from the dashboard is deliberately not attempted because it
  could disturb the running bots.
- Intraday minute MTM is recorded from sync start; earlier sessions have no
  recorded series (`intraday.available:false` + reason).

## Account endpoints

- `POST /customer/profile/email {email}` — update the signed-in customer's
  email (422 for a `@customers.stratexa.in` placeholder, 409 if another
  account uses it). Returns `{status, message, profile, customer}`.
- `POST /auth/password/change {current_password, new_password}` — verifies
  the current password, keeps the current session, revokes all others.
- `GET /auth/sessions` — `{sessions[{id, device, created_at, expires_at,
  current}]}`; token hashes are never returned.
- `POST /auth/logout-all` — revokes every session and clears the cookie.

No customer endpoint returns `portal_url` or a `broker` field; internal
broker names/client ids are stripped from all customer-facing strings.
