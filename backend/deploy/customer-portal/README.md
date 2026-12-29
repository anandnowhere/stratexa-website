# Customer portal central-sync endpoint

`central_sync.py` is installed beside `dashboard_server.py` on each
customer's own server (Krishna: `/root/krishna_shoonya_bot/`, Sandip:
`/root/nifty_shoonya_bot/`) and registered with:

```python
from central_sync import register_central_sync
register_central_sync(app)
```

It exposes, all requiring header `X-Stratexa-Sync-Token`:

- `GET /api/central-sync` — read-only account/strategy snapshot (state
  files, trade ledgers, configs, backtest metadata, and broker
  limits/positions/order book via the existing shared session only — never
  a fresh broker login, never orders).
- `GET /api/central-sync/file?file_id=...` — allow-listed report/backtest
  file download for the central authenticated proxy.
- `POST /api/central-sync/settings` — allow-listed settings write to the
  strategy config (Krishna; 409 on Sandip where settings are env-managed).
- `POST /api/central-sync/square-off` — existing emergency-exit flag,
  per strategy or all.

Token: generate on the customer server into
`/root/.stratexa-central-sync-token` (chmod 600) and mirror the same value
only into the OVH API env file as `PORTAL_SYNC_TOKEN_<USERNAME>`. Never
commit or paste token values.

Deploy: back up `dashboard_server.py`, copy `central_sync.py`, add the two
registration lines, restart only the dashboard service, verify
unauthenticated requests return 401 and the bot services are untouched.
