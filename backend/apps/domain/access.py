from datetime import date
from decimal import Decimal

from django.db.models import Q
from django.utils import timezone

from .models import (
    Approval,
    Brand,
    LedgerEntry,
    Membership,
    Project,
    ProjectFinance,
    Task,
)


class ApiError(Exception):
    def __init__(self, status, code, message, details=None):
        self.status = status
        self.code = code
        self.message = message
        self.details = details or {}


MANAGERS = {"super_admin", "ceo", "manager"}
CEO_EQUIVALENT = {"super_admin", "ceo"}
INTERNAL = {"super_admin", "ceo", "manager", "employee"}

# Default dynamic RBAC matrix (org overrides live in role_permissions when using Supabase).
RBAC_DEFAULTS = {
    "ceo": {
        "project.create": False,
        "project.schedule.update": False,
        "project.approve": True,
        "calendar.update": True,
        "project.recurrence.manage": False,
        "report.write": True,
        "report.approve": True,
        "task.assign": True,
    },
    "manager": {
        "project.create": True,
        "project.schedule.update": True,
        "project.approve": False,
        "calendar.update": True,
        "project.recurrence.manage": True,
        "report.write": True,
        "report.approve": True,
        "task.assign": True,
    },
    "employee": {
        "project.create": False,
        "project.schedule.update": False,
        "project.approve": False,
        "calendar.update": False,
        "project.recurrence.manage": False,
        "report.write": True,
        "report.approve": False,
        "task.assign": False,
    },
}


def membership_for(user):
    if not user.is_authenticated:
        raise ApiError(401, "auth_required", "Нэвтэрнэ үү.")
    membership = (
        Membership.objects.filter(user=user, status="active").select_related("organization", "user").first()
    )
    if membership is None:
        raise ApiError(403, "inactive", "Идэвхтэй бүртгэл алга.")
    return membership


def require_roles(membership, roles):
    if membership.role not in roles:
        raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")


def person(user):
    return {
        "id": str(user.id),
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "name": user.full_name,
    }


def rbac_matrix_for(role: str, organization_id=None) -> dict:
    if role == "super_admin":
        return {key: True for key in next(iter(RBAC_DEFAULTS.values()))}
    if role == "client":
        return {key: False for key in next(iter(RBAC_DEFAULTS.values()))}
    matrix = dict(RBAC_DEFAULTS.get(role, {}))
    if organization_id is None or role not in RBAC_DEFAULTS:
        return matrix
    # Prefer persisted org matrix when the Supabase role_permissions table exists.
    try:
        from django.db import connection
        from django.db.utils import OperationalError, ProgrammingError

        with connection.cursor() as cursor:
            cursor.execute(
                """
                select permission, allowed
                from public.role_permissions
                where organization_id = %s and role::text = %s
                """,
                [str(organization_id), role],
            )
            rows = cursor.fetchall()
        if rows:
            for permission, allowed in rows:
                if permission in matrix:
                    matrix[permission] = bool(allowed)
    except (ProgrammingError, OperationalError):
        # Local SQLite / missing table only: keep compiled defaults.
        # Other DB failures must not silently override persisted denials.
        pass
    return matrix


def has_permission(membership, permission: str) -> bool:
    if membership.role == "super_admin":
        return True
    if membership.role == "client":
        return False
    matrix = rbac_matrix_for(membership.role, getattr(membership, "organization_id", None))
    return bool(matrix.get(permission, False))


def require_permission(membership, permission: str):
    if not has_permission(membership, permission):
        raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")


def require_privileged_mfa(membership):
    """
    Sensitive security ops only (registration decide, account-directory PII).
    Django cookies have no AAL — fail closed and force the Supabase AAL2 path.
    Ordinary approvals / project lifecycle must NOT call this.
    """
    del membership  # role-agnostic: any Django cookie session lacks AAL2
    raise ApiError(
        403,
        "mfa_required",
        "Энэ үйлдэлд MFA шаардлагатай — Supabase сесс ашиглана уу.",
    )


