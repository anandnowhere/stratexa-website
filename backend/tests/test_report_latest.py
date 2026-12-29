"""Latest daily PDF/CSV resolution, validation fallback, updated_at, sync."""
import importlib.util
import os
import pathlib
import sys
import zlib
from datetime import datetime
from zoneinfo import ZoneInfo

from conftest import register
from fastapi.testclient import TestClient
from stratexa_api import main as main_mod
from stratexa_api.services import ReportStore, validate_csv_bytes, validate_pdf_bytes

IST = ZoneInfo("Asia/Kolkata")


def make_pdf(text="APEX report"):
    stream = zlib.compress(f"BT ({text}) Tj ET".encode())
    return (b"%PDF-1.4\n1 0 obj\n<< /Length " + str(len(stream)).encode()
            + b" /Filter /FlateDecode >>\nstream\n" + stream
            + b"\nendstream\nendobj\n%%EOF\n")


def set_mtime(path, iso_ist):
    ts = datetime.fromisoformat(iso_ist).replace(tzinfo=IST).timestamp()
    os.utime(path, (ts, ts))


def entitled_client(settings):
    c = TestClient(main_mod.create_app(settings))
    register(c)
    c.post("/admin/entitlements", headers={"X-Admin-Key": "test-admin-key"},
           json={"customer_email": "a@example.com", "strategy_id": "strat_2"})
    return c


def test_latest_by_mtime_beats_filename_date(settings):
    files = pathlib.Path(settings.report_files_dir)
    older_name_newer_mtime = files / "APEX_Report_2026-12-28.pdf"
    older_name_newer_mtime.write_bytes(make_pdf("newest by mtime"))
    set_mtime(older_name_newer_mtime, "2026-12-29T16:30:00")
    newer_name_older_mtime = files / "APEX_strat_2_2026-12-29.pdf"
    newer_name_older_mtime.write_bytes(make_pdf("older by mtime"))
    set_mtime(newer_name_older_mtime, "2026-12-28T16:30:00")
    set_mtime(files / "APEX_Report.pdf", "2026-12-20T16:30:00")

    store = ReportStore(settings)
    latest = store.latest_report("APEX", "pdf")
    assert latest.filename == "APEX_Report_2026-12-28.pdf"
    assert latest.updated_at_iso == "2026-12-29T16:30:00+05:30"
    assert "29 Dec 2026" in latest.updated_at_human

    with entitled_client(settings) as c:
        r = c.get("/reports/APEX/files/pdf")
        assert r.status_code == 200
        assert r.headers["x-stratexa-report-source"] == "latest"
        assert 'filename="APEX_Report_2026-12-28.pdf"' in \
            r.headers["content-disposition"]
        assert r.content == older_name_newer_mtime.read_bytes()
    import sqlite3
    rows = sqlite3.connect(settings.database_path).execute(
        "SELECT action, detail FROM audit_log "
        "WHERE action LIKE 'report.download.%'").fetchall()
    assert ("report.download.latest",
            "pdf:APEX_Report_2026-12-28.pdf") in rows


def test_code_id_dated_variant_and_updated_at_exposed(settings):
    files = pathlib.Path(settings.report_files_dir)
    (files / "APEX_Report.pdf").unlink()
    pdf = files / "APEX_strat_2_2026-12-29.pdf"
    pdf.write_bytes(make_pdf())
    set_mtime(pdf, "2026-12-29T17:05:00")
    csv_f = files / "APEX_Trades_2026-12-29.csv"
    csv_f.write_text("date,pnl\n2026-12-29,222\n")
    set_mtime(csv_f, "2026-12-29T17:06:00")

    history = ReportStore(settings).history("strat_2")
    assert history["has_pdf"] and history["has_csv"]
    assert history["has_pdf_file"] and history["has_csv_file"]
    assert history["pdf_updated_at"] == "2026-12-29T17:05:00+05:30"
    assert history["csv_updated_at"] == "2026-12-29T17:06:00+05:30"
    assert history["report_updated_at"] == "2026-12-29T17:06:00+05:30"
    assert history["report_updated_at_human"].startswith("29 Dec 2026")
    assert "pdf_file" not in history and "csv_file" not in history

    with entitled_client(settings) as c:
        full = c.get("/reports/APEX").json()
        assert full["history"]["report_updated_at"] == \
            "2026-12-29T17:06:00+05:30"
        r = c.get("/reports/APEX/files/csv")
        assert r.headers["x-stratexa-report-source"] == "latest"
        assert "222" in r.text


