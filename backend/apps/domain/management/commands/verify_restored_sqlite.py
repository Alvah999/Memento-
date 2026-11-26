"""Open an isolated restored SQLite file and re-export a snapshot for comparison."""

from pathlib import Path

from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import connections


class Command(BaseCommand):
    help = "Point Django default DB at an isolated restored SQLite and export a verification snapshot."

    def add_arguments(self, parser):
        parser.add_argument("--db", required=True, help="Path to restored.sqlite3")
        parser.add_argument("--label", default="restored-verify")

    def handle(self, *args, **options):
        db_path = Path(options["db"]).resolve()
        if not db_path.exists():
            raise CommandError(f"Missing restored DB: {db_path}")
        # Swap only the default connection for this process.
        connections.databases["default"]["NAME"] = str(db_path)
        connections["default"].close()
        call_command("export_migration_snapshot", label=options["label"])
        self.stdout.write(self.style.SUCCESS(f"Verification snapshot exported under label={options['label']}"))
