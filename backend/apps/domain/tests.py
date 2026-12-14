from datetime import timedelta
from decimal import Decimal
from tempfile import TemporaryDirectory
from uuid import uuid4

from django.contrib.auth.hashers import identify_hasher
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import LoginAttempt, User
from apps.domain.models import (
    Approval,
    Attachment,
    AuditLog,
    Brand,
    BrandMember,
    ChecklistItem,
    ClientBrand,
    Conversation,
    EmployeeProfile,
    FileBlob,
    LedgerEntry,
    Membership,
    Message,
    Notification,
    Organization,
    Project,
    ProjectFinance,
    ProjectMember,
    Task,
    WrittenReport,
    WrittenReportAttachment,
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

    def anonymous(self):
        client = APIClient()
        client.get("/api/v1/auth/csrf/")
        client.credentials(HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        return client

    def test_private_chat_requires_participation_and_brand_access(self):
        employee = self.as_user(self.employee)
        manager = self.as_user(self.manager)
        admin = self.as_user(self.admin)
        payload = {"kind": "direct", "brand_id": str(self.brand.id), "participant_ids": [str(self.manager.id)]}
        created = employee.post("/api/v1/chats/", payload, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        chat_id = created.json()["id"]
        reversed_pair = {**payload, "participant_ids": [str(self.employee.id)]}
        reverse = manager.post("/api/v1/chats/", reversed_pair, format="json")
        self.assertEqual(reverse.status_code, 200, reverse.data)
        self.assertEqual(reverse.json()["id"], chat_id)
        participants = f"/api/v1/chats/{chat_id}/participants/"
        thread = f"/api/v1/chats/{chat_id}/messages/"
        self.assertEqual(manager.get(participants).status_code, 200)
        self.assertEqual(admin.get(participants).status_code, 404)
        self.assertEqual(admin.get(thread).status_code, 404)
        self.assertNotIn(chat_id, [row["id"] for row in admin.get("/api/v1/chats/").json()["results"]])
        self.assertEqual(self.as_user(self.client).get(thread).status_code, 403)
        cross_brand = self.make_user("outside-brand@memento.mn", "employee")
        self.assertEqual(employee.post("/api/v1/chats/", {
            **payload, "participant_ids": [str(cross_brand.id)],
        }, format="json").status_code, 404)
        ProjectMember.objects.filter(project=self.project, user=self.employee).delete()
        self.assertEqual(employee.get(thread).status_code, 404)

    def test_group_membership_revocation(self):
        manager = self.as_user(self.manager)
        employee = self.as_user(self.employee)
        created = manager.post("/api/v1/chats/", {
            "kind": "group", "title": "Design", "brand_id": str(self.brand.id),
            "participant_ids": [str(self.employee.id)],
        }, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        base = f"/api/v1/chats/{created.json()['id']}"
        participants = f"{base}/participants/"
        self.assertEqual(employee.get(participants).status_code, 200)
        self.assertEqual(employee.put(participants, {"participant_ids": []}, format="json").status_code, 403)
        self.assertEqual(manager.put(participants, {"participant_ids": []}, format="json").status_code, 200)
        self.assertEqual(employee.get(participants).status_code, 404)
        self.assertEqual(employee.get(f"{base}/messages/").status_code, 404)
        self.assertEqual(employee.post(f"{base}/read/", format="json").status_code, 404)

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

    def test_submit_review_rejects_foreign_brand_attachment(self):
        other_brand = Brand.objects.create(
            organization=self.org, name="Бусад", client_name="Бусад ХХК", contact_email="o@m.mn",
            primary_manager=self.admin, created_by=self.admin,
        )
        foreign = Attachment.objects.create(
            organization=self.org, brand=other_brand, name="Гадаад", kind="link",
            external_url="https://example.com/foreign", uploaded_by=self.admin,
        )
        self.task.checklist.update(is_done=True)
        response = self.as_user(self.employee).post(
            f"/api/v1/tasks/{self.task.id}/submit-review/",
            {"attachment_ids": [str(foreign.id)]},
            format="json",
        )
        self.assertIn(response.status_code, (403, 404))
        self.assertFalse(foreign.project_id)
        foreign.refresh_from_db()
        self.assertIsNone(foreign.project_id)
        self.assertIsNone(foreign.task_id)

    def test_chat_rejects_cross_brand_null_project_rehome(self):
        other_brand = Brand.objects.create(
            organization=self.org, name="Нөгөө", client_name="Нөгөө ХХК", contact_email="n@m.mn",
            primary_manager=self.manager, created_by=self.admin,
        )
        BrandMember.objects.create(brand=other_brand, user=self.manager)
        orphan = Attachment.objects.create(
            organization=self.org, brand=other_brand, name="Орфан", kind="link",
            external_url="https://example.com/orphan", uploaded_by=self.manager,
        )
        conversation = Conversation.objects.get(project=self.project)
        response = self.as_user(self.manager).post(
            f"/api/v1/chats/{conversation.id}/messages/",
            {"body": "файл", "attachment_ids": [str(orphan.id)]},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        orphan.refresh_from_db()
        self.assertIsNone(orphan.project_id)
        self.assertEqual(orphan.brand_id, other_brand.id)

    def test_archived_attachment_not_downloadable(self):
        removed = self.as_user(self.manager).delete(f"/api/v1/attachments/{self.private.id}/")
        self.assertEqual(removed.status_code, 200)
        self.private.refresh_from_db()
        self.assertTrue(self.private.archived)
        downloaded = self.as_user(self.manager).get(f"/api/v1/attachments/{self.private.id}/download/")
        self.assertEqual(downloaded.status_code, 404)

    def test_chat_hides_archived_attachment_links(self):
        conversation = Conversation.objects.get(project=self.project)
        linked = self.as_user(self.manager).post(
            f"/api/v1/chats/{conversation.id}/messages/",
            {"body": "файл", "attachment_ids": [str(self.private.id)]},
            format="json",
        )
        self.assertEqual(linked.status_code, 201)
        removed = self.as_user(self.manager).delete(f"/api/v1/attachments/{self.private.id}/")
        self.assertEqual(removed.status_code, 200)
        listed = self.as_user(self.manager).get(f"/api/v1/chats/{conversation.id}/messages/")
        self.assertEqual(listed.status_code, 200)
        messages = listed.json()["messages"]
        self.assertTrue(messages)
        self.assertEqual(messages[-1]["attachments"], [])

    def test_completion_submit_rolls_back_when_open_tasks(self):
        report = WrittenReport.objects.create(
            organization=self.org,
            kind="project_completion",
            project=self.project,
            title="Дуусгах тайлан",
            body_html="<p>Энэ бол хангалттай урт тайлангийн бие юм.</p>",
            status="draft",
            author=self.manager,
        )
        response = self.as_user(self.manager).post(f"/api/v1/written-reports/{report.id}/submit/", {}, format="json")
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "open_tasks")
        report.refresh_from_db()
        self.assertEqual(report.status, "draft")
        self.project.refresh_from_db()
        self.assertEqual(self.project.status, "in_progress")

    def test_report_rejects_cross_brand_evidence_link(self):
        other_brand = Brand.objects.create(
            organization=self.org, name="Нөгөө", client_name="Нөгөө ХХК", contact_email="n@m.mn",
            primary_manager=self.manager, created_by=self.admin,
        )
        BrandMember.objects.create(brand=other_brand, user=self.manager)
        foreign = Attachment.objects.create(
            organization=self.org, brand=other_brand, name="Гадаад нотлох", kind="link",
            external_url="https://example.com/evidence", uploaded_by=self.manager,
        )
        report = WrittenReport.objects.create(
            organization=self.org,
            kind="project_completion",
            project=self.project,
            title="Нотлох тайлан",
            body_html="<p>Энэ бол хангалттай урт тайлангийн бие юм.</p>",
            status="draft",
            author=self.manager,
        )
        response = self.as_user(self.manager).post(
            f"/api/v1/written-reports/{report.id}/attachments/",
            {"attachment_id": str(foreign.id)},
            format="json",
        )
        self.assertEqual(response.status_code, 403)
        self.assertFalse(WrittenReportAttachment.objects.filter(report=report, attachment=foreign).exists())
        foreign.refresh_from_db()
        self.assertIsNone(foreign.project_id)
        self.assertEqual(foreign.brand_id, other_brand.id)

    def test_manager_cannot_see_unscoped_work_report_from_multi_brand_author(self):
        other_manager = self.make_user("mgr2@memento.mn", "manager")
        other_brand = Brand.objects.create(
            organization=self.org, name="Нөгөө", client_name="Нөгөө ХХК", contact_email="n@m.mn",
            primary_manager=other_manager, created_by=self.admin,
        )
        BrandMember.objects.create(brand=other_brand, user=other_manager)
        BrandMember.objects.create(brand=self.brand, user=self.employee)
        BrandMember.objects.create(brand=other_brand, user=self.employee)
        report = WrittenReport.objects.create(
            organization=self.org,
            kind="work",
            project=None,
            title="Олон брэндийн ажил",
            body_html="<p>Энэ бол хангалттай урт тайлангийн бие юм.</p>",
            status="submitted",
            author=self.employee,
        )
        listed = self.as_user(other_manager).get("/api/v1/written-reports/?scope=inbox")
        self.assertEqual(listed.status_code, 200)
        ids = {row["id"] for row in listed.json()["results"]}
        self.assertNotIn(str(report.id), ids)
        detail = self.as_user(other_manager).get(f"/api/v1/written-reports/{report.id}/")
        self.assertEqual(detail.status_code, 404)

    def test_archive_blocked_while_receivable(self):
        self.project.status = "done"
        self.project.save()
        Task.objects.filter(project=self.project).update(status="done")
        response = self.as_user(self.admin).post(f"/api/v1/projects/{self.project.id}/archive/", {}, format="json")
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "receivable")
        self.assertFalse(Project.objects.get(id=self.project.id).archived)

    def test_second_submit_does_not_duplicate_approval(self):
        self.task.checklist.update(is_done=True)
        employee = self.as_user(self.employee)
        first = employee.post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        second = employee.post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 422)
        self.assertEqual(Approval.objects.filter(task=self.task, status="pending").count(), 1)
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Approval.objects.create(task=self.task, requested_by=self.employee, status="pending")

    def test_stale_revision_does_not_reopen_done_task(self):
        self.task.checklist.update(is_done=True)
        employee = self.as_user(self.employee)
        employee.post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        approval = Approval.objects.get(task=self.task, status="pending")
        extra = Approval.objects.create(task=self.task, requested_by=self.employee, status="approved")
        approved = self.as_user(self.manager).post(f"/api/v1/approvals/{approval.id}/approve/", {}, format="json")
        self.assertEqual(approved.status_code, 200)
        extra.status = "pending"
        extra.save(update_fields=["status"])
        revised = self.as_user(self.manager).post(
            f"/api/v1/approvals/{extra.id}/request-revision/",
            {"reason": "Дахин"},
            format="json",
        )
        self.assertEqual(revised.status_code, 409)
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, "done")

    def test_upload_blocks_real_filename(self):
        upload = SimpleUploadedFile("payload.exe", b"MZ", content_type="application/octet-stream")
        response = self.as_user(self.manager).post(
            "/api/v1/attachments/upload/",
            {"file": upload, "name": "notes.pdf"},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Attachment.objects.filter(name="notes.pdf").exists())

    def test_file_download_and_client_file(self):
        upload = SimpleUploadedFile("look.txt", b"hello memento", content_type="text/plain")
        created = self.as_user(self.manager).post(
            "/api/v1/attachments/upload/",
            {"file": upload, "name": "Look notes"},
            format="multipart",
        )
        self.assertEqual(created.status_code, 201)
        attachment_id = created.json()["id"]
        listed = self.as_user(self.manager).get("/api/v1/attachments/")
        self.assertTrue(any(row["id"] == attachment_id for row in listed.json()["results"]))
        downloaded = self.as_user(self.manager).get(f"/api/v1/attachments/{attachment_id}/download/")
        self.assertEqual(downloaded.status_code, 200)
        self.assertIn(b"hello memento", b"".join(downloaded.streaming_content))
        shared = Attachment.objects.get(id=attachment_id)
        shared.shared_with.add(self.client)
        portal = self.as_user(self.client).get("/api/v1/client-portal/summary/")
        material = next(row for row in portal.json()["materials"] if row["id"] == attachment_id)
        self.assertEqual(material["kind"], "file")
        client_file = self.as_user(self.client).get(f"/api/v1/attachments/{attachment_id}/download/")
        self.assertEqual(client_file.status_code, 200)

    def test_new_project_can_assign_employee(self):
        today = timezone.localdate()
        created = self.as_user(self.manager).post(
            "/api/v1/projects/",
            {
                "brand_id": str(self.brand.id),
                "name": "Шинэ төсөл",
                "primary_manager_id": str(self.manager.id),
                "start_date": today.isoformat(),
                "due_date": (today + timedelta(days=7)).isoformat(),
                "member_ids": [str(self.employee.id)],
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        project_id = created.json()["id"]
        self.assertTrue(any(row["id"] == str(self.employee.id) for row in created.json()["members"]))
        task = self.as_user(self.manager).post(
            "/api/v1/tasks/",
            {
                "project_id": project_id,
                "title": "Эхний ажил",
                "primary_assignee_id": str(self.employee.id),
                "due_date": (today + timedelta(days=3)).isoformat(),
            },
            format="json",
        )
        self.assertEqual(task.status_code, 201)

    def test_project_intake_rolls_back_invalid_hierarchy_and_replays_once(self):
        today = timezone.localdate()
        manager = self.as_user(self.manager)
        root = {"key": "root", "title": "Root task", "assignee_id": str(self.employee.id), "due_date": today.isoformat()}
        child = {**root, "key": "child", "title": "Subtask", "parent_key": "root"}
        payload = {
            "request_id": str(uuid4()), "brand_id": str(self.brand.id), "name": "Atomic intake",
            "primary_manager_id": str(self.manager.id), "start_date": today.isoformat(), "due_date": today.isoformat(),
        }
        invalid = manager.post("/api/v1/projects/", {**payload, "tasks": [root, {**child, "parent_key": "missing"}]}, format="json")
        self.assertEqual(invalid.status_code, 400)
        self.assertFalse(Project.objects.filter(id=payload["request_id"]).exists())
        valid = {**payload, "tasks": [root, child]}
        first = manager.post("/api/v1/projects/", valid, format="json")
        second = manager.post("/api/v1/projects/", valid, format="json")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(first.json()["id"], second.json()["id"])
        tasks = Task.objects.filter(project_id=first.json()["id"])
        self.assertEqual(tasks.count(), 2)
        self.assertTrue(tasks.filter(parent__title="Root task", primary_assignee=self.employee).exists())
        changed = manager.post("/api/v1/projects/", {**valid, "name": "Different"}, format="json")
        self.assertEqual(changed.status_code, 409)

    def test_project_intake_draft_scope_and_task_tree_conflict(self):
        manager = self.as_user(self.manager)
        employee = self.as_user(self.employee)
        draft_url = "/api/v1/projects/draft/"
        payload = {"payload": {"name": "Private draft"}, "version": 0}
        self.assertEqual(manager.post(draft_url, payload, format="json").json(), {"version": 1})
        self.assertEqual(manager.get(draft_url).json()["draft"]["payload"], payload["payload"])
        self.assertEqual(manager.post(draft_url, payload, format="json").status_code, 409)
        self.assertEqual(employee.get(draft_url).status_code, 403)
        child = Task.objects.create(
            project=self.project, parent=self.task, title="Saved child", due_date=self.task.due_date,
            primary_assignee=self.employee, created_by=self.manager,
        )
        move = {"parent_id": None, "before_id": str(self.task.id), "previous_parent": str(self.task.id), "previous_order": 0}
        url = f"/api/v1/tasks/{child.id}/tree/"
        self.assertEqual(employee.post(url, move, format="json").status_code, 403)
        self.assertEqual(manager.post(url, move, format="json").status_code, 200)
        child.refresh_from_db()
        self.assertIsNone(child.parent_id)
        self.assertEqual(manager.post(url, move, format="json").status_code, 409)

    def test_subtask_uses_the_parent_project_and_member_permissions(self):
        other_project = Project.objects.create(
            organization=self.org, brand=self.brand, name="Another project",
            start_date=self.project.start_date, due_date=self.project.due_date,
            primary_manager=self.manager, created_by=self.manager,
        )
        other_parent = Task.objects.create(
            project=other_project, title="Another parent", created_by=self.manager,
            due_date=self.task.due_date, primary_assignee=self.employee,
        )
        payload = {
            "project_id": str(self.project.id),
            "parent_id": str(self.task.id),
            "title": "Child task",
            "primary_assignee_id": str(self.employee.id),
            "due_date": self.task.due_date.isoformat(),
        }
        manager = self.as_user(self.manager)
        result = manager.post("/api/v1/tasks/", payload, format="json")
        self.assertEqual(result.status_code, 201)
        self.assertTrue(Task.objects.filter(id=result.json()["id"], parent=self.task, primary_assignee=self.employee).exists())
        foreign = manager.post("/api/v1/tasks/", {**payload, "parent_id": str(other_parent.id)}, format="json")
        self.assertEqual(foreign.status_code, 400)
        denied = self.as_user(self.employee).post("/api/v1/tasks/", payload, format="json")
        self.assertEqual(denied.status_code, 403)

    def test_manager_project_member_add_remove_and_reassign(self):
        BrandMember.objects.get_or_create(brand=self.brand, user=self.manager)
        BrandMember.objects.get_or_create(brand=self.brand, user=self.employee)
        hire = self.make_user("hire@memento.mn", "employee")
        BrandMember.objects.create(brand=self.brand, user=hire)
        other_manager = self.make_user("mgr-xbrand@memento.mn", "manager")
        other_brand = Brand.objects.create(
            organization=self.org,
            name="Гадуур брэнд",
            client_name="Гадуур ХХК",
            contact_email="x@m.mn",
            primary_manager=other_manager,
            created_by=self.admin,
        )
        BrandMember.objects.create(brand=other_brand, user=other_manager)
        outsider = self.make_user("outsider@memento.mn", "employee")
        BrandMember.objects.create(brand=other_brand, user=outsider)

        eligible = self.as_user(self.manager).get(f"/api/v1/projects/{self.project.id}/eligible-members/")
        self.assertEqual(eligible.status_code, 200)
        eligible_ids = {row["id"] for row in eligible.json()["people"]}
        self.assertIn(str(hire.id), eligible_ids)
        self.assertNotIn(str(self.employee.id), eligible_ids)  # already a member
        self.assertNotIn(str(outsider.id), eligible_ids)

        denied = self.as_user(self.manager).post(
            f"/api/v1/projects/{self.project.id}/members/",
            {"user_id": str(outsider.id)},
            format="json",
        )
        self.assertEqual(denied.status_code, 403)

        added = self.as_user(self.manager).post(
            f"/api/v1/projects/{self.project.id}/members/",
            {"user_id": str(hire.id)},
            format="json",
        )
        self.assertEqual(added.status_code, 200)
        self.assertTrue(any(row["id"] == str(hire.id) for row in added.json()["members"]))
        self.assertTrue(
            Notification.objects.filter(
                recipient=hire, dedup_key=f"project_member:{self.project.id}:{hire.id}"
            ).exists()
        )

        reassigned = self.as_user(self.manager).patch(
            f"/api/v1/tasks/{self.task.id}/",
            {"primary_assignee_id": str(hire.id)},
            format="json",
        )
        self.assertEqual(reassigned.status_code, 200)
        self.assertEqual(reassigned.json()["assignee"]["id"], str(hire.id))

        removed = self.as_user(self.manager).delete(
            f"/api/v1/projects/{self.project.id}/members/{hire.id}/",
        )
        self.assertEqual(removed.status_code, 200)
        self.assertFalse(any(row["id"] == str(hire.id) for row in removed.json()["members"]))

    def test_audit_returns_newest_first(self):
        base = timezone.now()
        for index in range(101):
            row = AuditLog.objects.create(
                organization=self.org,
                actor=self.admin,
                action="test",
                entity_type="note",
                message=f"row-{index}",
            )
            AuditLog.objects.filter(pk=row.pk).update(created_at=base + timedelta(seconds=index))
        response = self.as_user(self.admin).get("/api/v1/settings/audit-logs/")
        self.assertEqual(response.status_code, 200)
        messages = [row["message"] for row in response.json()["results"]]
        self.assertEqual(messages[0], "row-100")
        self.assertNotIn("row-0", messages)
        self.assertEqual(len(messages), 100)

    def test_repeat_payment_key_does_not_double(self):
        client = self.as_user(self.manager)
        payload = {"amount": "100000", "date": timezone.localdate().isoformat()}
        first = client.post(f"/api/v1/finance/projects/{self.project.id}/payments/", payload, format="json", HTTP_IDEMPOTENCY_KEY="pay-1")
        second = client.post(f"/api/v1/finance/projects/{self.project.id}/payments/", payload, format="json", HTTP_IDEMPOTENCY_KEY="pay-1")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(LedgerEntry.objects.filter(project=self.project, kind="payment", idempotency_key="pay-1").count(), 1)
        summary = client.get("/api/v1/finance/summary/")
        self.assertEqual(summary.json()["projects"][0]["received"], "700000")

    def test_html_upload_blocked_and_media_is_private(self):
        upload = SimpleUploadedFile("page.html", b"<script>1</script>", content_type="text/html")
        response = self.as_user(self.manager).post(
            "/api/v1/attachments/upload/",
            {"file": upload, "name": "notes.pdf"},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.as_user(self.employee).get("/media/attachments/page.html").status_code, 404)

    def test_share_requires_brand_client(self):
        other = self.make_user("other-client@memento.mn", "client")
        denied = self.as_user(self.manager).post(
            f"/api/v1/attachments/{self.shared.id}/share/",
            {"user_id": str(other.id)},
            format="json",
        )
        self.assertEqual(denied.status_code, 422)
        allowed = self.as_user(self.manager).post(
            f"/api/v1/attachments/{self.private.id}/share/",
            {"user_id": str(self.client.id)},
            format="json",
        )
        self.assertEqual(allowed.status_code, 200)
        visible = self.as_user(self.client).get("/api/v1/client-portal/summary/")
        names = [row["name"] for row in visible.json()["materials"]]
        self.assertIn("Бриф", names)
        self.assertNotIn("Lookbook", [row["name"] for row in self.as_user(other).get("/api/v1/client-portal/summary/").json()["materials"]])

    def test_employee_sees_only_member_work_and_no_clients(self):
        other_brand = Brand.objects.create(
            organization=self.org, name="Нууц", client_name="Нууц ХХК", contact_email="secret@m.mn",
            primary_manager=self.admin, created_by=self.admin,
        )
        today = timezone.localdate()
        Project.objects.create(
            organization=self.org, brand=other_brand, name="Нууц төсөл", status="in_progress",
            start_date=today, due_date=today + timedelta(days=3),
            primary_manager=self.admin, created_by=self.admin,
        )
        employee = self.as_user(self.employee)
        projects = [row["name"] for row in employee.get("/api/v1/projects/").json()["results"]]
        brands = [row["name"] for row in employee.get("/api/v1/brands/").json()["results"]]
        self.assertIn("Хавар", projects)
        self.assertNotIn("Нууц төсөл", projects)
        self.assertNotIn("Нууц", brands)
        self.assertEqual(employee.get("/api/v1/directory/").json()["clients"], [])

    def test_passwords_use_argon2_and_lockout_blocks_the_sixth_try(self):
        self.assertEqual(identify_hasher(self.admin.password).algorithm, "argon2")
        client = self.anonymous()
        for _ in range(5):
            failed = client.post("/api/v1/auth/login/", {"email": "admin@memento.mn", "password": "wrong-password"}, format="json")
            self.assertEqual(failed.status_code, 401)
        locked = client.post("/api/v1/auth/login/", {"email": "admin@memento.mn", "password": "MementoDemo12"}, format="json")
        self.assertEqual(locked.status_code, 429)
        self.assertEqual(LoginAttempt.objects.filter(email="admin@memento.mn", success=False).count(), 5)

    def test_csrf_blocks_login_without_a_token(self):
        client = Client(enforce_csrf_checks=True)
        blocked = client.post(
            "/api/v1/auth/login/",
            data={"email": "admin@memento.mn", "password": "MementoDemo12"},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 403)
        client.get("/api/v1/auth/csrf/")
        token = client.cookies["csrftoken"].value
        allowed = client.post(
            "/api/v1/auth/login/",
            data={"email": "admin@memento.mn", "password": "MementoDemo12"},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(allowed.status_code, 200)
        self.assertEqual(allowed.json()["role"], "super_admin")

    def test_registration_approval_assigns_role_and_logout_ends_the_session(self):
        guest = self.anonymous()
        created = guest.post(
            "/api/v1/auth/register/",
            {
                "email": "new.hire@memento.mn",
                "password": "River-Stone-44",
                "password_confirm": "River-Stone-44",
                "first_name": "Шинэ",
                "last_name": "Ажилтан",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        pending = guest.post("/api/v1/auth/login/", {"email": "new.hire@memento.mn", "password": "River-Stone-44"}, format="json")
        self.assertEqual(pending.status_code, 403)
        queue = self.as_user(self.admin).get("/api/v1/settings/registration-requests/").json()["results"]
        request_id = next(row["id"] for row in queue if row["email"] == "new.hire@memento.mn")
        approved = self.as_user(self.admin).post(
            f"/api/v1/settings/registration-requests/{request_id}/approve/",
            {"role": "employee"},
            format="json",
        )
        # Parity with rpc_registration_decide MFA gate — Django cookie sessions have no AAL.
        self.assertEqual(approved.status_code, 403)
        self.assertEqual(approved.json()["error"]["code"], "mfa_required")
        hire = User.objects.get(email="new.hire@memento.mn")
        from apps.domain.models import RegistrationRequest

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
        session = self.anonymous()
        signed = session.post(
            "/api/v1/auth/login/",
            {"email": "new.hire@memento.mn", "password": "River-Stone-44"},
            format="json",
        )
        self.assertEqual(signed.status_code, 200)
        self.assertEqual(signed.json()["role"], "employee")
        self.assertEqual(session.get("/api/v1/auth/me/").status_code, 200)
        self.assertEqual(session.post("/api/v1/auth/logout/").status_code, 200)
        self.assertIn(session.get("/api/v1/auth/me/").status_code, (401, 403))
        session.post(
            "/api/v1/auth/login/",
            {"email": "new.hire@memento.mn", "password": "River-Stone-44"},
            format="json",
        )
        store = session.session
        store.set_expiry(timezone.now() - timedelta(minutes=1))
        store.save()
        self.assertIn(session.get("/api/v1/auth/me/").status_code, (401, 403))

    def test_anonymous_and_client_cannot_open_staff_or_private_files(self):
        anonymous = APIClient()
        self.assertIn(anonymous.get("/api/v1/projects/").status_code, (401, 403))
        self.assertIn(anonymous.get(f"/api/v1/attachments/{self.private.id}/download/").status_code, (401, 403))
        client = self.as_user(self.client)
        self.assertEqual(client.get("/api/v1/projects/").status_code, 403)
        self.assertEqual(client.get("/api/v1/chats/").status_code, 403)
        self.assertEqual(client.get(f"/api/v1/attachments/{self.private.id}/download/").status_code, 404)
        self.assertEqual(client.get(f"/api/v1/projects/{self.project.id}/").status_code, 403)

    def test_brand_detail_hides_projects_the_employee_is_not_on(self):
        today = timezone.localdate()
        Project.objects.create(
            organization=self.org, brand=self.brand, name="Нууц дотор", status="planned",
            start_date=today, due_date=today + timedelta(days=4),
            primary_manager=self.manager, created_by=self.admin,
        )
        detail = self.as_user(self.employee).get(f"/api/v1/brands/{self.brand.id}/")
        self.assertEqual(detail.status_code, 200)
        names = [row["name"] for row in detail.json()["projects"]]
        self.assertEqual(names, ["Хавар"])
        self.assertEqual(detail.json()["project_count"], 1)

    def test_project_lifecycle_and_archive_rules(self):
        today = timezone.localdate()
        ceo = self.make_user("ceo@memento.mn", "ceo")
        created = self.as_user(self.manager).post(
            "/api/v1/projects/",
            {
                "brand_id": str(self.brand.id),
                "name": "Амьдралын мөчлөг",
                "primary_manager_id": str(self.manager.id),
                "start_date": today.isoformat(),
                "due_date": (today + timedelta(days=5)).isoformat(),
                "member_ids": [str(self.employee.id)],
                "contract_amount": "1000",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        project_id = created.json()["id"]
        self.assertEqual(created.json()["status"], "planned")
        manager_cannot_approve = self.as_user(self.manager).post(f"/api/v1/projects/{project_id}/approve/", {}, format="json")
        self.assertEqual(manager_cannot_approve.status_code, 403)
        early = self.as_user(ceo).post(f"/api/v1/projects/{project_id}/complete/", {}, format="json")
        self.assertEqual(early.status_code, 422)
        started = self.as_user(ceo).post(f"/api/v1/projects/{project_id}/approve/", {}, format="json")
        self.assertEqual(started.status_code, 200)
        self.assertEqual(started.json()["status"], "in_progress")
        task = self.as_user(self.manager).post(
            "/api/v1/tasks/",
            {"project_id": project_id, "title": "Нэг ажил", "primary_assignee_id": str(self.employee.id), "due_date": (today + timedelta(days=2)).isoformat()},
            format="json",
        )
        self.assertEqual(task.status_code, 201)
        blocked = self.as_user(self.manager).post(f"/api/v1/projects/{project_id}/request-completion/", {}, format="json")
        self.assertEqual(blocked.status_code, 422)
        Task.objects.filter(id=task.json()["id"]).update(status="done")
        Approval.objects.create(task_id=task.json()["id"], requested_by=self.employee, status="pending")
        pending = self.as_user(self.manager).post(f"/api/v1/projects/{project_id}/request-completion/", {}, format="json")
        self.assertEqual(pending.status_code, 422)
        Approval.objects.filter(task_id=task.json()["id"]).update(status="approved")
        requested = self.as_user(self.manager).post(f"/api/v1/projects/{project_id}/request-completion/", {}, format="json")
        self.assertEqual(requested.status_code, 200)
        self.assertEqual(requested.json()["status"], "review")
        finished = self.as_user(ceo).post(f"/api/v1/projects/{project_id}/complete/", {}, format="json")
        self.assertEqual(finished.status_code, 200)
        self.assertEqual(finished.json()["status"], "done")
        manager_archive = self.as_user(self.manager).post(f"/api/v1/projects/{project_id}/archive/", {}, format="json")
        self.assertEqual(manager_archive.status_code, 403)
        owed = self.as_user(self.admin).post(f"/api/v1/projects/{project_id}/archive/", {}, format="json")
        self.assertEqual(owed.status_code, 422)
        self.assertEqual(owed.json()["error"]["code"], "receivable")
        paid = self.as_user(self.manager).post(
            f"/api/v1/finance/projects/{project_id}/payments/",
            {"amount": "1000", "date": today.isoformat()},
            format="json",
        )
        self.assertEqual(paid.status_code, 201)
        self.assertEqual(paid.json()["receivable"], "0")
        self.assertEqual(paid.json()["profit"], "1000")
        archived = self.as_user(self.admin).post(f"/api/v1/projects/{project_id}/archive/", {}, format="json")
        self.assertEqual(archived.status_code, 200)
        self.assertTrue(Project.objects.get(id=project_id).archived)

    def test_employee_cannot_change_status_and_revision_can_be_resubmitted(self):
        denied = self.as_user(self.employee).patch(f"/api/v1/tasks/{self.task.id}/", {"status": "done", "title": "Өөрчлөв"}, format="json")
        self.assertEqual(denied.status_code, 403)
        self.task.refresh_from_db()
        self.assertEqual(self.task.status, "in_progress")
        self.task.checklist.update(is_done=True)
        child = Task.objects.create(
            project=self.project, parent=self.task, title="Дэд", status="todo", due_date=self.task.due_date,
            primary_assignee=self.employee, created_by=self.manager,
        )
        blocked = self.as_user(self.employee).post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        self.assertEqual(blocked.status_code, 422)
        self.as_user(self.employee).post(f"/api/v1/tasks/{child.id}/start/", {}, format="json")
        submitted = self.as_user(self.employee).post(f"/api/v1/tasks/{child.id}/submit-review/", {}, format="json")
        self.assertEqual(submitted.status_code, 200)
        approval = Approval.objects.get(task=child, status="pending")
        self.as_user(self.manager).post(f"/api/v1/approvals/{approval.id}/approve/", {}, format="json")
        parent = self.as_user(self.employee).post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        self.assertEqual(parent.status_code, 200)
        parent_approval = Approval.objects.get(task=self.task, status="pending")
        revised = self.as_user(self.manager).post(
            f"/api/v1/approvals/{parent_approval.id}/request-revision/",
            {"reason": "Дахиад"},
            format="json",
        )
        self.assertEqual(revised.status_code, 200)
        self.assertTrue(Notification.objects.filter(recipient=self.employee, kind="approval").exists())
        again = self.as_user(self.employee).post(f"/api/v1/tasks/{self.task.id}/start/", {}, format="json")
        self.assertEqual(again.status_code, 200)
        resubmitted = self.as_user(self.employee).post(f"/api/v1/tasks/{self.task.id}/submit-review/", {}, format="json")
        self.assertEqual(resubmitted.status_code, 200)
        self.assertEqual(Approval.objects.filter(task=self.task, status="pending").count(), 1)

    def test_chat_unread_follows_project_membership(self):
        outsider = self.make_user("outsider@memento.mn", "employee")
        sent = self.as_user(self.manager).post(f"/api/v1/chats/{self.project.conversation.id}/messages/", {"body": "Сайн уу"}, format="json")
        self.assertEqual(sent.status_code, 201)
        inbox = self.as_user(self.employee).get("/api/v1/chats/")
        row = next(item for item in inbox.json()["results"] if item["id"] == str(self.project.conversation.id))
        self.assertEqual(row["unread"], 1)
        self.assertEqual(self.as_user(outsider).get(f"/api/v1/chats/{self.project.conversation.id}/messages/").status_code, 404)
        self.as_user(self.employee).post(f"/api/v1/chats/{self.project.conversation.id}/read/", {}, format="json")
        cleared = self.as_user(self.employee).get("/api/v1/chats/")
        row = next(item for item in cleared.json()["results"] if item["id"] == str(self.project.conversation.id))
        self.assertEqual(row["unread"], 0)
        self.assertEqual(Message.objects.filter(conversation=self.project.conversation).count(), 1)

    def test_notification_unread_counts_past_the_page(self):
        now = timezone.now()
        old = Notification.objects.create(recipient=self.employee, kind="assignment", message="хуучин", dedup_key="old")
        Notification.objects.filter(pk=old.pk).update(created_at=now - timedelta(days=2))
        for index in range(50):
            Notification.objects.create(recipient=self.employee, kind="chat", message=f"шинэ {index}", read_at=now)
        payload = self.as_user(self.employee).get("/api/v1/notifications/")
        self.assertEqual(payload.status_code, 200)
        self.assertEqual(payload.json()["unread"], 1)
        self.assertEqual(len(payload.json()["results"]), 50)

    def test_personal_report_is_only_the_callers_work(self):
        Task.objects.create(
            project=self.project, title="Менежерийнх", status="todo", due_date=timezone.localdate(),
            primary_assignee=self.manager, created_by=self.manager,
        )
        personal = self.as_user(self.employee).get("/api/v1/reports/personal/")
        self.assertEqual(personal.status_code, 200)
        titles = [row[0] for row in personal.json()["rows"]]
        self.assertIn("Visual", titles)
        self.assertNotIn("Менежерийнх", titles)
        self.assertEqual(self.as_user(self.employee).get("/api/v1/reports/finance/").status_code, 403)
        hidden = Brand.objects.create(
            organization=self.org, name="Нууц", client_name="Нууц ХХК", contact_email="secret@m.mn",
            primary_manager=self.admin, created_by=self.admin,
        )
        brands = self.as_user(self.manager).get("/api/v1/reports/brands/")
        names = [row[0] for row in brands.json()["rows"]]
        self.assertIn("Салхи", names)
        self.assertNotIn(hidden.name, names)

    def test_employees_directory_report_is_super_admin_only(self):
        ceo = self.make_user("ceo-dir@memento.mn", "ceo")
        for user in (ceo, self.manager, self.employee, self.client):
            denied = self.as_user(user).get("/api/v1/reports/employees/")
            self.assertEqual(denied.status_code, 403, user.email)
            self.assertEqual(denied.json()["error"]["code"], "forbidden", user.email)
            export = self.as_user(user).get("/api/v1/reports/employees/?format=xlsx")
            self.assertEqual(export.status_code, 403, user.email)
            self.assertNotIn(
                "spreadsheetml",
                (export.get("Content-Type") or ""),
                user.email,
            )
        # Django cookie sessions have no AAL — fail closed like sibling privileged PII reads.
        # Live directory export is via Supabase rpc_report_employees_directory under AAL2.
        sa_denied = self.as_user(self.admin).get("/api/v1/reports/employees/")
        self.assertEqual(sa_denied.status_code, 403)
        self.assertEqual(sa_denied.json()["error"]["code"], "mfa_required")
        sa_xlsx = self.as_user(self.admin).get("/api/v1/reports/employees/?format=xlsx")
        self.assertEqual(sa_xlsx.status_code, 403)
        self.assertEqual(sa_xlsx.json()["error"]["code"], "mfa_required")
        self.assertNotIn("spreadsheetml", sa_xlsx.get("Content-Type") or "")
        # Other authorized reports + project reporting remain available.
        self.assertEqual(self.as_user(self.manager).get("/api/v1/reports/finance/").status_code, 200)
        self.assertEqual(self.as_user(self.manager).get("/api/v1/reports/brands/").status_code, 200)
        self.assertEqual(self.as_user(self.employee).get("/api/v1/reports/projects/").status_code, 200)
        self.assertEqual(self.as_user(self.employee).get("/api/v1/reports/personal/").status_code, 200)
        self.assertEqual(self.as_user(self.manager).get("/api/v1/reports/finance/?format=xlsx").status_code, 200)

    def test_identical_bytes_share_storage_without_sharing_access(self):
        media_root = self.enterContext(TemporaryDirectory())
        self.enterContext(override_settings(MEDIA_ROOT=media_root))
        payload = b"same-bytes-memento"
        first = self.as_user(self.manager).post(
            "/api/v1/attachments/upload/",
            {"file": SimpleUploadedFile("a.txt", payload, content_type="text/plain"), "name": "Эх", "project_id": str(self.project.id), "task_id": str(self.task.id)},
            format="multipart",
        )
        self.assertEqual(first.status_code, 201)
        other = self.make_user("peer@memento.mn", "employee")
        today = timezone.localdate()
        other_project = Project.objects.create(
            organization=self.org, brand=self.brand, name="Өөр төсөл", status="in_progress",
            start_date=today, due_date=today + timedelta(days=3),
            primary_manager=self.manager, created_by=self.admin,
        )
        ProjectMember.objects.create(project=other_project, user=other)
        ProjectMember.objects.create(project=other_project, user=self.manager, project_role="manager")
        second = self.as_user(self.manager).post(
            "/api/v1/attachments/upload/",
            {"file": SimpleUploadedFile("b.txt", payload, content_type="text/plain"), "name": "Хуулбар", "project_id": str(other_project.id)},
            format="multipart",
        )
        self.assertEqual(second.status_code, 201)
        self.assertNotEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(FileBlob.objects.count(), 1)
        usage = self.as_user(self.admin).get("/api/v1/settings/organization/").json()["storage"]
        self.assertEqual(usage["physical_bytes"], len(payload))
        self.assertEqual(usage["logical_bytes"], len(payload) * 2)
        self.assertNotIn("storage", self.as_user(self.employee).get("/api/v1/settings/organization/").json())
        self.assertEqual(self.as_user(other).get(f"/api/v1/attachments/{first.json()['id']}/download/").status_code, 404)
        kept = self.as_user(self.manager).get(f"/api/v1/attachments/{second.json()['id']}/download/")
        self.assertEqual(kept.status_code, 200)
        self.assertIn(payload, b"".join(kept.streaming_content))
        removed = self.as_user(self.manager).delete(f"/api/v1/attachments/{first.json()['id']}/")
        self.assertEqual(removed.status_code, 200)
        self.assertEqual(FileBlob.objects.count(), 1)
        self.assertTrue(Attachment.objects.get(id=first.json()["id"]).archived)
        self.as_user(self.manager).delete(f"/api/v1/attachments/{second.json()['id']}/")
        # Soft-delete keeps the shared blob for retention; active file rows are gone.
        self.assertEqual(FileBlob.objects.count(), 1)
        self.assertEqual(Attachment.objects.filter(kind="file", archived=False).count(), 0)
        self.assertEqual(Attachment.objects.filter(kind="file", archived=True).count(), 2)