def test_spot_csv_rejected_falls_back_to_older_valid(settings):
    files = pathlib.Path(settings.report_files_dir)
    good = files / "APEX_Trades_2026-12-28.csv"
    good.write_text("date,pnl\n2026-12-28,111\n")
    set_mtime(good, "2026-12-28T17:00:00")
    spotty = files / "APEX_Trades_2026-12-29.csv"
    spotty.write_text("date,Spot at Entry,pnl\n2026-12-29,25327,222\n")
    set_mtime(spotty, "2026-12-29T17:00:00")
    set_mtime(files / "APEX_Trades.csv", "2026-12-27T17:00:00")

    assert not validate_csv_bytes(spotty.read_bytes())[0]
    assert not validate_csv_bytes(b"date,broker,pnl\n2026-12-29,x,1\n")[0]
    assert not validate_csv_bytes(b"date,client_id,pnl\n2026-12-29,x,1\n")[0]
    assert validate_csv_bytes(b"date,brokerage,pnl\n2026-12-29,20,1\n")[0]
    with entitled_client(settings) as c:
        r = c.get("/reports/APEX/files/csv")
        assert "2026-12-28" in r.text and "spot" not in r.text.lower()
        assert "25327" not in r.text


def test_spot_csv_only_serves_generated_day_level(settings):
    # Fixture CSV (APEX_Trades.csv) carries Spot at Entry/Exit columns.
    with entitled_client(settings) as c:
        r = c.get("/reports/APEX/files/csv")
        assert r.status_code == 200
        assert r.headers["x-stratexa-report-source"] == "generated"
        assert "session_pnl_inr" in r.text and "spot" not in r.text.lower()


def test_invalid_and_leaky_pdf_fall_back_to_older_valid(settings):
    files = pathlib.Path(settings.report_files_dir)
    good = files / "APEX_Report_2026-12-27.pdf"
    good.write_bytes(make_pdf("good older"))
    set_mtime(good, "2026-12-27T17:00:00")
    leaky = files / "APEX_Report_2026-12-28.pdf"
    leaky.write_bytes(make_pdf("Spot at Entry 25327 via Fyers"))
    set_mtime(leaky, "2026-12-28T17:00:00")
    broken = files / "APEX_Report_2026-12-29.pdf"
    broken.write_bytes(b"not a pdf at all")
    set_mtime(broken, "2026-12-29T17:00:00")
    (files / "APEX_Report.pdf").unlink()

    assert not validate_pdf_bytes(broken.read_bytes())[0]
    assert not validate_pdf_bytes(leaky.read_bytes())[0]  # Flate stream scan
    latest = ReportStore(settings).latest_report("APEX", "pdf")
    assert latest.filename == "APEX_Report_2026-12-27.pdf"
    with entitled_client(settings) as c:
        r = c.get("/reports/APEX/files/pdf")
        assert r.content == good.read_bytes()


