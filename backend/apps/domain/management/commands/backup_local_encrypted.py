from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.domain.crypto_backup import encrypt_file
from apps.domain.migration_tools import ensure_artifact_dir, write_json


class Command(BaseCommand):
    help = "Create an encrypted backup of the local SQLite database (rehearsal only)."

    def add_arguments(self, parser):
        parser.add_argument("--passphrase", required=True, help="Local passphrase; not stored")
        parser.add_argument("--label", default="local")

    def handle(self, *args, **options):
        db = settings.DATABASES["default"]
        engine = db.get("ENGINE", "")
        if "sqlite" not in engine:
            raise CommandError("backup_local_encrypted supports local SQLite only in this phase.")
        src = Path(db["NAME"])
        if not src.exists():
            raise CommandError(f"Database file missing: {src}")
        root = ensure_artifact_dir() / options["label"]
        dest = root / "db.sqlite3.memento.bak.enc"
        meta = encrypt_file(src, dest, options["passphrase"])
        write_json(root / "backup_manifest.json", meta)
        self.stdout.write(self.style.SUCCESS(f"Encrypted backup written to {dest}"))
        self.stdout.write(f"plain_sha256={meta['sha256_plain']}")
