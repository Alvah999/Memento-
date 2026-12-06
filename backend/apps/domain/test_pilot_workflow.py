"""Targeted pilot path: create → CEO approve → assign → submit files → revise → report → complete."""

from datetime import timedelta
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.domain.models import (
    Approval,
    Attachment,
    Brand,
    ChecklistItem,
    Conversation,
    DeliverableSubmission,
    EmployeeProfile,
    Membership,
    Notification,
    Organization,
    Project,
    ProjectFinance,
    ProjectMember,
    Task,
    WrittenReport,
)


class PilotWorkflowTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="MEMENTO VIVERE", slug="memento")
        self.admin = self.make_user("admin@memento.mn", "super_admin")
        self.ceo = self.make_user("ceo@memento.mn", "ceo")
        self.manager = self.make_user("manager@memento.mn", "manager")
        self.employee = self.make_user("nomin@memento.mn", "employee")
        self.brand = Brand.objects.create(
            organization=self.org,
            name="Салхи",
            client_name="Салхи ХХК",
            contact_email="c@m.mn",
            primary_manager=self.manager,
            created_by=self.admin,
        )

    def make_user(self, email, role):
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

    @override_settings(MEDIA_ROOT="backend/test-media-pilot")
    def test_core_business_path_with_files_and_completion_report(self):
        today = timezone.localdate()
        created = self.as_user(self.manager).post(
            "/api/v1/projects/",
            {
                "brand_id": str(self.brand.id),
                "name": "Pilot төсөл",
                "primary_manager_id": str(self.manager.id),
                "start_date": today.isoformat(),
                "due_date": (today + timedelta(days=7)).isoformat(),
                "member_ids": [str(self.employee.id)],
                "contract_amount": "5000",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        project_id = created.json()["id"]
        self.assertEqual(created.json()["status"], "planned")
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.ceo, kind="project.pending", dedup_key__startswith=f"project.pending:{project_id}"
            ).exists()
        )
        self.assertEqual(self.as_user(self.ceo).get("/api/v1/projects/").status_code, 200)
        self.assertEqual(self.as_user(self.manager).post(f"/api/v1/projects/{project_id}/approve/", {}, format="json").status_code, 403)
        self.assertEqual(self.as_user(self.employee).post("/api/v1/projects/", {"name": "x"}, format="json").status_code, 403)
        self.assertEqual(self.as_user(self.ceo).post(
            "/api/v1/projects/",
            {
                "brand_id": str(self.brand.id),
                "name": "CEO төсөл",
                "primary_manager_id": str(self.manager.id),
                "start_date": today.isoformat(),
                "due_date": (today + timedelta(days=7)).isoformat(),
            },
            format="json",
        ).status_code, 403)

        approved = self.as_user(self.ceo).post(f"/api/v1/projects/{project_id}/approve/", {}, format="json")
        self.assertEqual(approved.status_code, 403)
        self.assertEqual(approved.json()["error"]["code"], "mfa_required")
        Project.objects.filter(id=project_id).update(
            status="in_progress", approved_at=timezone.now(), approved_by=self.ceo
        )

        task = self.as_user(self.manager).post(
            "/api/v1/tasks/",
            {
                "project_id": project_id,
                "title": "Deliverable ажил",
                "primary_assignee_id": str(self.employee.id),
                "due_date": (today + timedelta(days=3)).isoformat(),
            },
            format="json",
        )
        self.assertEqual(task.status_code, 201)
        task_id = task.json()["id"]
        ChecklistItem.objects.filter(task_id=task_id).update(is_done=True)
        ChecklistItem.objects.create(task_id=task_id, title="Done", is_done=True, required=True)

        started = self.as_user(self.employee).post(f"/api/v1/tasks/{task_id}/start/", {}, format="json")
        self.assertEqual(started.status_code, 200)

        upload = self.as_user(self.employee).post(
            "/api/v1/attachments/upload/",
            {
                "file": SimpleUploadedFile("brief.pdf", b"%PDF-pilot-v1", content_type="application/pdf"),
                "name": "brief.pdf",
                "project_id": project_id,
                "task_id": task_id,
            },
            format="multipart",
        )
        self.assertEqual(upload.status_code, 201)
        attachment_id = upload.json()["id"]

        submitted = self.as_user(self.employee).post(
            f"/api/v1/tasks/{task_id}/submit-review/",
            {"comment": "Анхны илгээлт", "attachment_ids": [attachment_id]},
            format="json",
        )
        self.assertEqual(submitted.status_code, 200)
        approval = Approval.objects.get(task_id=task_id, status="pending")
        self.assertTrue(
            DeliverableSubmission.objects.filter(task_id=task_id, approval=approval).exists()
        )
        self.assertTrue(Attachment.objects.filter(id=attachment_id, archived=False).exists())

        revised = self.as_user(self.manager).post(
            f"/api/v1/approvals/{approval.id}/request-revision/",
            {"reason": "Өнгө засна"},
            format="json",
        )
        self.assertEqual(revised.status_code, 200)

        again = self.as_user(self.employee).post(f"/api/v1/tasks/{task_id}/start/", {}, format="json")
        self.assertEqual(again.status_code, 200)
        ChecklistItem.objects.filter(task_id=task_id).update(is_done=True)
        resubmit_upload = self.as_user(self.employee).post(
            "/api/v1/attachments/upload/",
            {
                "file": SimpleUploadedFile("brief-v2.pdf", b"%PDF-pilot-v2", content_type="application/pdf"),
                "name": "brief-v2.pdf",
                "project_id": project_id,
                "task_id": task_id,
            },
            format="multipart",
        )
        self.assertEqual(resubmit_upload.status_code, 201)
        resubmitted = self.as_user(self.employee).post(
            f"/api/v1/tasks/{task_id}/submit-review/",
            {"comment": "Засварласан", "attachment_ids": [resubmit_upload.json()["id"]]},
            format="json",
        )
        self.assertEqual(resubmitted.status_code, 200)
        pending = Approval.objects.get(task_id=task_id, status="pending")
        approved_task = self.as_user(self.manager).post(
            f"/api/v1/approvals/{pending.id}/approve/", {}, format="json"
        )
        self.assertEqual(approved_task.status_code, 200)

        files = self.as_user(self.manager).get("/api/v1/attachments/")
        self.assertEqual(files.status_code, 200)
        names = {row["name"] for row in files.json()["results"]}
        self.assertIn("brief.pdf", names)
        self.assertIn("brief-v2.pdf", names)

        report = self.as_user(self.manager).post(
            "/api/v1/written-reports/",
            {
                "kind": "project_completion",
                "title": "Pilot completion report",
                "body_html": "<p>Төслийн үр дүн, хүргэлт, санхүүгийн товч.</p>",
                "project_id": project_id,
            },
            format="json",
        )
        self.assertEqual(report.status_code, 201)
        report_id = report.json()["id"]
        submitted_report = self.as_user(self.manager).post(
            f"/api/v1/written-reports/{report_id}/submit/", {}, format="json"
        )
        self.assertEqual(submitted_report.status_code, 200)
        self.assertEqual(Project.objects.get(id=project_id).status, "review")

        # CEO/Super Admin decide requires AAL2 on SoR; Django sessions have no AAL.
        decided = self.as_user(self.ceo).post(
            f"/api/v1/written-reports/{report_id}/decide/",
            {"action": "approve"},
            format="json",
        )
        self.assertEqual(decided.status_code, 403)
        self.assertEqual(decided.json()["error"]["code"], "mfa_required")
        finished = self.as_user(self.ceo).post(f"/api/v1/projects/{project_id}/complete/", {}, format="json")
        self.assertEqual(finished.status_code, 403)
        self.assertEqual(finished.json()["error"]["code"], "mfa_required")
        Project.objects.filter(id=project_id).update(status="done", completed_at=timezone.now())
        project = Project.objects.get(id=project_id)
        self.assertEqual(project.status, "done")
        self.assertIsNotNone(project.completed_at)
        self.assertEqual(WrittenReport.objects.get(id=report_id).status, "submitted")

    def test_manager_cannot_complete_without_ceo_gate(self):
        today = timezone.localdate()
        project = Project.objects.create(
            organization=self.org,
            brand=self.brand,
            name="Хяналт",
            status="review",
            start_date=today,
            due_date=today + timedelta(days=2),
            primary_manager=self.manager,
            created_by=self.manager,
        )
        Conversation.objects.create(project=project)
        ProjectMember.objects.create(project=project, user=self.manager, project_role="manager")
        ProjectFinance.objects.create(project=project, contract_amount=Decimal("0"))
        denied = self.as_user(self.manager).post(f"/api/v1/projects/{project.id}/complete/", {}, format="json")
        self.assertEqual(denied.status_code, 403)
        ok = self.as_user(self.ceo).post(f"/api/v1/projects/{project.id}/complete/", {}, format="json")
        self.assertEqual(ok.status_code, 403)
        self.assertEqual(ok.json()["error"]["code"], "mfa_required")
