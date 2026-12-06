# Generated manually for written report evidence links

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("domain", "0006_native_written_reports"),
    ]

    operations = [
        migrations.CreateModel(
            name="WrittenReportAttachment",
            fields=[
                (
                    "id",
                    models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID"),
                ),
                (
                    "attachment",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="written_report_links",
                        to="domain.attachment",
                    ),
                ),
                (
                    "report",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="attachment_links",
                        to="domain.writtenreport",
                    ),
                ),
            ],
            options={
                "unique_together": {("report", "attachment")},
            },
        ),
    ]
