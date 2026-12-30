#!/usr/bin/env python3
"""Unit tests for the private-data guard. Run: python3 -m unittest discover -s scripts -p 'test_*.py'"""
import json
import tempfile
import unittest
from pathlib import Path

from private_data_guard import PLACEHOLDER, check_tree, prepare_public, redact_summary

SUMMARY = {"strategies": [{
    "id": "strat_2", "code": "APEX",
    "monthly_returns": [{"ym": "2026-11", "pnl": 1}, {"ym": "2026-12", "pnl": 2}],
    "equity_curve": [["2026-01-01", 1]], "drawdown_curve": [["2026-01-01", -1]],
    "locked_preview": [{"month": "2026-11"}],
    "stats": {"gross_pnl": 1237669.5, "roc_pct": 247.53},
    "recent_sessions": [{"iso_date": "2026-12-24", "pnl": 2055.0, "leg_count": 8,
                         "mtm_series": [[555, 0], [570, 100.0], [910, 2055.0]],
                         "positions": [{"instrument": "X", "expiry": "2026-12-29", "entry_price": 1, "exit_price": 2, "spot_at_entry": 1, "spot_at_exit": 2, "pnl": 5}]},
                        {}, {}, {}],
    "pdf_url": "/reports/x.pdf",
}]}


class RedactTest(unittest.TestCase):
    def test_current_month_only(self):
        out = redact_summary(SUMMARY, "2026-12")
        strat = out["strategies"][0]
        self.assertEqual([r["ym"] for r in strat["monthly_returns"]], ["2026-12"])
        self.assertEqual(strat["locked_months_count"], 1)
        self.assertEqual(strat["equity_curve"], [])
        self.assertEqual(strat["drawdown_curve"], [])
        self.assertEqual(len(strat["recent_sessions"]), 3)
        self.assertNotIn("pdf_url", strat)
        # Exact full-period gross PnL is an approved public aggregate.
        self.assertEqual(strat["stats"]["gross_pnl"], 1237669.5)
        sess = strat["recent_sessions"][0]
        self.assertEqual(sess["mtm_series"][-1], [910, 2055.0])
        self.assertEqual(sess["mtm_source"], "Reconstructed from historical market prices")
        self.assertEqual(sess["positions"], [])
        self.assertEqual(sess["positions_count"], 1)
        self.assertEqual(sess["winning_legs"], 1)
        self.assertEqual(sess["losing_legs"], 0)

    def test_reredact_retains_locked_count_and_excludes_paper_last_session(self):
        once = redact_summary(SUMMARY, "2026-12")
        twice = redact_summary(once, "2026-12")
        strat = twice["strategies"][0]
        self.assertEqual(strat["locked_months"], ["2026-11"])
        self.assertEqual(strat["locked_months_count"], 1)
        self.assertTrue(strat["monthly_history_locked"])
        paper = {"strategies": [
            {"id": "strat_2", "category": "core", "has_csv": True, "currency": "INR",
             "monthly_returns": [{"ym": "2026-12", "pnl": 2}],
             "recent_sessions": [{"iso_date": "2026-12-24", "pnl": 2055.0, "positions": []}]},
            {"id": "strat_4l", "category": "paper", "has_csv": True, "currency": "INR",
             "monthly_returns": [{"ym": "2026-12", "pnl": 3}],
             "recent_sessions": [{"iso_date": "2026-12-29", "pnl": -3203.2, "positions": []}]},
        ]}
        out = redact_summary(paper, "2026-12")
        self.assertEqual(out["last_session"]["date"], "2026-12-24")
        self.assertEqual(out["last_session"]["values"], {"strat_2": 2055.0})


class CheckTest(unittest.TestCase):
    def _tree(self, files):
        tmp = tempfile.TemporaryDirectory()
        root = Path(tmp.name)
        for rel, content in files.items():
            path = root / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
        self.addCleanup(tmp.cleanup)
        return root

    def test_locked_month_fails(self):
        root = self._tree({"portal_summary.json": json.dumps(SUMMARY)})
        problems = check_tree(root, "2026-12")
        self.assertTrue(any("locked months" in p for p in problems), problems)
        self.assertTrue(any("equity_curve" in p for p in problems), problems)

    def test_spot_and_bad_mtm_series_fail(self):
        bad = {"strategies": [{"recent_sessions": [{"pnl": 1, "leg_count": 1,
                "mtm_series": [[999, 1]],
                "positions": [{"instrument": "X", "expiry": "2026-12-29",
                               "entry_price": 1, "exit_price": 2,
                               "spot_at_entry": 1}]}]}]}
        root = self._tree({"portal_summary.json": json.dumps(bad)})
        problems = check_tree(root, "2026-12")
        self.assertTrue(any("leg detail" in p for p in problems), problems)
        self.assertTrue(any("mtm_series" in p for p in problems), problems)

    def test_redacted_passes(self):
        root = self._tree({"portal_summary.json": json.dumps(redact_summary(SUMMARY, "2026-12"))})
        self.assertEqual(check_tree(root, "2026-12"), [])

    def test_private_paths_and_placeholder(self):
        root = self._tree({"reports/x.csv": "date,pnl\n2026-01-01,1\n",
                           "portal_history/strat_2.json": PLACEHOLDER})
        problems = check_tree(root, "2026-12")
        self.assertEqual(len(problems), 1, problems)  # placeholder allowed
        strict = check_tree(root, "2026-12", strict=True)
        self.assertEqual(len(strict), 2, strict)

    def test_prepare_public(self):
        root = self._tree({
            "public/portal_summary.json": json.dumps(SUMMARY),
            "public/portal_history/strat_2.json": "{}",
            "public/reports/x.csv": "a,b",
            "public/downloads/model.xlsx": "x",
            "public/downloads/index.html": "redirect",
            "public/billing/invoice.pdf": "x",
            "business-ops.html": "ops",
        })
        prepare_public(root, "2026-12")
        self.assertFalse((root / "public/portal_history").exists())
        self.assertFalse((root / "public/reports").exists())
        self.assertFalse((root / "public/billing").exists())
        self.assertFalse((root / "business-ops.html").exists())
        self.assertTrue((root / "public/downloads/index.html").exists())
        data = json.loads((root / "public/portal_summary.json").read_text())
        self.assertEqual([r["ym"] for r in data["strategies"][0]["monthly_returns"]], ["2026-12"])


if __name__ == "__main__":
    unittest.main()
