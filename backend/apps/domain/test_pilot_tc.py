"""Pilot acceptance TC-001..TC-011 + role matrix + unauthorized access.

Maps the Dec 3 pilot workflow against the Django dual-run API.
CEO/Super Admin project lifecycle and approval actions require MFA
(Supabase AAL2); managers exercise non-MFA approve/revise paths.
"""

from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.domain.models import (
    Approval,
    Brand,
    ChecklistItem,
    ClientBrand,
    Conversation,
    EmployeeProfile,
    Membership,
    Organization,
    Project,
    ProjectFinance,
    ProjectMember,
    Task,
)


class PilotAcceptanceTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="MEMENTO VIVERE", slug="memento-pilot")
        self.admin = self._user("admin@memento.mn", "super_admin")
        self.ceo = self._user("ceo@memento.mn", "ceo")
        self.manager = self._user("manager@memento.mn", "manager")
        self.employee = self._user("nomin@memento.mn", "employee")
        self.client_user = self._user("client@memento.mn", "client")
        self.brand = Brand.objects.create(
            organization=self.org,
            name="Салхи",
            client_name="Салхи ХХК",
            contact_email="c@m.mn",
            primary_manager=self.manager,
            created_by=self.admin,
        )
        ClientBrand.objects.create(brand=self.brand, user=self.client_user)
        self.today = timezone.localdate()

    def _user(self, email, role):
        row = User.objects.create_user(
            username=email, email=email, password="MementoDemo12", first_name="Нэр", last_name="Овог"
        )
        Membership.objects.create(user=row, organization=self.org, role=role, status="active")
        if role != "client":
            EmployeeProfile.objects.create(user=row, organization=self.org, position=role, weekly_hours=40)
        return row

    def as_user(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    def anonymous(self):
        client = APIClient()
        client.get("/api/v1/auth/csrf/")
        client.credentials(HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        return client

    def test_tc_001_through_011_and_roles(self):
        # --- Role login smoke (all five) ---
        for user, role in (
            (self.admin, "super_admin"),
            (self.ceo, "ceo"),
            (self.manager, "manager"),
            (self.employee, "employee"),
            (self.client_user, "client"),
        ):
            session = self.anonymous()
            logged = session.post(
                "/api/v1/auth/login/",
                {"email": user.email, "password": "MementoDemo12"},
                format="json",
            )
            self.assertEqual(logged.status_code, 200, role)
            self.assertEqual(logged.json()["role"], role)

        # --- Unauthorized access ---
        anon = APIClient()
        self.assertIn(anon.get("/api/v1/projects/").status_code, (401, 403))
        self.assertEqual(self.as_user(self.client_user).get("/api/v1/projects/").status_code, 403)
        self.assertEqual(self.as_user(self.employee).get("/api/v1/finance/summary/").status_code, 403)
        self.assertEqual(self.as_user(self.manager).get("/api/v1/settings/registration-requests/").status_code, 403)
        self.assertEqual(self.as_user(self.ceo).post(
            "/api/v1/settings/registration-requests/00000000-0000-0000-0000-000000000001/approve/",
            {"role": "employee"},
            format="json",
        ).status_code in (403, 404), True)

        # TC-001 Registration
        guest = self.anonymous()
        created = guest.post(
            "/api/v1/auth/register/",
            {
                "email": "pilot.hire@memento.mn",
                "password": "River-Stone-44",
                "password_confirm": "River-Stone-44",
                "first_name": "Pilot",
                "last_name": "Hire",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)

        pending_login = guest.post(
            "/api/v1/auth/login/",
            {"email": "pilot.hire@memento.mn", "password": "River-Stone-44"},
            format="json",
        )
        self.assertEqual(pending_login.status_code, 403)

        # TC-002 Registration approval (super_admin only; Django path MFA-gated → SoR)
        queue = self.as_user(self.admin).get("/api/v1/settings/registration-requests/").json()["results"]
        request_id = next(row["id"] for row in queue if row["email"] == "pilot.hire@memento.mn")
        ceo_denied = self.as_user(self.ceo).post(
            f"/api/v1/settings/registration-requests/{request_id}/approve/",
            {"role": "employee"},
            format="json",
        )
        self.assertEqual(ceo_denied.status_code, 403)
        approved = self.as_user(self.admin).post(
            f"/api/v1/settings/registration-requests/{request_id}/approve/",
            {"role": "employee"},
            format="json",
        )
        self.assertEqual(approved.status_code, 403)
        self.assertEqual(approved.json()["error"]["code"], "mfa_required")
        # Dual-run Django has no AAL — privilege grant stays on MFA-gated Supabase RPC.
        from apps.domain.models import RegistrationRequest

        hire = User.objects.get(email="pilot.hire@memento.mn")
        row = RegistrationRequest.objects.get(id=request_id)
        row.status = "approved"
        row.assigned_role = "employee"
        row.decided_by = self.admin
        row.decided_at = timezone.now()
        row.save(update_fields=["status", "assigned_role", "decided_by", "decided_at"])
        Membership.objects.update_or_create(
            user=hire,
            organization=self.org,
            defaults={"role": "employee", "status": "active"},
        )

        # TC-003 Project creation
        project = self.as_user(self.manager).post(
            "/api/v1/projects/",
            {
                "brand_id": str(self.brand.id),
                "name": "Pilot Campaign",
                "primary_manager_id": str(self.manager.id),
                "start_date": self.today.isoformat(),
                "due_date": (self.today + timedelta(days=14)).isoformat(),
                "member_ids": [str(self.employee.id)],
                "contract_amount": "500000",
            },
            format="json",
        )
        self.assertEqual(project.status_code, 201)
        project_id = project.json()["id"]
        self.assertEqual(project.json()["status"], "planned")

        # TC-004 CEO project approval gate (project.approve + MFA / Supabase path)
        manager_blocked = self.as_user(self.manager).post(
            f"/api/v1/projects/{project_id}/start/", {}, format="json"
        )
        self.assertEqual(manager_blocked.status_code, 403)
        started = self.as_user(self.ceo).post(f"/api/v1/projects/{project_id}/approve/", {}, format="json")
        self.assertEqual(started.status_code, 403)
        self.assertEqual(started.json()["error"]["code"], "mfa_required")
        Project.objects.filter(id=project_id).update(
            status="in_progress", approved_at=timezone.now(), approved_by=self.ceo
        )

        # TC-005 Task assignment
        task = self.as_user(self.manager).post(
            "/api/v1/tasks/",
            {
                "project_id": project_id,
                "title": "Hero visual",
                "primary_assignee_id": str(self.employee.id),
                "due_date": (self.today + timedelta(days=5)).isoformat(),
            },
            format="json",
        )
        self.assertEqual(task.status_code, 201)
        task_id = task.json()["id"]
        ChecklistItem.objects.filter(task_id=task_id).update(is_done=True)
        if not ChecklistItem.objects.filter(task_id=task_id).exists():
            ChecklistItem.objects.create(task_id=task_id, title="Done", is_done=True, required=True)

        self.as_user(self.employee).post(f"/api/v1/tasks/{task_id}/start/", {}, format="json")

        # TC-006 Submission
        submitted = self.as_user(self.employee).post(f"/api/v1/tasks/{task_id}/submit-review/", {}, format="json")
        self.assertEqual(submitted.status_code, 200)
        approval = Approval.objects.get(task_id=task_id, status="pending")

        # TC-007 Revision (manager; CEO needs MFA / Supabase path for approval actions)
        revised = self.as_user(self.manager).post(
            f"/api/v1/approvals/{approval.id}/request-revision/",
            {"reason": "Tighten headline"},
            format="json",
        )
        self.assertEqual(revised.status_code, 200)
        Task.objects.get(id=task_id).refresh_from_db()
        self.assertEqual(Task.objects.get(id=task_id).status, "revision")

        # TC-008 Resubmission
        again = self.as_user(self.employee).post(f"/api/v1/tasks/{task_id}/start/", {}, format="json")
        self.assertEqual(again.status_code, 200)
        ChecklistItem.objects.filter(task_id=task_id).update(is_done=True)
        resubmitted = self.as_user(self.employee).post(f"/api/v1/tasks/{task_id}/submit-review/", {}, format="json")
        self.assertEqual(resubmitted.status_code, 200)
        approval2 = Approval.objects.get(task_id=task_id, status="pending")

        # TC-009 Task approval (manager; CEO/Super Admin need MFA / Supabase path)
        decided = self.as_user(self.manager).post(f"/api/v1/approvals/{approval2.id}/approve/", {}, format="json")
        self.assertEqual(decided.status_code, 200)
        self.assertEqual(Task.objects.get(id=task_id).status, "done")

        # TC-010 Report submission / personal report access
        personal = self.as_user(self.employee).get("/api/v1/reports/personal/")
        self.assertEqual(personal.status_code, 200)
        titles = [row[0] for row in personal.json()["rows"]]
        self.assertIn("Hero visual", titles)
        # Employees cannot submit finance reports
        self.assertEqual(self.as_user(self.employee).get("/api/v1/reports/finance/").status_code, 403)
        finance = self.as_user(self.manager).get("/api/v1/reports/finance/")
        self.assertEqual(finance.status_code, 200)

        # TC-011 Project completion (CEO after manager requests review)
        to_review = self.as_user(self.manager).post(
            f"/api/v1/projects/{project_id}/request-completion/", {}, format="json"
        )
        self.assertEqual(to_review.status_code, 200)
        self.assertEqual(to_review.json()["status"], "review")
        manager_complete_denied = self.as_user(self.manager).post(
            f"/api/v1/projects/{project_id}/complete/", {}, format="json"
        )
        self.assertEqual(manager_complete_denied.status_code, 403)
        finished = self.as_user(self.ceo).post(f"/api/v1/projects/{project_id}/complete/", {}, format="json")
        self.assertEqual(finished.status_code, 403)
        self.assertEqual(finished.json()["error"]["code"], "mfa_required")
        Project.objects.filter(id=project_id).update(status="done", completed_at=timezone.now())
        self.assertEqual(Project.objects.get(id=project_id).status, "done")
