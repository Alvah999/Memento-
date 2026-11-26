import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.domain.migration_tools import compare_snapshots, read_json, write_json


class Command(BaseCommand):
    help = "Compare two django_snapshot.json files (counts + finance totals)."

    def add_arguments(self, parser):
        parser.add_argument("--left", required=True)
        parser.add_argument("--right", required=True)
        parser.add_argument("--out", default="")

    def handle(self, *args, **options):
        left_path = Path(options["left"])
        right_path = Path(options["right"])
        if not left_path.exists() or not right_path.exists():
            raise CommandError("Both --left and --right snapshot files are required.")
        report = compare_snapshots(read_json(left_path), read_json(right_path))
        out = Path(options["out"]) if options["out"] else left_path.parent / "compare_report.json"
        write_json(out, report)
        ok = report["counts_equal"] and report["finance_equal"]
        style = self.style.SUCCESS if ok else self.style.ERROR
        self.stdout.write(style(f"compare_ok={ok}"))
        self.stdout.write(json.dumps(report, indent=2, ensure_ascii=False))
