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

## Unified view (Tradetron reference, Stratexa-branded)
Today/Last-session aggregate header (open count, P&L, %, as-of, execution
mode), Summary card (capital, position value, open positions, explanation),
strategy-wise P&L bars, Greeks aggregate only when snapshot data provides
them (otherwise honest unavailable/no-open-positions), Deployed | My
strategies | Backtests views above Subscribed | Pre-Built | My Own Strategy
sections, search/filter, expandable positions on cards. Detail tabs:
Overview | Positions | Orders | Alerts | Notes + Settings where editable.
Orders/alerts/notes/Greeks come only from snapshot data; empty states are
honest, never fabricated. Clean desktop/web dashboard: slim top navigation, KPI row, uniform
deployed-strategy table, right Summary/Greeks/strategy P&L/Alerts rail,
detail tabs, responsive stacking (no mobile-app/bottom-nav shell).

## Adapted dashboard API contract (backend)
- Sanitization: customer dashboard/detail payloads never name Stratexa's
  internal data broker. An exact broker value becomes `Linked broker`;
  phrases like "from Fyers historical prices" become "from historical
  market prices", recursively through snapshot strings. `spot_in`/`spot_out`
  keys are dropped (they would reveal strategy logic). Generic
  supported-broker lists elsewhere are unaffected.
- Aggregate adds `archived_count` (status archived/inactive/closed/expired
  or `snapshot.archived`) and `shared_count` (status/visibility shared,
  `snapshot.shared`/`is_shared`, or `shared_with_count > 0`).
- User Notes: `customer_strategy_notes(id, customer_id, strategy_key,
  title, body, created_at, updated_at)`. `POST
  /customer/strategies/{key}/notes {title, body}` (201) and `DELETE
  /customer/strategies/{key}/notes/{id}`; assigned-only (another
  customer's strategy or note is 404). Detail `notes` = persisted notes
  (`source: "user"`, newest first) followed by snapshot notes
  (`source: "snapshot"`). Client: `StratexaCustomer.addStrategyNote(key,
  title, body)` / `deleteStrategyNote(key, id)`.
- Detail (`GET /customer/strategies/{key}`) adds `description`,
  `notifications` (= `alerts`), `backtests`/`reports` (snapshot reports
  plus a report-store descriptor with entitled/locked state), `intraday`,
  `payoff`, `statistics`, `candles`/`position_drawers` (snapshot candles
  passthrough only), alongside existing positions/closed/orders/history/
  trades/greeks.
- Statistics are computed only from real daily series: snapshot
  `daily_pnl`/`daily_history`/`history` (de-duped by date) or `trades`
  (summed per day), in that priority so sources never double-count; or,
  when the strategy maps to a private report (`strategy_key` or snapshot
  `report_strategy_id`/`code`) and the customer holds the ₹249 entitlement,
  from entitled report history/equity/monthly/stats. Shape:
  `{available, locked, unlock_price_inr, basis ("Gross, before charges"
  unless the snapshot states one), period, sessions, runs, grade,
  grade_score, grade_formula, metrics{total_pnl, avg_day, win_rate_pct,
  profit_factor, sharpe, sortino, max_drawdown_inr (<=0),
  max_drawdown_pct (of capital, else null), best/worst day/month,
  max_consec_wins/losses, roc_pct}, daily[{date,pnl,cumulative,drawdown}],
  monthly[{ym,pnl,days,wins}], current_month, calendar, distribution,
  rolling_sharpe (20-session), weekday, risk_flags, cost_lab}`.
  Grade needs >=20 sessions (else `—`): score 0-100 = Sharpe 35pts (full
  at 2.0) + profit factor 25pts (0 at 0.8, full at 2.0) + win rate 20pts
  (0 at 35%, full at 65%) + drawdown 20pts (full at 0% of capital, 0 at
  >=25%, neutral 10 when capital unknown); A>=80, B>=65, C>=50, D>=35,
  else E. `cost_lab` is available only when the snapshot carries
  fills/costs/charges fields — never estimated.
- Locked statistics: report exists, no ₹249 entitlement, and no own daily
  series → `{available: false, locked: true, unlock_price_inr: 99}` with
  only public-safe basics (sessions, period, current-month P&L); detailed
  risk (worst day/month, drawdown, streaks, curves) is null/empty. Own
  daily data is always shown to its owner, with `report_locked: true`
  flagging the still-locked report.
- Payoff: expiry payoff computed only when every open leg has strike,
  CE/PE, signed qty (or side; lots need lot size) and entry price; spot
  from snapshot `spot`/`underlying_spot`. Otherwise
  `{available: false, reason, spot, points: [], legs}` — never fabricated.
  Leg summaries exclude Spot In/Out.
- Intraday: snapshot `mtm_series`/`intraday_series`/`recent_sessions`, or
  entitled report `recent_sessions`, under a neutral `source_label`;
  honest unavailable state otherwise.

## Marketplace + Create/Custom (2026-12-29)

- Marketplace tab is a full-width focus view (no KPI row / Summary rail):
  all 19 subscribed strategies from `portal_summary.json` with live/last
  P&L from the `sx:live-data` feed, real sparklines (recorded intraday for
  visible top cards, else labelled last-session MTM), grid/table toggle,
  search + underlying/style/risk/live-paper filters, sorting, Compare up
  to 4 (shared `sx-compare-v1` selection with portal/strategies), ₹249
  detailed-risk lock preserved, deployed/provisioning badges, Subscribe
  modal with server-side quote + Razorpay checkout. Live refresh updates
  PnL strips in place, preserving filters/compare/scroll.
- Create / Custom tab: own-strategy consultation form (backend
  `strategy_requests`, WhatsApp continue with request id only, status
  tracking) plus the 7 pre-built templates from the shared backend
  catalog (`GET /public/prebuilt-catalog`) with Deploy order modal
  (₹7,498 first month for new customers, ₹1,499/month recurring).
- Reports shows orders/provisioning, custom requests and payments with
  purpose labels. Backtests is also a full-width focus view.

## Phone verification (purchase-only) + Stratexa Desk confirmation

- Browsing public pages and viewing the dashboard are never blocked by phone
  verification. The gate applies only to purchase actions: ₹249 history unlock,
  marketplace subscribe and pre-built deploy checkout.
- Customer flow: at checkout, enter WhatsApp number → website shows a 6-digit
  code → customer sends that code from their own WhatsApp number to Stratexa
  (+91 91500 87233). No OTP is sent by Stratexa. The customer page polls status
  every few seconds and resumes checkout automatically after confirmation.
  "Continue browsing — verify later" always returns to the dashboard.
- Desk flow (owner only): sign in at www.stratexa.in/login.html with the owner
  account (ADMIN_EMAILS / is_admin) → account menu (name, top right) →
  "Desk verifications" → match the WhatsApp sender number and 6-digit code to
  the pending row → enter code → Confirm (or Reject if number/code mismatch).
  Every confirm/reject is audit-logged. API equivalents:
  `GET /admin/phone-verifications`,
  `POST /admin/phone-verifications/confirm {customer_id, code}`,
  `POST /admin/phone-verifications/reject {customer_id, reason}`.
- A verified account is never downgraded by re-submitting the form; changing
  number requires an explicit change request.
