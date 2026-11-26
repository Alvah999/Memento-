from datetime import date, timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.domain.models import Brand, EmployeeProfile, Membership, Organization, Project, ProjectMember, Task
from apps.domain.workload import build_workload, build_workload_detail


class WorkloadAggregationTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="MEMENTO VIVERE", email="hello@memento.mn")
        self.admin = User.objects.create_user(username="a@memento.mn", email="a@memento.mn", password="MementoDemo12", first_name="A", last_name="Admin")
        self.worker = User.objects.create_user(username="w@memento.mn", email="w@memento.mn", password="MementoDemo12", first_name="W", last_name="orker")
        Membership.objects.create(user=self.admin, organization=self.org, role="super_admin")
        Membership.objects.create(user=self.worker, organization=self.org, role="employee")
        EmployeeProfile.objects.create(user=self.worker, organization=self.org, weekly_hours=40)
        self.brand = Brand.objects.create(
            organization=self.org,
            name="VENTURA",
            client_name="Ventura",
            contact_email="c@memento.mn",
            primary_manager=self.admin,
            created_by=self.admin,
        )
        today = timezone.localdate()
        self.project = Project.objects.create(
            organization=self.org,
            brand=self.brand,
            name="Logo",
            start_date=today - timedelta(days=5),
            due_date=today + timedelta(days=20),
            primary_manager=self.admin,
            created_by=self.admin,
            status="in_progress",
        )
        ProjectMember.objects.create(project=self.project, user=self.worker)
        for index in range(10):
            Task.objects.create(
                project=self.project,
                title=f"Task {index}",
                due_date=today + timedelta(days=2),
                start_date=today,
                estimated_hours=Decimal("2"),
                primary_assignee=self.worker,
                created_by=self.admin,
                status="in_progress",
            )

    def test_project_with_many_tasks_counts_once(self):
        from apps.domain.access import membership_for

        membership = membership_for(self.admin)
        payload = build_workload(membership, granularity="month", anchor=timezone.localdate())
        row = next(item for item in payload["rows"] if item["person"]["id"] == str(self.worker.id))
        self.assertEqual(row["totals"]["projects"], 1)
        self.assertEqual(row["totals"]["tasks"], 10)

    def test_done_tasks_are_excluded(self):
        from apps.domain.access import membership_for

        today = timezone.localdate()
        Task.objects.create(
            project=self.project,
            title="Done task",
            due_date=today + timedelta(days=2),
            start_date=today,
            estimated_hours=Decimal("40"),
            primary_assignee=self.worker,
            created_by=self.admin,
            status="done",
        )
        membership = membership_for(self.admin)
        payload = build_workload(membership, granularity="month", anchor=today)
        row = next(item for item in payload["rows"] if item["person"]["id"] == str(self.worker.id))
        self.assertEqual(row["totals"]["tasks"], 10)

    def test_conflicts_outside_period_are_excluded(self):
        from apps.domain.access import membership_for

        today = timezone.localdate()
        far = today + timedelta(days=400)
        Task.objects.all().delete()
        Task.objects.create(
            project=self.project,
            title="Far A",
            due_date=far + timedelta(days=5),
            start_date=far,
            estimated_hours=Decimal("2"),
            primary_assignee=self.worker,
            created_by=self.admin,
            status="in_progress",
        )
        Task.objects.create(
            project=self.project,
            title="Far B",
            due_date=far + timedelta(days=5),
            start_date=far,
            estimated_hours=Decimal("2"),
            primary_assignee=self.worker,
            created_by=self.admin,
            status="in_progress",
        )
        membership = membership_for(self.admin)
        payload = build_workload(membership, granularity="month", anchor=today)
        self.assertEqual(payload["summary"]["conflicts"], 0)

    def test_detail_uses_bucket_range(self):
        from apps.domain.access import membership_for

        today = timezone.localdate()
        membership = membership_for(self.admin)
        month_key = date(today.year, today.month, 1)
        detail = build_workload_detail(membership, person_id=str(self.worker.id), day=month_key, granularity="month")
        self.assertEqual(detail["range_start"], month_key.isoformat())
        self.assertGreaterEqual(len(detail["items"]), 10)

    def test_month_effort_is_counted_once_and_missing_capacity_is_unknown(self):
        from apps.domain.access import membership_for

        today = timezone.localdate()
        membership = membership_for(self.admin)
        payload = build_workload(membership, granularity="month", anchor=today)
        row = next(item for item in payload["rows"] if item["person"]["id"] == str(self.worker.id))
        self.assertEqual(Decimal(row["totals"]["effort_hours"]), Decimal("20"))
        self.assertIsNotNone(row["totals"]["workload_percent"])
        EmployeeProfile.objects.filter(user=self.worker).update(weekly_hours=0)
        unknown = build_workload(membership_for(self.admin), granularity="day", anchor=today)
        person = next(item for item in unknown["rows"] if item["person"]["id"] == str(self.worker.id))
        self.assertIsNone(person["totals"]["workload_percent"])
        self.assertTrue(all(cell["workload_percent"] is None for cell in person["cells"] if cell["tasks"]))
