from datetime import date, timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.domain.models import Brand, EmployeeProfile, Membership, Organization, Project, ProjectMember, Task
from apps.domain.workload import build_workload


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