def me_payload(user, membership):
    role = membership.role
    matrix = rbac_matrix_for(role, membership.organization_id)
    manage = any(
        matrix.get(key)
        for key in (
            "project.create",
            "project.schedule.update",
            "task.assign",
            "project.recurrence.manage",
        )
    )
    return {
        "id": str(user.id),
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "name": user.full_name,
        "phone": user.phone,
        "role": role,
        "organization": {
            "id": str(membership.organization_id),
            "name": membership.organization.name,
            "currency": membership.organization.currency,
            "timezone": membership.organization.timezone,
        },
        "permissions": {
            "finance": role in MANAGERS,
            "approve": matrix.get("project.approve", False) or matrix.get("report.approve", False),
            "manage": True if role == "super_admin" else manage,
            "org_settings": role in {"super_admin", "ceo"},
            "audit": role == "super_admin",
            "client": role == "client",
            "matrix": matrix,
        },
    }


def is_ceo_equivalent(membership) -> bool:
    return membership.role in CEO_EQUIVALENT


def is_manager_equivalent(membership) -> bool:
    return membership.role in MANAGERS


def brand_qs(membership):
    qs = Brand.objects.filter(organization=membership.organization)
    if is_ceo_equivalent(membership):
        return qs
    if membership.role == "manager":
        return qs.filter(Q(primary_manager=membership.user) | Q(members__user=membership.user)).distinct()
    if membership.role == "employee":
        return qs.filter(projects__members__user=membership.user).distinct()
    return qs.none()


def managed_brand_qs(membership):
    if is_manager_equivalent(membership):
        return brand_qs(membership)
    return Brand.objects.none()


def project_detail_qs(membership):
    qs = Project.objects.filter(organization=membership.organization)
    if is_ceo_equivalent(membership):
        return qs
    if membership.role == "manager":
        brands = brand_qs(membership)
        return qs.filter(Q(brand__in=brands) | Q(members__user=membership.user)).distinct()
    if membership.role == "employee":
        return qs.filter(members__user=membership.user).distinct()
    return qs.none()


def project_list_qs(membership):
    return project_detail_qs(membership)


def can_detail_project(membership, project):
    return project_detail_qs(membership).filter(pk=project.pk).exists()


def task_qs(membership):
    return Task.objects.filter(project__in=project_detail_qs(membership), archived=False)


def assigned(user, task):
    if task.primary_assignee_id == user.id:
        return True
    return task.contributors.filter(user=user).exists()


def money(value):
    return str(Decimal(value or 0).quantize(Decimal("1")))


def finance_numbers(project):
    finance, _ = ProjectFinance.objects.get_or_create(project=project)
    entries = list(LedgerEntry.objects.filter(project=project))
    reversed_ids = {entry.reverses_id for entry in entries if entry.reverses_id}
    payments = Decimal("0")
    expenses = Decimal("0")
    for entry in entries:
        if entry.id in reversed_ids or entry.reverses_id:
            continue
        if entry.kind == "payment":
            payments += entry.amount
        elif entry.kind == "expense":
            expenses += entry.amount
    contract = finance.contract_amount or Decimal("0")
    receivable = contract - payments
    profit = contract - expenses
    if contract <= 0 or payments <= 0:
        pay_status = "unpaid"
    elif payments >= contract:
        pay_status = "paid"
    else:
        pay_status = "partial"
    return {
        "contract_amount": money(contract),
        "received": money(payments),
        "receivable": money(receivable),
        "expense": money(expenses),
        "profit": money(profit),
        "payment_status": pay_status,
    }


def progress_for(project):
    tasks = Task.objects.filter(project=project, parent__isnull=True, archived=False)
    total = tasks.count()
    if total == 0:
        return 0
    done = tasks.filter(status="done").count()
    return round(done * 100 / total)


def is_overdue(task, today=None):
    today = today or timezone.localdate()
    return task.status != "done" and not task.archived and task.due_date < today


def audit(membership, action, entity_type, entity_id, message):
    from .models import AuditLog

    AuditLog.objects.create(
        organization=membership.organization,
        actor=membership.user,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        message=message[:300],
    )


def notify(user, kind, message, url="", dedup_key=""):
    from .models import Notification

    if dedup_key and Notification.objects.filter(recipient=user, dedup_key=dedup_key).exists():
        return
    Notification.objects.create(
        recipient=user, kind=kind, message=message[:300], url=url, dedup_key=dedup_key
    )


def pending_approvals(membership):
    tasks = task_qs(membership).filter(status="in_review")
    return Approval.objects.filter(task__in=tasks, status="pending").select_related(
        "task", "task__project", "task__project__brand", "task__primary_assignee", "requested_by"
    )
