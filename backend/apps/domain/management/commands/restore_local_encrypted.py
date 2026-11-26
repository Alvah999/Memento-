import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.domain.crypto_backup import decrypt_file
from apps.domain.migration_tools import ensure_artifact_dir, write_json


class Command(BaseCommand):
    help = "Restore an encrypted local SQLite backup into an isolated file (does not overwrite live DB)."

    def add_arguments(self, parser):
        parser.add_argument("--passphrase", required=True)
        parser.add_argument("--label", default="local")
        parser.add_argument(
            "--out",
            default="",
            help="Destination sqlite path (default: migration_artifacts/<label>/restored.sqlite3)",
        )

    def handle(self, *args, **options):
        root = ensure_artifact_dir() / options["label"]
        enc = root / "db.sqlite3.memento.bak.enc"
        meta_path = root / "backup_manifest.json"
        if not enc.exists() or not meta_path.exists():
            raise CommandError("Encrypted backup or manifest missing. Run backup_local_encrypted first.")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        out = Path(options["out"]) if options["out"] else root / "restored.sqlite3"
        if out.resolve() == Path(meta["source"]).resolve():
            raise CommandError("Refusing to overwrite the live database path. Choose an isolated --out.")
        result = decrypt_file(enc, out, options["passphrase"], meta["salt_hex"])
        if result["sha256_plain"] != meta["sha256_plain"]:
            raise CommandError("Restored digest does not match backup manifest.")
        write_json(root / "restore_report.json", {**result, "matched_manifest": True})
        self.stdout.write(self.style.SUCCESS(f"Restored isolated DB to {out}"))
        self.stdout.write(f"sha256={result['sha256_plain']} matched_manifest=True")
