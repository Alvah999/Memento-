from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.domain.models import (
    Approval,
    Attachment,
    Brand,
    ChecklistItem,
    ClientBrand,
    Conversation,
    EmployeeProfile,
    LedgerEntry,
    Membership,
    Organization,
    Project,
    ProjectFinance,
    ProjectMember,
    Task,
)


class RuleTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="MEMENTO VIVERE", slug="memento")
        self.admin = self.make_user("admin@memento.mn", "super_admin")
        self.manager = self.make_user("manager@memento.mn", "manager")
        self.employee = self.make_user("nomin@memento.mn", "employee")
        self.client = self.make_user("client@memento.mn", "client")
        self.brand = Brand.objects.create(
            organization=self.org, name="Салхи", client_name="Салхи ХХК", contact_email="c@m.mn",
            primary_manager=self.manager, created_by=self.admin,
        )
        today = timezone.localdate()
        self.project = Project.objects.create(
            organization=self.org, brand=self.brand, name="Хавар", status="in_progress",
            start_date=today - timedelta(days=10), due_date=today + timedelta(days=10),
            primary_manager=self.manager, created_by=self.admin,
        )
        Conversation.objects.create(project=self.project)
        ProjectMember.objects.create(project=self.project, user=self.manager, project_role="manager")
        ProjectMember.objects.create(project=self.project, user=self.employee, project_role="member")
        ProjectFinance.objects.create(project=self.project, contract_amount=Decimal("1000000"))
        LedgerEntry.objects.create(project=self.project, kind="payment", amount=Decimal("600000"), happened_on=today, created_by=self.manager)
        LedgerEntry.objects.create(project=self.project, kind="expense", amount=Decimal("300000"), happened_on=today, category="Продакшн", created_by=self.manager)
        self.task = Task.objects.create(
            project=self.project, title="Visual", status="in_progress", due_date=today + timedelta(days=2),
            estimated_hours=Decimal("4"), primary_assignee=self.employee, created_by=self.manager,
        )
        ChecklistItem.objects.create(task=self.task, title="Батлах", is_done=False, required=True)
        ClientBrand.objects.create(brand=self.brand, user=self.client)
        self.shared = Attachment.objects.create(
            organization=self.org, brand=self.brand, project=self.project, name="Lookbook", kind="link",
            external_url="https://example.com/look", uploaded_by=self.manager,
        )
        self.shared.shared_with.add(self.client)
        self.private = Attachment.objects.create(
            organization=self.org, brand=self.brand, project=self.project, name="Бриф", kind="link",
            external_url="https://example.com/secret", uploaded_by=self.manager,
        )

    def make_user(self, email, role):
        row = User.objects.create_user(username=email, email=email, password="MementoDemo12", first_name="Нэр", last_name="Овог")
        Membership.objects.create(user=row, organization=self.org, role=role, status="active")
        if role != "client":
            EmployeeProfile.objects.create(user=row, organization=self.org, position=role, weekly_hours=40)
        return row

    def as_user(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    def test_finance_formula(self):
        response = self.as_user(self.manager).get("/api/v1/finance/summary/")
        self.assertEqual(response.status_code, 200)
        row = response.json()["projects"][0]
        self.assertEqual(row["receivable"], "400000")
        self.assertEqual(row["profit"], "700000")
        self.assertEqual(row["payment_status"], "partial")

    def test_overpay_blocked(self):
        response = self.as_user(self.manager).post(
            f"/api/v1/finance/projects/{self.project.id}/payments/",
            {"amount": "500000", "date": timezone.localdate().isoformat()},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

    def test_employee_cannot_read_finance(self):
        response = self.as_user(self.employee).get("/api/v1/finance/summary/")
        self.assertEqual(response.status_code, 403)

    def test_client_isolation_and_feedback(self):
        client = self.as_user(self.client)
        self.assertEqual(client.get("/api/v1/tasks/").status_code, 403)
        self.assertEqual(client.get(f"/api/v1/client-portal/materials/{self.private.id}/").status_code, 404)
        before = self.task.status
        response = client.post(
            f"/api/v1/client-portal/materials/{self.shared.id}/feedback/",
            {"body": "Өнгийг дулаацуулна уу", "type": "revision"},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, before)

    def test_review_requires_checklist_then_approval(self):
        employee = self.as_user(self.employee)
        blocked = employee.post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        self.assertEqual(blocked.status_code, 422)
        item = self.task.checklist.get()
        done = employee.patch(f"/api/v1/tasks/{self.task.id}/checklists/{item.id}/", {"is_done": True}, format="json")
        self.assertEqual(done.status_code, 200)
        submitted = employee.post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        self.assertEqual(submitted.status_code, 200)
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, "in_review")
        approval = Approval.objects.get(task=self.task, status="pending")
        missing = self.as_user(self.manager).post(f"/api/v1/approvals/{approval.id}/request-revision/", {}, format="json")
        self.assertEqual(missing.status_code, 400)
        revised = self.as_user(self.manager).post(
            f"/api/v1/approvals/{approval.id}/request-revision/",
            {"reason": "Гарчиг томорно"},
            format="json",
        )
        self.assertEqual(revised.status_code, 200)
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, "revision")

    def test_archive_blocked_while_receivable(self):
        self.project.status = "done"
        self.project.save()
        Task.objects.filter(project=self.project).update(status="done")
        response = self.as_user(self.admin).post(f"/api/v1/projects/{self.project.id}/archive/", {}, format="json")
        self.assertEqual(response.status_code, 422)
        self.assertIn("Авлага", response.json()["error"]["message"])
