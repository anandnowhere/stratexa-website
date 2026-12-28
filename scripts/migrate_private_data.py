#!/usr/bin/env python3
"""Copy entitlement-gated Stratexa data to the OVH-only private directory.

Run this from a trusted checkout BEFORE merging/deploying the lockdown branch,
while the full payloads still exist in the source tree. It copies (never
deletes) private payloads, writes a SHA-256 manifest with counts only, and
optionally emits the redacted public portal_summary.json. It refuses targets
inside a public web root or this repo's public/ directory, and never prints
report values.

Example (on OVH, after transferring the source tree over SSH/rsync):
  python3 scripts/migrate_private_data.py \
      --source /srv/stratexa-source \
      --target /var/lib/stratexa-api/private \
      --public-summary-out /srv/stratexa-source/public/portal_summary.json
Then verify counts/checksums, set PRIVATE_DATA_DIR in /etc/stratexa-api.env,
restart the API, and only then deploy the lockdown frontend.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import stat
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from private_data_guard import LOCKDOWN_MARKER, redact_summary  # noqa: E402

# (source-relative, target-relative, required)
PAYLOADS = [
    ("public/portal_summary.json", "portal_summary.json", True),
    ("public/portal_history", "portal_history", True),
    ("public/portal_data.json", "portal_data.json", False),
    ("public/reports", "reports", False),
    ("public/downloads", "downloads", False),
]
BILLING = ("public/billing", "billing", False)


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _is_placeholder(path: Path) -> bool:
    try:
        return LOCKDOWN_MARKER in path.read_text(encoding="utf-8")[:512]
    except (UnicodeDecodeError, OSError):
        return False


def collect(source: Path, include_billing: bool) -> list[tuple[Path, Path]]:
    pairs: list[tuple[Path, Path]] = []
    for src_rel, dst_rel, required in PAYLOADS + ([BILLING] if include_billing else []):
        src = source / src_rel
        if not src.exists():
            if required:
                raise SystemExit(f"required private payload missing: {src_rel}")
            print(f"skip (absent): {src_rel}")
            continue
        if src.is_dir():
            for path in sorted(p for p in src.rglob("*") if p.is_file()):
                if path.name == "index.html" and "downloads" in src_rel:
                    continue  # public redirect page, not private data
                pairs.append((path, Path(dst_rel) / path.relative_to(src)))
        else:
            pairs.append((src, Path(dst_rel)))
    placeholders = [p for p, _ in pairs if _is_placeholder(p)]
    if placeholders:
        raise SystemExit(
            "source already contains lockdown placeholders "
            f"({len(placeholders)} files); migrate from the pre-lockdown "
            "source/OVH strategy output instead — the full payloads are no "
            "longer in this tree.")
    return pairs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", default=".", help="repo/source tree root")
    parser.add_argument("--target", default="/var/lib/stratexa-api/private")
    parser.add_argument("--include-billing", action="store_true",
                        help="also copy billing PDFs (customer documents)")
    parser.add_argument("--public-summary-out",
                        help="also write redacted public portal_summary.json here")
    parser.add_argument("--current-ym")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    source = Path(args.source).resolve()
    target = Path(args.target).resolve()
    if "public" in target.parts:
        raise SystemExit("refusing target inside a public web root")

    pairs = collect(source, args.include_billing)
    manifest = []
    for src, dst_rel in pairs:
        manifest.append({"path": dst_rel.as_posix(), "bytes": src.stat().st_size,
                         "sha256": _sha256(src)})
    total = sum(m["bytes"] for m in manifest)
    print(f"{'would copy' if args.dry_run else 'copying'} {len(manifest)} files "
          f"({total} bytes) to {target}")
    if args.dry_run:
        for entry in manifest:
            print(f"  {entry['path']}  {entry['bytes']} bytes")
        return 0

    target.mkdir(parents=True, exist_ok=True)
    os.chmod(target, stat.S_IRWXU)  # 0700
    for src, dst_rel in pairs:
        dst = target / dst_rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        os.chmod(dst, stat.S_IRUSR | stat.S_IWUSR)  # 0600
    for dirpath, _dirs, _files in os.walk(target):
        os.chmod(dirpath, stat.S_IRWXU)
    manifest_path = target / "MIGRATION_MANIFEST.json"
    manifest_path.write_text(json.dumps(
        {"files": manifest, "file_count": len(manifest), "total_bytes": total},
        indent=2), encoding="utf-8")
    os.chmod(manifest_path, stat.S_IRUSR | stat.S_IWUSR)
    print(f"manifest written: {manifest_path} ({len(manifest)} files)")

    if args.public_summary_out:
        private_summary = json.loads((target / "portal_summary.json").read_text(encoding="utf-8"))
        out = Path(args.public_summary_out)
        out.write_text(json.dumps(redact_summary(private_summary, args.current_ym),
                                  separators=(",", ":")), encoding="utf-8")
        print(f"redacted public summary written: {out}")
    print("Next: set PRIVATE_DATA_DIR in the API env, restart stratexa-api, "
          "verify entitled vs unentitled report access, then deploy the "
          "lockdown frontend. Source files were NOT deleted by this script.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
