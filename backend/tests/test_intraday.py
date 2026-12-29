import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from stratexa_api import intraday
from stratexa_api.db import Database

FEED = {
    "last_update": "2026-12-29 10:34:39", "dry_run": True,
    "strategy_2": {"status": "ACTIVE", "pnl": 1195.5, "realized_pnl": -3054.0,
                   "positions": [], "closed_positions": []},
    "strategy_4b": {"status": "COMPLETED", "pnl": 0.0, "realized_pnl": -1322.75,
                    "positions": [], "closed_positions": []},
    "standalone_bots": [{"id": "opt_orb30_step2010", "status": "SCANNING",
                         "realized_today": -1536.75, "unrealized": 0.0}],
}


def test_parse_feed_points():
    pts = {p["strategy_id"]: p for p in intraday.parse_feed_points(FEED)}
    assert pts["strat_2"]["mtm"] == -1858.5
    assert pts["strat_2"]["minute"] == 634 and pts["strat_2"]["date"] == "2026-12-29"
    assert pts["strat_4b"]["mtm"] == -1322.75
    assert pts["strat_orb"]["mtm"] == -1536.75


def test_parse_outside_session_empty():
    assert intraday.parse_feed_points({**FEED, "last_update": "2026-12-29 08:00:00"}) == []
    assert intraday.parse_feed_points({}) == []


def test_store_recorded_wins_over_reconstructed(tmp_path):
    db = Database(str(tmp_path / "t.db"))
    base = {"strategy_id": "strat_2", "date": "2026-12-29", "minute": 600,
            "mtm": -100.0, "realized": -100.0, "unrealized": 0.0, "status": "ACTIVE"}
    intraday.store_points(db, [base], source="reconstructed")
    intraday.store_points(db, [{**base, "mtm": -90.0}], source="recorded")
    intraday.store_points(db, [{**base, "mtm": -999.0}], source="reconstructed")
    series = intraday.get_series(db, "strat_2", "2026-12-29")
    assert len(series) == 1 and series[0]["mtm"] == -90.0 and series[0]["source"] == "recorded"
    assert series[0]["time"] == "10:00"
    assert intraday.latest_series_date(db, "strat_2", "2026-12-30") == "2026-12-29"


def test_public_intraday_endpoint(client, settings):
    db = Database(settings.database_path)
    intraday.store_points(db, [
        {"strategy_id": "strat_2", "date": "2020-01-01", "minute": 555, "mtm": 0.0,
         "realized": 0.0, "unrealized": 0.0, "status": "ACTIVE"},
        {"strategy_id": "strat_2", "date": "2020-01-01", "minute": 600, "mtm": 250.5,
         "realized": 0.0, "unrealized": 250.5, "status": "ACTIVE"},
    ], source="reconstructed")
    r = client.get("/public/intraday/strat_2", params={"date": "2020-01-01"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["point_count"] == 2 and body["sources"] == ["reconstructed"]
    assert "historical market prices" in body["source_label"]
    assert client.get("/public/intraday/nope").status_code == 404
    assert client.get("/public/intraday/strat_2", params={"date": "x"}).status_code == 422
