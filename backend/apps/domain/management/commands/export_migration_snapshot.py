from django.core.management.base import BaseCommand

from apps.domain.migration_tools import (
    build_auth_reset_plan,
    build_supabase_import_sql,
    ensure_artifact_dir,
    export_django_snapshot,
    write_json,
)


class Command(BaseCommand):
    help = "Export local Django synthetic data for Supabase migration rehearsal (no password hashes)."

    def add_arguments(self, parser):
        parser.add_argument("--label", default="local", help="Artifact label")

    def handle(self, *args, **options):
        root = ensure_artifact_dir() / options["label"]
        root.mkdir(parents=True, exist_ok=True)
        snapshot = export_django_snapshot()
        snap_path = write_json(root / "django_snapshot.json", snapshot)
        auth_path = write_json(root / "auth_reset_plan.json", build_auth_reset_plan(snapshot))
        sql_path = root / "supabase_import.sql"
        sql_path.write_text(build_supabase_import_sql(snapshot), encoding="utf-8")
        summary = {
            "snapshot": str(snap_path),
            "auth_reset_plan": str(auth_path),
            "supabase_import_sql": str(sql_path),
            "counts": snapshot["counts"],
            "finance_totals": snapshot["finance_totals"],
            "relationship_checks": snapshot["relationship_checks"],
            "password_hashes_exported": False,
            "seoul_touched": False,
        }
        write_json(root / "export_summary.json", summary)
        self.stdout.write(self.style.SUCCESS(f"Exported migration bundle to {root}"))
        self.stdout.write(f"counts={summary['counts']}")
        self.stdout.write(f"finance={summary['finance_totals']}")
        self.stdout.write(f"relationships_ok={summary['relationship_checks']['ok']}")
