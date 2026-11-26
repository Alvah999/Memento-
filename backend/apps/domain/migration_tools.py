"""Phase 5 local migration rehearsal helpers.

Synthetic / local Django data only. Never connects to Seoul.
Never exports password hashes or plaintext passwords.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone as dt_timezone
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import UUID

from django.apps import apps
from django.db.models import Sum
from django.utils import timezone

ARTIFACT_DIR = Path(__file__).resolve().parents[2] / "migration_artifacts"


def ensure_artifact_dir() -> Path:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    return ARTIFACT_DIR


def _json_default(value: Any):
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, datetime):
        if timezone.is_naive(value):
            value = timezone.make_aware(value, dt_timezone.utc)
        return value.isoformat()
    if isinstance(value, Path):
        return str(value)
    raise TypeError(f"Not serializable: {type(value)}")


def write_json(path: Path, payload: dict) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=_json_default), encoding="utf-8")
    return path


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _model(name: str):
    return apps.get_model("domain", name)


def _user_model():
    return apps.get_model("accounts", "User")


def export_django_snapshot() -> dict:
    """Export domain + account metadata without secrets."""
    User = _user_model()
    Organization = _model("Organization")
    Membership = _model("Membership")
    Brand = _model("Brand")
    Project = _model("Project")
    Task = _model("Task")
    Approval = _model("Approval")
    Attachment = _model("Attachment")
    FileBlob = _model("FileBlob")
    Conversation = _model("Conversation")
    Message = _model("Message")
    Notification = _model("Notification")
    ProjectFinance = _model("ProjectFinance")
    LedgerEntry = _model("LedgerEntry")
    ChecklistItem = _model("ChecklistItem")
    Comment = _model("Comment")
    ProjectMember = _model("ProjectMember")
    BrandMember = _model("BrandMember")
    ClientBrand = _model("ClientBrand")
    Department = _model("Department")
    EmployeeProfile = _model("EmployeeProfile")
    Team = _model("Team")
    Holiday = _model("Holiday")
    CalendarEvent = _model("CalendarEvent")
    ReadCursor = _model("ReadCursor")
    ClientFeedback = _model("ClientFeedback")
    RegistrationRequest = _model("RegistrationRequest")

    users = []
    for row in User.objects.order_by("email"):
        users.append(
            {
                "id": row.id,
                "email": row.email,
                "first_name": row.first_name,
                "last_name": row.last_name,
                "phone": row.phone,
                "email_verified": row.email_verified,
                "is_active": row.is_active,
                "date_joined": row.date_joined,
                # Password strategy: force reset on Supabase Auth. Never copy hashes.
                "password_strategy": "force_reset",
                "password_hash_exported": False,
            }
        )

    def rows(qs, mapping):
        return [mapping(item) for item in qs]

    snapshot = {
        "meta": {
            "exported_at": timezone.now(),
            "source": "django-local",
            "timezone": "Asia/Ulaanbaatar",
            "password_policy": "Supabase Auth users must set a new password; Argon2id hashes are not portable.",
            "seoul_touched": False,
        },
        "users": users,
        "organizations": rows(
            Organization.objects.all(),
            lambda o: {
                "id": o.id,
                "name": o.name,
                "slug": o.slug,
                "email": o.email,
                "phone": o.phone,
                "address": o.address,
                "website": o.website,
                "timezone": o.timezone,
                "currency": o.currency,
                "language": "mn",
                "primary_color": o.primary_color,
                "created_at": o.created_at,
                "updated_at": o.updated_at,
            },
        ),
        "memberships": rows(
            Membership.objects.select_related("user", "organization"),
            lambda m: {
                "id": m.id,
                "user_id": m.user_id,
                "organization_id": m.organization_id,
                "role": m.role,
                "status": m.status,
                "created_at": m.created_at,
            },
        ),
        "registration_requests": rows(
            RegistrationRequest.objects.all(),
            lambda r: {
                "id": r.id,
                "user_id": r.user_id,
                "organization_id": r.organization_id,
                "status": r.status,
                "assigned_role": r.assigned_role,
                "reason": r.reason,
                "created_at": r.created_at,
                "decided_at": r.decided_at,
            },
        ),
        "departments": rows(
            Department.objects.all(),
            lambda d: {"id": d.id, "organization_id": d.organization_id, "name": d.name, "archived": d.archived},
        ),
        "employee_profiles": rows(
            EmployeeProfile.objects.all(),
            lambda e: {
                "id": e.id,
                "user_id": e.user_id,
                "organization_id": e.organization_id,
                "department_id": e.department_id,
                "position": e.position,
                "employment_type": e.employment_type,
                "employment_status": e.employment_status,
                "weekly_hours": e.weekly_hours,
                "skills": e.skills,
            },
        ),
        "teams": rows(
            Team.objects.prefetch_related("members"),
            lambda t: {
                "id": t.id,
                "organization_id": t.organization_id,
                "name": t.name,
                "member_ids": list(t.members.values_list("id", flat=True)),
            },
        ),
        "brands": rows(
            Brand.objects.all(),
            lambda b: {
                "id": b.id,
                "organization_id": b.organization_id,
                "name": b.name,
                "description": b.description,
                "client_name": b.client_name,
                "contact_email": b.contact_email,
                "contact_phone": b.contact_phone,
                "status": b.status,
                "color": b.color,
                "primary_manager_id": b.primary_manager_id,
                "created_by_id": b.created_by_id,
                "created_at": b.created_at,
                "updated_at": b.updated_at,
            },
        ),
        "brand_members": rows(
            BrandMember.objects.all(),
            lambda m: {
                "id": m.id,
                "brand_id": m.brand_id,
                "user_id": m.user_id,
                "responsibility": m.responsibility,
            },
        ),
        "client_brands": rows(
            ClientBrand.objects.all(),
            lambda c: {"id": c.id, "user_id": c.user_id, "brand_id": c.brand_id},
        ),
        "projects": rows(
            Project.objects.all(),
            lambda p: {
                "id": p.id,
                "organization_id": p.organization_id,
                "brand_id": p.brand_id,
                "name": p.name,
                "description": p.description,
                "status": p.status,
                "priority": p.priority,
                "start_date": p.start_date.isoformat() if p.start_date else None,
                "due_date": p.due_date.isoformat() if p.due_date else None,
                "completed_at": p.completed_at,
                "archived": p.archived,
                "primary_manager_id": p.primary_manager_id,
                "created_by_id": p.created_by_id,
                "created_at": p.created_at,
                "updated_at": p.updated_at,
            },
        ),
        "project_members": rows(
            ProjectMember.objects.all(),
            lambda m: {
                "id": m.id,
                "project_id": m.project_id,
                "user_id": m.user_id,
                "project_role": m.project_role,
            },
        ),
        "tasks": rows(
            Task.objects.all(),
            lambda t: {
                "id": t.id,
                "project_id": t.project_id,
                "parent_id": t.parent_id,
                "title": t.title,
                "description": t.description,
                "status": t.status,
                "priority": t.priority,
                "start_date": t.start_date.isoformat() if t.start_date else None,
                "due_date": t.due_date.isoformat() if t.due_date else None,
                "estimated_hours": t.estimated_hours,
                "primary_assignee_id": t.primary_assignee_id,
                "created_by_id": t.created_by_id,
                "completed_at": t.completed_at,
                "archived": t.archived,
                "created_at": t.created_at,
                "updated_at": t.updated_at,
            },
        ),
        "checklist_items": rows(
            ChecklistItem.objects.all(),
            lambda c: {
                "id": c.id,
                "task_id": c.task_id,
                "title": c.title,
                "is_done": c.is_done,
                "required": c.required,
            },
        ),
        "comments": rows(
            Comment.objects.all(),
            lambda c: {
                "id": c.id,
                "task_id": c.task_id,
                "author_id": c.author_id,
                "body": c.body,
                "created_at": c.created_at,
            },
        ),
        "approvals": rows(
            Approval.objects.all(),
            lambda a: {
                "id": a.id,
                "task_id": a.task_id,
                "status": a.status,
                "reason": a.reason,
                "comment": a.comment,
                "requested_by_id": a.requested_by_id,
                "decided_by_id": a.decided_by_id,
                "requested_at": a.requested_at,
                "decided_at": a.decided_at,
            },
        ),
        "file_blobs": rows(
            FileBlob.objects.all(),
            lambda b: {
                "id": b.id,
                "organization_id": b.organization_id,
                "content_sha256": b.content_sha256,
                "size": b.size,
                "storage_path": b.file.name if b.file else "",
                "created_at": b.created_at,
            },
        ),
        "attachments": rows(
            Attachment.objects.prefetch_related("shared_with"),
            lambda a: {
                "id": a.id,
                "organization_id": a.organization_id,
                "blob_id": a.blob_id,
                "brand_id": a.brand_id,
                "project_id": a.project_id,
                "task_id": a.task_id,
                "name": a.name,
                "description": a.description,
                "kind": a.kind,
                "external_url": a.external_url,
                "mime": a.mime,
                "size": a.size,
                "version": a.version,
                "archived": a.archived,
                "uploaded_by_id": a.uploaded_by_id,
                "shared_with_ids": list(a.shared_with.values_list("id", flat=True)),
                "created_at": a.created_at,
            },
        ),
        "conversations": rows(
            Conversation.objects.all(),
            lambda c: {"id": c.id, "project_id": c.project_id},
        ),
        "messages": rows(
            Message.objects.all(),
            lambda m: {
                "id": m.id,
                "conversation_id": m.conversation_id,
                "sender_id": m.sender_id,
                "body": m.body,
                "created_at": m.created_at,
            },
        ),
        "read_cursors": rows(
            ReadCursor.objects.all(),
            lambda r: {
                "id": r.id,
                "conversation_id": r.conversation_id,
                "user_id": r.user_id,
                "last_read_at": r.last_read_at,
            },
        ),
        "notifications": rows(
            Notification.objects.all(),
            lambda n: {
                "id": n.id,
                "recipient_id": n.recipient_id,
                "kind": n.kind,
                "message": n.message,
                "url": n.url,
                "dedup_key": n.dedup_key,
                "read_at": n.read_at,
                "created_at": n.created_at,
            },
        ),
        "project_finances": rows(
            ProjectFinance.objects.all(),
            lambda f: {"project_id": f.project_id, "contract_amount": f.contract_amount},
        ),
        "ledger_entries": rows(
            LedgerEntry.objects.all(),
            lambda e: {
                "id": e.id,
                "project_id": e.project_id,
                "kind": e.kind,
                "amount": e.amount,
                "happened_on": e.happened_on.isoformat() if e.happened_on else None,
                "category": e.category,
                "note": e.note,
                "idempotency_key": e.idempotency_key,
                "reverses_id": e.reverses_id,
                "created_by_id": e.created_by_id,
                "created_at": e.created_at,
            },
        ),
        "calendar_events": rows(
            CalendarEvent.objects.all(),
            lambda e: {
                "id": e.id,
                "organization_id": e.organization_id,
                "project_id": e.project_id,
                "title": e.title,
                "description": e.description,
                "starts_at": e.starts_at,
                "ends_at": e.ends_at,
                "organizer_id": e.organizer_id,
                "created_at": e.created_at,
            },
        ),
        "holidays": rows(
            Holiday.objects.all(),
            lambda h: {
                "id": h.id,
                "organization_id": h.organization_id,
                "date": h.date.isoformat() if h.date else None,
                "name": h.name,
            },
        ),
        "client_feedback": rows(
            ClientFeedback.objects.all(),
            lambda f: {
                "id": f.id,
                "attachment_id": f.attachment_id,
                "author_id": f.author_id,
                "kind": f.kind,
                "body": f.body,
                "created_at": f.created_at,
            },
        ),
    }
    snapshot["counts"] = {key: len(value) for key, value in snapshot.items() if isinstance(value, list)}
    snapshot["finance_totals"] = finance_totals()
    snapshot["relationship_checks"] = relationship_checks()
    return snapshot


def finance_totals() -> dict:
    ProjectFinance = _model("ProjectFinance")
    LedgerEntry = _model("LedgerEntry")
    contract = ProjectFinance.objects.aggregate(total=Sum("contract_amount"))["total"] or Decimal("0")
    payments = (
        LedgerEntry.objects.filter(kind="payment", reverses_id__isnull=True).aggregate(total=Sum("amount"))["total"]
        or Decimal("0")
    )
    expenses = (
        LedgerEntry.objects.filter(kind="expense", reverses_id__isnull=True).aggregate(total=Sum("amount"))["total"]
        or Decimal("0")
    )
    reversed_ids = set(
        LedgerEntry.objects.exclude(reverses_id=None).values_list("reverses_id", flat=True)
    )
    if reversed_ids:
        reversed_sum = (
            LedgerEntry.objects.filter(id__in=reversed_ids).aggregate(total=Sum("amount"))["total"] or Decimal("0")
        )
        payments = max(payments - reversed_sum, Decimal("0"))
    return {
        "contract_amount": str(contract),
        "received": str(payments),
        "expense": str(expenses),
        "receivable": str(contract - payments),
        "profit": str(payments - expenses),
        "currency": "MNT",
    }


def relationship_checks() -> dict:
    from django.db.models import Count

    Task = _model("Task")
    Approval = _model("Approval")
    Project = _model("Project")
    Conversation = _model("Conversation")
    Message = _model("Message")
    Attachment = _model("Attachment")
    FileBlob = _model("FileBlob")
    Notification = _model("Notification")
    Organization = _model("Organization")

    orphan_tasks = Task.objects.exclude(project_id__in=Project.objects.values("id")).count()
    orphan_approvals = Approval.objects.exclude(task_id__in=Task.objects.values("id")).count()
    orphan_messages = Message.objects.exclude(conversation_id__in=Conversation.objects.values("id")).count()
    orphan_attachments = Attachment.objects.exclude(
        organization_id__in=Organization.objects.values("id")
    ).count()
    shared_blobs = FileBlob.objects.annotate(n=Count("attachments")).filter(n__gt=1).count()
    unread = Notification.objects.filter(read_at__isnull=True).count()
    return {
        "orphan_tasks": orphan_tasks,
        "orphan_approvals": orphan_approvals,
        "orphan_messages": orphan_messages,
        "orphan_attachments": orphan_attachments,
        "shared_blob_count": shared_blobs,
        "unread_notifications": unread,
        "conversations": Conversation.objects.count(),
        "ok": orphan_tasks == 0 and orphan_approvals == 0 and orphan_messages == 0 and orphan_attachments == 0,
    }


def compare_snapshots(left: dict, right: dict) -> dict:
    left_counts = left.get("counts") or {}
    right_counts = right.get("counts") or {}
    keys = sorted(set(left_counts) | set(right_counts))
    count_diff = {
        key: {"left": left_counts.get(key, 0), "right": right_counts.get(key, 0)}
        for key in keys
        if left_counts.get(key, 0) != right_counts.get(key, 0)
    }
    finance_match = left.get("finance_totals") == right.get("finance_totals")
    return {
        "counts_equal": not count_diff,
        "count_diff": count_diff,
        "finance_equal": finance_match,
        "left_finance": left.get("finance_totals"),
        "right_finance": right.get("finance_totals"),
        "left_relationships_ok": (left.get("relationship_checks") or {}).get("ok"),
        "right_relationships_ok": (right.get("relationship_checks") or {}).get("ok"),
    }


def build_auth_reset_plan(snapshot: dict) -> dict:
    return {
        "strategy": "create_supabase_auth_users_then_force_password_reset",
        "rules": [
            "Do not import Django Argon2id password hashes into auth.users.",
            "Do not export or transfer plaintext passwords.",
            "Create Auth users with a one-time random password or invite link.",
            "Require password change on first login (min 12 chars).",
            "Preserve profile UUID = auth.users.id = Django user id when possible.",
        ],
        "users": [
            {
                "id": user["id"],
                "email": user["email"],
                "first_name": user["first_name"],
                "last_name": user["last_name"],
                "action": "auth.admin.create_user + generateLink(recovery) or invite",
            }
            for user in snapshot.get("users", [])
        ],
    }


def build_supabase_import_sql(snapshot: dict) -> str:
    """Generate idempotent INSERT SQL for local Supabase after Auth users exist.

    Auth users must already exist with matching UUIDs before memberships/profiles.
    """
    lines = [
        "-- Generated locally for isolated Supabase import rehearsal.",
        "-- Prerequisites: Auth users created with same UUIDs; migrations 01-19 applied.",
        "-- NEVER run against Seoul production.",
        "begin;",
        "set local search_path = public;",
    ]

    def lit(value):
        if value is None:
            return "null"
        if isinstance(value, bool):
            return "true" if value else "false"
        if isinstance(value, (int, float, Decimal)):
            return str(value)
        text = str(value).replace("'", "''")
        return f"'{text}'"

    for org in snapshot.get("organizations", []):
        lines.append(
            "insert into organizations (id, name, slug, email, phone, address, website, timezone, currency, language, primary_color, created_at, updated_at) "
            f"values ({lit(org['id'])}, {lit(org['name'])}, {lit(org['slug'])}, {lit(org['email'])}, {lit(org['phone'])}, "
            f"{lit(org['address'])}, {lit(org['website'])}, {lit(org['timezone'])}, {lit(org['currency'])}, "
            f"{lit(org['language'])}, {lit(org['primary_color'])}, {lit(org['created_at'])}, {lit(org['updated_at'])}) "
            "on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at;"
        )

    for user in snapshot.get("users", []):
        lines.append(
            "insert into profiles (id, email, first_name, last_name, phone, email_verified, is_active, created_at, updated_at) "
            f"values ({lit(user['id'])}, {lit(user['email'])}, {lit(user['first_name'])}, {lit(user['last_name'])}, "
            f"{lit(user['phone'])}, {lit(user['email_verified'])}, {lit(user['is_active'])}, {lit(user['date_joined'])}, {lit(user['date_joined'])}) "
            "on conflict (id) do update set email = excluded.email, first_name = excluded.first_name, last_name = excluded.last_name;"
        )

    for membership in snapshot.get("memberships", []):
        lines.append(
            "insert into memberships (id, user_id, organization_id, role, status, created_at) "
            f"values ({lit(membership['id'])}, {lit(membership['user_id'])}, {lit(membership['organization_id'])}, "
            f"{lit(membership['role'])}::org_role, {lit(membership['status'])}::membership_status, {lit(membership['created_at'])}) "
            "on conflict (user_id, organization_id) do update set role = excluded.role, status = excluded.status;"
        )

    for brand in snapshot.get("brands", []):
        lines.append(
            "insert into brands (id, organization_id, name, description, client_name, contact_email, contact_phone, status, color, primary_manager_id, created_by_id, created_at, updated_at) "
            f"values ({lit(brand['id'])}, {lit(brand['organization_id'])}, {lit(brand['name'])}, {lit(brand['description'])}, "
            f"{lit(brand['client_name'])}, {lit(brand['contact_email'])}, {lit(brand['contact_phone'])}, {lit(brand['status'])}, "
            f"{lit(brand['color'])}, {lit(brand['primary_manager_id'])}, {lit(brand['created_by_id'])}, {lit(brand['created_at'])}, {lit(brand['updated_at'])}) "
            "on conflict (id) do update set name = excluded.name, status = excluded.status, updated_at = excluded.updated_at;"
        )

    for project in snapshot.get("projects", []):
        # Map Django archived flag; Supabase project_status has archived as status in some schemas —
        # Phase 4 schema uses status enum planned/in_progress/done/archived PLUS archived boolean.
        status = project["status"]
        if project.get("archived") and status != "archived":
            # Keep status done + archived=true per Phase 2 storage rule.
            pass
        lines.append(
            "insert into projects (id, organization_id, brand_id, name, description, status, priority, start_date, due_date, completed_at, archived, primary_manager_id, created_by_id, created_at, updated_at) "
            f"values ({lit(project['id'])}, {lit(project['organization_id'])}, {lit(project['brand_id'])}, {lit(project['name'])}, "
            f"{lit(project['description'])}, {lit(status)}::project_status, {lit(project['priority'])}::priority_level, "
            f"{lit(project['start_date'])}::date, {lit(project['due_date'])}::date, {lit(project['completed_at'])}, "
            f"{lit(project['archived'])}, {lit(project['primary_manager_id'])}, {lit(project['created_by_id'])}, "
            f"{lit(project['created_at'])}, {lit(project['updated_at'])}) "
            "on conflict (id) do update set name = excluded.name, status = excluded.status, archived = excluded.archived, updated_at = excluded.updated_at;"
        )

    for member in snapshot.get("project_members", []):
        lines.append(
            "insert into project_members (id, project_id, user_id) "
            f"values ({lit(member['id'])}, {lit(member['project_id'])}, {lit(member['user_id'])}) "
            "on conflict do nothing;"
        )

    for task in snapshot.get("tasks", []):
        lines.append(
            "insert into tasks (id, project_id, parent_id, title, description, status, priority, start_date, due_date, estimated_hours, primary_assignee_id, created_by_id, completed_at, archived, created_at, updated_at) "
            f"values ({lit(task['id'])}, {lit(task['project_id'])}, {lit(task['parent_id'])}, {lit(task['title'])}, {lit(task['description'])}, "
            f"{lit(task['status'])}::task_status, {lit(task['priority'])}::priority_level, {lit(task['start_date'])}::date, "
            f"{lit(task['due_date'])}::date, {lit(task['estimated_hours'])}, {lit(task['primary_assignee_id'])}, "
            f"{lit(task['created_by_id'])}, {lit(task['completed_at'])}, {lit(task['archived'])}, {lit(task['created_at'])}, {lit(task['updated_at'])}) "
            "on conflict (id) do update set title = excluded.title, status = excluded.status, updated_at = excluded.updated_at;"
        )

    for approval in snapshot.get("approvals", []):
        lines.append(
            "insert into approvals (id, task_id, status, reason, comment, requested_by_id, decided_by_id, requested_at, decided_at) "
            f"values ({lit(approval['id'])}, {lit(approval['task_id'])}, {lit(approval['status'])}::approval_status, "
            f"{lit(approval['reason'])}, {lit(approval['comment'])}, {lit(approval['requested_by_id'])}, "
            f"{lit(approval['decided_by_id'])}, {lit(approval['requested_at'])}, {lit(approval['decided_at'])}) "
            "on conflict (id) do update set status = excluded.status, reason = excluded.reason;"
        )

    for blob in snapshot.get("file_blobs", []):
        path = blob.get("storage_path") or f"{blob['organization_id']}/{blob['id']}/{blob['content_sha256']}"
        lines.append(
            "insert into file_blobs (id, organization_id, content_sha256, size, storage_path, created_at) "
            f"values ({lit(blob['id'])}, {lit(blob['organization_id'])}, {lit(blob['content_sha256'])}, "
            f"{lit(blob['size'])}, {lit(path)}, {lit(blob['created_at'])}) "
            "on conflict (organization_id, content_sha256) do nothing;"
        )

    for att in snapshot.get("attachments", []):
        kind = att["kind"] if att["kind"] in {"file", "link"} else "file"
        lines.append(
            "insert into attachments (id, organization_id, brand_id, project_id, task_id, name, description, kind, storage_path, external_url, mime, size, version, archived, uploaded_by_id, created_at, blob_id, content_sha256) "
            f"values ({lit(att['id'])}, {lit(att['organization_id'])}, {lit(att['brand_id'])}, {lit(att['project_id'])}, "
            f"{lit(att['task_id'])}, {lit(att['name'])}, {lit(att['description'])}, {lit(kind)}::attachment_kind, "
            f"null, {lit(att['external_url'])}, {lit(att['mime'])}, {lit(att['size'])}, {lit(att['version'])}, "
            f"{lit(att['archived'])}, {lit(att['uploaded_by_id'])}, {lit(att['created_at'])}, {lit(att['blob_id'])}, null) "
            "on conflict (id) do update set name = excluded.name, archived = excluded.archived;"
        )

    for conv in snapshot.get("conversations", []):
        lines.append(
            "insert into conversations (id, project_id) "
            f"values ({lit(conv['id'])}, {lit(conv['project_id'])}) on conflict (project_id) do nothing;"
        )

    for message in snapshot.get("messages", []):
        lines.append(
            "insert into messages (id, conversation_id, sender_id, body, created_at) "
            f"values ({lit(message['id'])}, {lit(message['conversation_id'])}, {lit(message['sender_id'])}, "
            f"{lit(message['body'])}, {lit(message['created_at'])}) on conflict (id) do nothing;"
        )

    for note in snapshot.get("notifications", []):
        lines.append(
            "insert into notifications (id, recipient_id, kind, message, url, dedup_key, read_at, created_at) "
            f"values ({lit(note['id'])}, {lit(note['recipient_id'])}, {lit(note['kind'])}, {lit(note['message'])}, "
            f"{lit(note['url'])}, {lit(note['dedup_key'])}, {lit(note['read_at'])}, {lit(note['created_at'])}) "
            "on conflict (id) do nothing;"
        )

    for finance in snapshot.get("project_finances", []):
        lines.append(
            "insert into project_finances (project_id, contract_amount) "
            f"values ({lit(finance['project_id'])}, {lit(finance['contract_amount'])}) "
            "on conflict (project_id) do update set contract_amount = excluded.contract_amount;"
        )

    for entry in snapshot.get("ledger_entries", []):
        lines.append(
            "insert into ledger_entries (id, project_id, kind, amount, happened_on, category, note, idempotency_key, reverses_id, created_by_id, created_at) "
            f"values ({lit(entry['id'])}, {lit(entry['project_id'])}, {lit(entry['kind'])}::ledger_kind, {lit(entry['amount'])}, "
            f"{lit(entry['happened_on'])}::date, {lit(entry['category'])}, {lit(entry['note'])}, {lit(entry['idempotency_key'])}, "
            f"{lit(entry['reverses_id'])}, {lit(entry['created_by_id'])}, {lit(entry['created_at'])}) "
            "on conflict (id) do nothing;"
        )

    lines.extend(
        [
            "-- Verify finance totals manually after import.",
            "commit;",
        ]
    )
    return "\n".join(lines) + "\n"
