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
        "category": "core", "monthly_license": 2500, "capital_inr": 500000,
        "base_lots": 1, "max_lots": 1,
        "stats": {"sessions": 10},
        "monthly_returns": [{"ym": "2020-01", "pnl": 111}, {"ym": "2999-01", "pnl": 222}],
        "recent_sessions": [], "equity_curve": [["2020-01-01", 111]], "drawdown_curve": [["2020-01-01", -1]]}]}))
    hist = tmp_path / "portal_history"; hist.mkdir()
    (hist / "strat_2.json").write_text(json.dumps({"sessions": [{"iso_date": "2020-01-01", "pnl": 111,
        "spot_in": 24900, "positions": [{"instrument": "NIFTY 25000 CE", "strike": 25000,
        "entry_price": 100, "exit_price": 90, "spot_entry": 24900, "spot_exit": 25100,
        "qty": -50, "pnl": 111}]}],
        "pdf_file": "APEX_Report.pdf", "csv_file": "APEX_Trades.csv"}))
    files = tmp_path / "reports"; files.mkdir()
    (files / "APEX_Report.pdf").write_bytes(b"%PDF-test")
    (files / "APEX_Trades.csv").write_text("date,Spot at Entry,Spot at Exit,pnl\n2020-01-01,24900,25100,111\n")
    return Settings(app_env="test", database_path=str(tmp_path / "test.db"), cookie_secure=False,
                    admin_api_key="test-admin-key", report_summary_path=str(summary),
                    report_history_dir=str(hist), report_files_dir=str(files), private_data_dir=str(tmp_path), rate_limit_per_minute=1000, auth_rate_limit_per_minute=1000)

@pytest.fixture()
def client(settings):
    with TestClient(create_app(settings)) as c: yield c

def register(client, email="a@example.com"):
    r = client.post("/auth/register", json={"name": "A", "email": email, "password": "correct horse battery", "phone": "+919999999999"})
    assert r.status_code == 200, r.text
    return r
