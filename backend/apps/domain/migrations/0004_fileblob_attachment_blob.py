from django.db import migrations, models
import django.db.models.deletion
import apps.domain.models


class Migration(migrations.Migration):

    dependencies = [
        ("domain", "0003_ledgerentry_ledger_idempotency_once"),
    ]

    operations = [
        migrations.CreateModel(
            name="FileBlob",
            fields=[
                ("id", models.UUIDField(default=apps.domain.models.uid, editable=False, primary_key=True, serialize=False)),
                ("content_sha256", models.CharField(max_length=64)),
                ("size", models.PositiveIntegerField(default=0)),
                ("file", models.FileField(blank=True, upload_to=apps.domain.models.blob_upload_path)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "organization",
                    models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="file_blobs", to="domain.organization"),
                ),
            ],
        ),
        migrations.AddConstraint(
            model_name="fileblob",
            constraint=models.UniqueConstraint(fields=("organization", "content_sha256"), name="fileblob_org_sha256"),
        ),
        migrations.AddField(
            model_name="attachment",
            name="blob",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="attachments",
                to="domain.fileblob",
            ),
        ),
    ]
