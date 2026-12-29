#!/usr/bin/env python3
"""Daily sync of the latest Stratexa strategy PDF/CSV reports.

The OVH background generator writes up-to-date report files into
REPORT_SOURCE_DIR (default /home/ubuntu/STRATEXA/Website/public/reports).
This script -- run by stratexa-report-sync.timer, never by hand-upload --
maps those files to strategies via the private history records
(pdf_file/csv_file stems + dated variants), validates them (PDF header +
spot/Fyers text scan; CSV header must have no spot/internal-broker
columns), and copies the newest valid file per strategy/kind into the
private reports dir the API serves entitled downloads from.

Behaviour:
- Destination name keeps an existing filename date, else gets
  _YYYY-MM-DD (IST, from source mtime) appended. Source mtime is
  preserved so "report updated" reflects generation, not sync, time.
- Idempotent: identical SHA-256 already present -> skipped.
- Previous file backed up to reports/.backup/ before being replaced or
  superseded by a newer dated file.
- Append-only JSON-lines audit log (REPORT_SYNC_AUDIT_LOG, default
  $PRIVATE_DATA_DIR/report_sync_audit.log) + stdout summary.
- Stale check: latest valid report older than REPORT_STALE_TRADING_DAYS
  trading days (default 1; Mon-Fri minus REPORT_HOLIDAYS=YYYY-MM-DD,...),
  a missing expected report, or a rejected newest source file ->
  alert email to REPORT_ALERT_EMAIL (default hello@stratexa.in) via
  SMTP_* env when configured, and a nonzero exit code either way.

Exit codes: 0 ok, 2 stale/missing/rejected/source problem, 1 crash.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import smtplib
import sys
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from stratexa_api.config import Settings  # noqa: E402
from stratexa_api.services import (  # noqa: E402
    IST, candidate_report_files, filename_date, ist_from_mtime,
    validate_report_file,
)


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def trading_days_old(updated: date, today: date, holidays: set[date]) -> int:
    """Weekdays (minus holidays) strictly after `updated`, up to `today`.
    Updated today -> 0, yesterday (weekday) -> 1, Fri -> Mon = 1."""
    days, d = 0, updated
    while d < today:
        d += timedelta(days=1)
        if d.weekday() < 5 and d not in holidays:
            days += 1
    return days


def dated_dest_name(source: Path) -> str:
    if filename_date(source.name) is not None:
        return source.name
    stamp = ist_from_mtime(source.stat().st_mtime).strftime("%Y-%m-%d")
    return f"{source.stem}_{stamp}{source.suffix.lower()}"


def backup_file(path: Path, backup_dir: Path, now: datetime) -> Path:
    backup_dir.mkdir(parents=True, exist_ok=True)
    dest = backup_dir / f"{path.name}.{now.strftime('%Y%m%d%H%M%S')}.bak"
    n = 1
    while dest.exists():
        dest = backup_dir / f"{path.name}.{now.strftime('%Y%m%d%H%M%S')}.{n}.bak"
        n += 1
    shutil.copy2(path, dest)
    dest.chmod(0o600)
    return dest


def copy_atomic(source: Path, dest: Path) -> None:
    tmp = dest.with_name(f".{dest.name}.tmp-{os.getpid()}")
    shutil.copy2(source, tmp)  # preserves source mtime
    tmp.chmod(0o640)
    os.replace(tmp, dest)


def send_alert(settings: Settings, to: str, subject: str, body: str) -> str:
    if not settings.email_configured:
        return "not_configured"
    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
        if settings.smtp_use_tls:
            smtp.starttls()
        if settings.smtp_username:
            smtp.login(settings.smtp_username, settings.smtp_password)
        smtp.send_message(msg)
    return "sent"


def load_strategies(settings: Settings) -> list[tuple[dict, dict | None]]:
    summary = json.loads(Path(settings.summary_path).read_text())
    out = []
    for strat in summary.get("strategies", []):
        sid = strat.get("id") or ""
        record = None
        hist = Path(settings.history_dir) / f"{sid}.json"
        if sid and "/" not in sid and ".." not in sid and hist.is_file():
            record = json.loads(hist.read_text())
        out.append((strat, record))
    return out


def sync(settings: Settings, source_dirs, now: datetime,
         dry_run: bool = False) -> tuple[list[dict], list[str]]:
    """Returns (audit events, problems)."""
    events: list[dict] = []
    problems: list[str] = []
    files_dir = Path(settings.files_dir)
    holidays = set()
    for raw in os.getenv("REPORT_HOLIDAYS", "").split(","):
        raw = raw.strip()
        if raw:
            try:
                holidays.add(date.fromisoformat(raw))
            except ValueError:
                problems.append(f"invalid REPORT_HOLIDAYS entry: {raw}")
    stale_limit = int(os.getenv("REPORT_STALE_TRADING_DAYS", "1"))
    today = now.astimezone(IST).date()

    if isinstance(source_dirs, (str, Path)):
        source_dirs = [Path(d.strip()) for d in str(source_dirs).split(",") if d.strip()]
    existing = [d for d in source_dirs if d.is_dir()]
    for d in source_dirs:
        if not d.is_dir():
            problems.append(f"report source dir missing: {d}")
            events.append({"action": "source_missing", "source_dir": str(d)})
    if not existing:
        return events, problems
    if any(files_dir.resolve() == d.resolve() for d in existing):
        problems.append("private reports dir must differ from source dir")
        return events, problems
    if not dry_run:
        files_dir.mkdir(parents=True, exist_ok=True)

    for strat, record in load_strategies(settings):
        sid, code = strat.get("id"), strat.get("code")
        for kind in ("pdf", "csv"):
            base = {"strategy_id": sid, "code": code, "kind": kind}
            expected = bool(record and (record.get(f"{kind}_file")
                                        or record.get(f"{kind}_url"))) \
                or bool(strat.get("has_csv"))
            if record is None:
                if expected:
                    problems.append(f"{code or sid} {kind}: private history record missing")
                    events.append({**base, "action": "missing_history"})
                continue
            if not expected:
                events.append({**base, "action": "skipped_not_expected"})
                continue

            candidates = []
            for d in existing:
                candidates += candidate_report_files(d, strat, record, kind)
            candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            valid, rejected = [], []
            for path in candidates:
                ok, reason = validate_report_file(path, kind)
                (valid if ok else rejected).append((path, reason))
            for path, reason in rejected:
                events.append({**base, "action": "rejected_invalid",
                               "file": path.name, "reason": reason})
            # A rejected file newer than every valid one means today's
            # generator output is unusable (e.g. spot columns crept back).
            if rejected and (not valid or
                             rejected[0][0].stat().st_mtime > valid[0][0].stat().st_mtime):
                problems.append(
                    f"{code or sid} {kind}: newest source file rejected "
                    f"({rejected[0][0].name}: {rejected[0][1]})")

            dest_latest = None
            for path in candidate_report_files(files_dir, strat, record, kind):
                if validate_report_file(path, kind)[0]:
                    dest_latest = path
                    break

            if valid:
                source = valid[0][0]
                dest = files_dir / dated_dest_name(source)
                src_hash = sha256(source)
                already = dest.is_file() and sha256(dest) == src_hash
                if not already and dest_latest is not None \
                        and sha256(dest_latest) == src_hash:
                    already, dest = True, dest_latest
                if already:
                    events.append({**base, "action": "skipped_unchanged",
                                   "file": dest.name, "sha256": src_hash})
                elif dry_run:
                    events.append({**base, "action": "would_copy",
                                   "source": source.name, "file": dest.name,
                                   "sha256": src_hash})
                else:
                    backups = []
                    if dest.is_file():
                        backups.append(backup_file(
                            dest, files_dir / ".backup", now).name)
                    elif dest_latest is not None:
                        backups.append(backup_file(
                            dest_latest, files_dir / ".backup", now).name)
                    copy_atomic(source, dest)
                    events.append({**base, "action": "copied",
                                   "source": source.name, "file": dest.name,
                                   "sha256": src_hash, "backups": backups,
                                   "updated_at": ist_from_mtime(
                                       source.stat().st_mtime).isoformat()})
                    dest_latest = dest
                if dry_run:
                    dest_latest = source  # freshness from would-be copy
            else:
                events.append({**base, "action": "no_valid_source_file"})

            # Stale check on what the portal would actually serve.
            if dest_latest is None:
                problems.append(f"{code or sid} {kind}: no valid report available")
                events.append({**base, "action": "missing"})
            else:
                updated = ist_from_mtime(dest_latest.stat().st_mtime).date()
                age = trading_days_old(updated, today, holidays)
                events.append({**base, "action": "freshness",
                               "file": dest_latest.name,
                               "updated_date": updated.isoformat(),
                               "trading_days_old": age})
                if age > stale_limit:
                    problems.append(
                        f"{code or sid} {kind}: report stale "
                        f"({age} trading days old, updated {updated}, "
                        f"file {dest_latest.name})")
    return events, problems


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--source-dir", default=os.getenv("REPORT_SOURCE_DIR", ""))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--now", default="",
                    help="ISO timestamp override (testing / backfill check)")
    ap.add_argument("--no-email", action="store_true")
    args = ap.parse_args(argv)

    settings = Settings()
    source_dir = args.source_dir or settings.report_source_dir
    now = (datetime.fromisoformat(args.now) if args.now
           else datetime.now(timezone.utc))
    if now.tzinfo is None:
        now = now.replace(tzinfo=IST)

    try:
        events, problems = sync(settings, source_dir, now, dry_run=args.dry_run)
    except Exception as e:  # summary/history unreadable etc: alert, don't crash silently
        events, problems = [], [f"report sync failed: {type(e).__name__}: {e}"]

    audit_path = Path(os.getenv(
        "REPORT_SYNC_AUDIT_LOG",
        str(Path(settings.private_data_dir) / "report_sync_audit.log")))
    stamp = now.astimezone(IST).isoformat(timespec="seconds")
    lines = [json.dumps({"ts": stamp, "dry_run": args.dry_run, **e})
             for e in events]
    lines.append(json.dumps({"ts": stamp, "dry_run": args.dry_run,
                             "action": "summary", "problems": problems}))
    for line in lines:
        print(line)
    if not args.dry_run:
        try:
            audit_path.parent.mkdir(parents=True, exist_ok=True)
            with audit_path.open("a") as fh:
                fh.write("\n".join(lines) + "\n")
            audit_path.chmod(0o600)
        except OSError as e:
            problems.append(f"audit log unwritable ({audit_path}): {e}")

    if problems:
        body = ("Stratexa daily report sync found problems:\n\n- "
                + "\n- ".join(problems)
                + f"\n\nSource dir: {source_dir}\nPrivate reports dir: "
                  f"{settings.files_dir}\nAudit log: {audit_path}\n"
                  "Entitled downloads keep serving the newest valid file, "
                  "or the generated day-level interim report.")
        status = "skipped"
        if not args.no_email and not args.dry_run:
            try:
                status = send_alert(settings, settings.report_alert_email,
                                    "Stratexa report sync: stale/invalid reports",
                                    body)
            except Exception as e:
                status = f"failed:{type(e).__name__}"
        print(json.dumps({"ts": stamp, "action": "alert",
                          "to": settings.report_alert_email,
                          "email_status": status, "problems": problems}),
              file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
