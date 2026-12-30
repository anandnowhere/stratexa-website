# Private-data lockdown — inventory, classification, migration

Goal: locked Monthly Gross P&L history (every month except the current IST
month, plus year totals derived from it) and full backtest/report data must
not be downloadable from the public GitHub Pages frontend. Entitled customers
get them only from the OVH backend API after server-side entitlement checks.

## Classification

**Public (stays):** strategy metadata (code/name/type/capital/license),
marketing aggregates (gross P&L, ROC, win rate, profit factor, max DD,
sessions/legs, date range, exit-reason counts), current IST month gross P&L,
latest-3-session free sample, live ticker/detail feed, dark/light, Strategies
hub, customer login, pricing, legal/SEO pages, GA4.

**Private (OVH only):** all other monthly rows, equity/drawdown series, full
session/trade ledgers, report PDFs, trade CSVs, XLSX backtest models,
cumulative-return chart images, billing quotes/invoices, internal
ops/analytics/admin pages and any seeded client data in them.

## Audit inventory (branch tip before lockdown; counts/sizes only)

| Location | Contents | Classification |
|---|---|---|
| `public/portal_summary.json` | 19 strategies; 14 with 36–37 monthly rows, 120-pt equity/DD curves, recent sessions, masked locked preview | Split: redacted public copy committed; full copy private |
| `public/portal_history/*.json` | 14 files, ~10.8 MB, full sessions + leg positions | Private |
| `public/portal_data.json` | ~1.3 MB legacy daily/trade history for 4 strategies | Private |
| `public/reports/*` | 34 files (32 trade CSVs, 2 report PDFs), ~12.9 MB | Private |
| `public/downloads/*` | 21 private files (7 XLSX, 7 PDF, 7 CSV), ~18.8 MB + public redirect `index.html` | Private except redirect |
| `public/billing/*.pdf` | 8 customer quote/invoice PDFs, ~3.0 MB | Private (customer documents) |
| `public/cumulative_*_5year.png` | 3 cumulative return/P&L chart images | Private |
| `business-ops.html` | Internal ops page in public build, seeded client/billing/lead records + default passcode hash | Internal: seed stripped, excluded from build |
| `analytics-dashboard.html`, `public/rulenix-admin-preview.html` | Internal/admin pages in public build | Internal: excluded/stripped from build |

## What this branch does

- Committed `public/portal_summary.json` is redacted: current IST month only,
  equity/DD curves and locked preview emptied, `locked_months_count` retained,
  no report download URLs.
- Every private payload file above is overwritten at the branch tip with a
  lockdown placeholder (snapshot pushes cannot delete files). CI
  `prepare-public` removes those paths entirely before the Vite build so
  GitHub Pages serves 404 for them, and the strict guard fails the build if
  any gated path/field reaches `dist/`.
- `scripts/private_data_guard.py`: `redact-summary`, `prepare-public`
  (redact + strip in CI checkout), `check [--strict]` (fails on locked-month
  rows, equity/DD series, full session arrays, public report URLs, private
  paths/extensions/PDFs in built assets); unit tests in
  `scripts/test_private_data_guard.py`, npm scripts `prepare:public` /
  `guard:private-data`. **CI guard enabled:** the owner added
  `prepare-public` before build and strict `check` on `dist/` after build
  to `.github/workflows/deploy.yml`, plus a pull-request guard workflow
  (`.github/workflows/private-data-guard.yml`); the owner reported the CI
  guard run passing (Actions run 52154142034).
- Backend reads private data only from `PRIVATE_DATA_DIR`
  (default `/var/lib/stratexa-api/private`; `portal_summary.json`,
  `portal_history/`, `reports/` inside it). Production refuses paths inside a
  public web root. Missing imports return honest
  `503 {"status":"private_data_unavailable"}` — never simulated values.
  `GET /reports/{id}/monthly` (current month public, full entitled),
  `GET /reports/{id}` (entitled; monthly + curves + history, no public URLs),
  `GET /reports/{id}/files/{pdf,csv}` (entitled file download, basename-only
  resolution inside the private dir, audit-logged).
- `scripts/build_portal_data.py` now writes the full summary/history to
  `$STRATEXA_PRIVATE_DATA_DIR` and only the redacted summary to `public/`;
  source report CSVs are read from a private dir, not `public/reports`.
- Portal UI: entitled customers fetch curves/monthly/history from the API;
  everyone else sees current month free, locked cells/year totals, and a
  locked equity/DD message. Download buttons point at the entitled API.

## Migration status (2026-12-28 IST)

Migration completed to the OVH private directory: 79 files copied from a
trusted pre-lockdown source with a SHA-256 manifest, restrictive
permissions, and the temporary source removed afterwards. Verified:
`/health/ready` reports private data available; unentitled monthly view
shows the current IST month only with earlier months locked; an entitled
test customer could access the full report after a captured test payment.
Daily local backups include the private data (checksum + restore-integrity
verified); an off-server backup copy is still required before launch.
After production deploy, verify direct static URLs for
history/reports/downloads/billing return 404 on the public site.

## Migration procedure (for reference / re-runs)

1. From a trusted pre-lockdown source tree (or OVH strategy output), transfer
   payloads to OVH over SSH/rsync. Do not commit new private copies to GitHub.
2. On OVH: `python3 scripts/migrate_private_data.py --source <tree>
   --target /var/lib/stratexa-api/private --include-billing
   --public-summary-out <tree>/public/portal_summary.json`
   (add `--dry-run` first). It refuses public targets, sets 0700/0600,
   writes a SHA-256 manifest (counts/checksums only), and refuses to migrate
   lockdown placeholders. Source files are copied, not deleted.
3. Set `PRIVATE_DATA_DIR=/var/lib/stratexa-api/private` in
   `/etc/stratexa-api.env`, restart `stratexa-api`, check
   `/health/ready` → `private_data_available: true`.
4. Verify: unentitled monthly shows current month only; entitled customer
   sees full monthly/curves/history and can download PDF/CSV; direct static
   URLs for history/reports/downloads/billing return 404 after deploy.
5. Only then merge/deploy the frontend. Keep private backups off-server with
   tested restore, alongside the SQLite backup.

## Exposure that this branch cannot erase

These payloads were previously published on the live site and in this public
repo's git history. Overwriting them at the branch tip and stripping them
from future Pages builds stops future downloads from the site, but does **not**
unpublish copies already fetched, cached, or present in earlier commits.
Erasing them from git history would require a history rewrite + force-push
(and would still not recall external copies) — that is a separate owner
decision and is explicitly **not** done here. Treat previously published
monthly history/report values as already disclosed; the ₹249 lock protects
future/updated data and convenience of access, not secrecy of the old values.
The same applies to the stripped business-ops seed records and billing PDFs:
rotate the old ops passcode and consider customer notification/legal advice
separately if required.
