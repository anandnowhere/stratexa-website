import json, os, sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from stratexa_api.config import Settings
from stratexa_api.main import create_app

@pytest.fixture()
def settings(tmp_path):
    summary = tmp_path / "portal_summary.json"
    summary.write_text(json.dumps({"strategies": [{
        "id": "strat_2", "code": "APEX", "name": "Bank Nifty Intraday Scalper",
        "stats": {"sessions": 10},
        "monthly_returns": [{"ym": "2020-01", "pnl": 111}, {"ym": "2999-01", "pnl": 222}],
        "recent_sessions": []}]}))
    hist = tmp_path / "portal_history"; hist.mkdir()
    (hist / "strat_2.json").write_text(json.dumps({"sessions": [{"iso_date": "2020-01-01", "pnl": 111}]}))
    return Settings(app_env="test", database_path=str(tmp_path / "test.db"), cookie_secure=False,
                    admin_api_key="test-admin-key", report_summary_path=str(summary),
                    report_history_dir=str(hist), rate_limit_per_minute=1000, auth_rate_limit_per_minute=1000)

@pytest.fixture()
def client(settings):
    with TestClient(create_app(settings)) as c: yield c

def register(client, email="a@example.com"):
    r = client.post("/auth/register", json={"name": "A", "email": email, "password": "correct horse battery"})
    assert r.status_code == 200, r.text
    return r