def _load_sync():
    path = (pathlib.Path(__file__).resolve().parents[1]
            / "scripts" / "sync_latest_reports.py")
    spec = importlib.util.spec_from_file_location("sync_latest_reports", path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def test_sync_copies_latest_dated_idempotent_and_backup(settings, tmp_path,
                                                         monkeypatch):
    sync = _load_sync()
    source = tmp_path / "generated"; source.mkdir()
    pdf = source / "APEX_Report.pdf"; pdf.write_bytes(make_pdf("day one"))
    set_mtime(pdf, "2026-12-29T16:30:00")
    csv_f = source / "APEX_Trades.csv"
    csv_f.write_text("date,pnl\n2026-12-29,222\n")
    set_mtime(csv_f, "2026-12-29T16:31:00")
    monkeypatch.setenv("REPORT_SYNC_AUDIT_LOG", str(tmp_path / "audit.log"))
    argv = ["--source-dir", str(source), "--now", "2026-12-29T17:00:00+05:30",
            "--no-email"]
    # Settings() inside main() reads env: point it at the fixture private dir.
    monkeypatch.setenv("PRIVATE_DATA_DIR", settings.private_data_dir)
    monkeypatch.setenv("REPORT_SUMMARY_PATH", settings.report_summary_path)
    monkeypatch.setenv("REPORT_HISTORY_DIR", settings.report_history_dir)
    monkeypatch.setenv("REPORT_FILES_DIR", settings.report_files_dir)

    assert sync.main(argv) == 0
    files = pathlib.Path(settings.report_files_dir)
    assert (files / "APEX_Report_2026-12-29.pdf").is_file()
    assert (files / "APEX_Trades_2026-12-29.csv").is_file()
    # Source mtime preserved -> portal "updated" is generation time.
    latest = ReportStore(settings).latest_report("APEX", "pdf")
    assert latest.updated_at_iso == "2026-12-29T16:30:00+05:30"

    # Idempotent: same hashes -> no new files, no backups.
    before = sorted(p.name for p in files.rglob("*") if p.is_file())
    assert sync.main(argv) == 0
    assert sorted(p.name for p in files.rglob("*") if p.is_file()) == before

    # Changed same-day file replaces, previous backed up.
    pdf.write_bytes(make_pdf("day one revised"))
    set_mtime(pdf, "2026-12-29T18:30:00")
    assert sync.main(["--source-dir", str(source),
                      "--now", "2026-12-29T19:00:00+05:30",
                      "--no-email"]) == 0
    assert (files / "APEX_Report_2026-12-29.pdf").read_bytes() == pdf.read_bytes()
    assert list((files / ".backup").glob("APEX_Report_2026-12-29.pdf.*.bak"))
    assert "copied" in (tmp_path / "audit.log").read_text()


def test_sync_stale_and_spot_source_exit_nonzero(settings, tmp_path,
                                                 monkeypatch):
    sync = _load_sync()
    source = tmp_path / "generated"; source.mkdir()
    pdf = source / "APEX_Report_2026-12-23.pdf"; pdf.write_bytes(make_pdf())
    set_mtime(pdf, "2026-12-23T16:30:00")  # Wed; checked Mon 28th -> stale
    csv_f = source / "APEX_Trades_2026-12-28.csv"
    csv_f.write_text("date,Spot at Exit,pnl\n2026-12-28,25327,1\n")
    set_mtime(csv_f, "2026-12-28T16:30:00")
    monkeypatch.setenv("REPORT_SYNC_AUDIT_LOG", str(tmp_path / "audit.log"))
    monkeypatch.setenv("PRIVATE_DATA_DIR", settings.private_data_dir)
    monkeypatch.setenv("REPORT_SUMMARY_PATH", settings.report_summary_path)
    monkeypatch.setenv("REPORT_HISTORY_DIR", settings.report_history_dir)
    monkeypatch.setenv("REPORT_FILES_DIR", settings.report_files_dir)
    # Remove fixture files so no valid CSV/PDF masks staleness.
    files = pathlib.Path(settings.report_files_dir)
    (files / "APEX_Report.pdf").unlink()
    (files / "APEX_Trades.csv").unlink()

    rc = sync.main(["--source-dir", str(source),
                    "--now", "2026-12-28T17:00:00+05:30", "--no-email"])
    assert rc == 2
    audit = (tmp_path / "audit.log").read_text()
    assert "rejected_invalid" in audit and "stale" in audit
    # Spot CSV was never copied into the private dir.
    assert not list(files.glob("APEX_Trades_2026-12-28.csv"))
    assert sync.trading_days_old(
        datetime(2026, 12, 25).date(), datetime(2026, 12, 28).date(),
        set()) == 1  # Fri -> Mon is one trading day


def _write_manifest(settings, *, leak_passed=True, hash_ok=True, internal=False):
    import hashlib, json
    root = pathlib.Path(settings.private_data_dir) / "report_pipeline"
    (root / "customer" / "pdf").mkdir(parents=True, exist_ok=True)
    (root / "customer" / "csv").mkdir(parents=True, exist_ok=True)
    (root / "internal").mkdir(parents=True, exist_ok=True)
    pdf = root / "customer" / "pdf" / "strat_2_APEX_Report_Card.pdf"
    pdf.write_bytes(make_pdf("manifest APEX"))
    csv_f = root / "customer" / "csv" / "strat_2_APEX_Daywise_Report.csv"
    csv_f.write_text("Date,Gross PnL\n2026-12-29,-4654.50\n")
    secret = root / "internal" / "strat_2_APEX_internal_trades.csv"
    secret.write_text("spot_at_entry\n24900\n")
    def meta(p, private=False):
        return {"size_bytes": p.stat().st_size,
                "sha256": hashlib.sha256(p.read_bytes()).hexdigest() if hash_ok else "0" * 64,
                **({"private": True} if private else {})}
    entry = {"strategy_id": "strat_2", "code": "APEX", "status": "OK",
             "last_session_date": "2026-12-29",
             "report_updated_at_ist": "2026-12-29T18:57:48+05:30",
             "paths": {"customer_pdf": str(secret if internal else pdf),
                       "customer_day_csv": str(csv_f),
                       "internal_trade_csv": str(secret)},
             "files": {"customer_pdf": meta(pdf), "customer_day_csv": meta(csv_f),
                       "internal_trade_csv": meta(secret, private=True)},
             "leak_scan": {"passed": leak_passed, "violations": []}}
    (root / "manifest.json").write_text(json.dumps(
        {"strategies": {"strat_2": entry}, "errors": []}))
    return pdf, csv_f


def test_manifest_report_wins_and_entitled_download(settings):
    pdf, csv_f = _write_manifest(settings)
    store = ReportStore(settings)
    latest = store.latest_report("strat_2", "pdf")
    assert latest.path == pdf.resolve()
    assert latest.updated_at_iso == "2026-12-29T18:57:48+05:30"
    assert store.latest_report("APEX", "csv").path == csv_f.resolve()
    history = store.history("strat_2")
    assert history["report_updated_at_human"] == "29 Dec 2026, 06:57 PM IST"
    with entitled_client(settings) as c:
        r = c.get("/reports/strat_2/files/pdf")
        assert r.status_code == 200 and r.content == pdf.read_bytes()
        r = c.get("/reports/strat_2/files/csv")
        assert r.status_code == 200 and b"2026-12-29" in r.content
    # Unentitled / unauthenticated stay blocked.
    with TestClient(main_mod.create_app(settings)) as c:
        assert c.get("/reports/strat_2/files/pdf").status_code == 401
        register(c, email="b@example.com")
        assert c.get("/reports/strat_2/files/pdf").status_code == 403


def test_manifest_hash_leak_and_internal_never_served(settings):
    from stratexa_api.services import ManifestStore
    _write_manifest(settings, hash_ok=False)
    store = ManifestStore(pathlib.Path(settings.manifest_path))
    assert store.get_customer_file("strat_2", "pdf") is None
    _write_manifest(settings, leak_passed=False)
    assert store.get_customer_file("strat_2", "pdf") is None
    _write_manifest(settings, internal=True)
    assert store.get_customer_file("strat_2", "pdf") is None
