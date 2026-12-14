import hashlib
import io
import json
import re
from datetime import datetime
from decimal import Decimal, InvalidOperation
from functools import wraps
from pathlib import Path
from uuid import UUID, uuid4

from django.db import IntegrityError, transaction
from django.db.models import Max, Q, Sum
from django.http import FileResponse, HttpResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from openpyxl import Workbook
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User

from .workload import build_workload, build_workload_detail
from .access import (
    ApiError,
    INTERNAL,
    MANAGERS,
    assigned,
    audit,
    brand_qs,
    can_detail_project,
    finance_numbers,
    has_permission,
    is_overdue,
    managed_brand_qs,
    membership_for,
    money,
    notify,
    pending_approvals,
    person,
    progress_for,
    project_detail_qs,
    project_list_qs,
    require_permission,
    require_privileged_mfa,
    require_roles,
    task_qs,
)
from .models import (
    Approval,
    Attachment,
    AuditLog,
    BackupRecord,
    Brand,
    BrandMember,
    CalendarEvent,
    ChecklistItem,
    ClientBrand,
    ClientFeedback,
    Comment,
    Conversation,
    ConversationParticipant,
    DeliverableSubmission,
    DeliverableSubmissionAttachment,
    Department,
    EmployeeProfile,
    FileBlob,
    Holiday,
    LedgerEntry,
    Membership,
    Message,
    MessageAttachment,
    Notification,
    Project,
    ProjectFinance,
    ProjectMember,
    ProjectIntakeDraft,
    ReadCursor,
    RegistrationRequest,
    Task,
    Team,
    WrittenReport,
    WrittenReportAttachment,
    WrittenReportDecision,
    WrittenReportVersion,
)

BLOCKED_EXTENSIONS = {"exe", "dll", "bat", "cmd", "com", "msi", "sh", "apk", "js", "html", "htm", "svg", "xhtml", "xml", "mhtml", "shtml"}


def file_extension(value):
    base = (value or "").replace("\\", "/").rsplit("/", 1)[-1]
    return base.rsplit(".", 1)[-1].lower() if "." in base else ""


DEJAVU = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
PDF_FONT = "Helvetica"
if DEJAVU.exists():
    pdfmetrics.registerFont(TTFont("DejaVu", str(DEJAVU)))
    PDF_FONT = "DejaVu"


def guard(fn):
    @wraps(fn)
    def wrapper(self, request, *args, **kwargs):
        try:
            return fn(self, request, *args, **kwargs)
        except ApiError as exc:
            return Response(
                {"error": {"code": exc.code, "message": exc.message, "details": exc.details}},
                status=exc.status,
            )

    return wrapper


def page(results):
    return {"count": len(results), "next": None, "previous": None, "results": results}


def parse_amount(raw):
    try:
        amount = Decimal(str(raw)).quantize(Decimal("1"))
    except (InvalidOperation, TypeError):
        raise ApiError(400, "validation", "Дүн буруу байна.")
    if amount <= 0:
        raise ApiError(400, "validation", "Дүн эерэг байх ёстой.")
    return amount


def brand_payload(brand, membership, detailed=False):
    data = {
        "id": str(brand.id),
        "name": brand.name,
        "status": brand.status,
        "color": brand.color,
        "description": brand.description,
        "manager": person(brand.primary_manager),
        "project_count": project_detail_qs(membership).filter(brand=brand).count(),
    }
    reveal = membership.role in {"super_admin", "ceo"} or (
        membership.role == "manager" and brand_qs(membership).filter(pk=brand.pk).exists()
    )
    if detailed and reveal:
        data.update(
            {
                "client_name": brand.client_name,
                "contact_email": brand.contact_email,
                "contact_phone": brand.contact_phone,
                "members": [person(row.user) for row in brand.members.select_related("user")],
            }
        )
    elif detailed:
        data["contacts_hidden"] = True
    return data


def project_payload(project, membership, detailed=False):
    numbers = None
    if membership.role in MANAGERS and can_detail_project(membership, project):
        numbers = finance_numbers(project)
    data = {
        "id": str(project.id),
        "name": project.name,
        "status": project.status,
        "priority": project.priority,
        "archived": project.archived,
        "start_date": project.start_date.isoformat(),
        "due_date": project.due_date.isoformat(),
        "progress": progress_for(project),
        "brand": {"id": str(project.brand_id), "name": project.brand.name, "color": project.brand.color},
        "manager": person(project.primary_manager),
        "finance": numbers,
    }
    if detailed and can_detail_project(membership, project):
        data["description"] = project.description
        data["members"] = [
            {**person(row.user), "project_role": row.project_role, "responsibility": row.responsibility}
            for row in project.members.select_related("user")
        ]
        data["task_counts"] = {
            status: project.tasks.filter(parent__isnull=True, archived=False, status=status).count()
            for status in ("todo", "in_progress", "in_review", "revision", "done")
        }
    elif detailed:
        data["limited"] = True
    return data


def task_payload(task):
    return {
        "id": str(task.id),
        "parent_id": str(task.parent_id) if task.parent_id else None,
        "sort_order": task.sort_order,
        "title": task.title,
        "description": task.description,
        "status": task.status,
        "priority": task.priority,
        "start_date": task.start_date.isoformat() if task.start_date else None,
        "due_date": task.due_date.isoformat(),
        "estimated_hours": str(task.estimated_hours),
        "overdue": is_overdue(task),
        "project": {
            "id": str(task.project_id), "name": task.project.name, "brand": task.project.brand.name,
            "status": task.project.status, "archived": task.project.archived,
        },
        "assignee": person(task.primary_assignee),
        "contributors": [person(row.user) for row in task.contributors.select_related("user")],
        "checklist": [
            {"id": str(item.id), "title": item.title, "is_done": item.is_done, "required": item.required}
            for item in task.checklist.all()
        ],
        "comments": [
            {"id": str(row.id), "body": row.body, "author": person(row.author), "created_at": row.created_at.isoformat()}
            for row in task.comments.select_related("author")
        ],
        "subtasks": [
            {"id": str(row.id), "title": row.title, "status": row.status, "due_date": row.due_date.isoformat(), "sort_order": row.sort_order}
            for row in sorted(task.subtasks.all(), key=lambda row: (row.sort_order, row.created_at, row.id))
            if not row.archived
        ],
        "can_edit": True,
    }


class DashboardView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        projects = project_detail_qs(membership)
        tasks = Task.objects.filter(project__in=projects, parent__isnull=True, archived=False)
        today = timezone.localdate()
        mine = tasks.filter(Q(primary_assignee=request.user) | Q(contributors__user=request.user)).distinct()
        scope = mine if membership.role == "employee" else tasks
        open_hours = sum((row.estimated_hours for row in scope.exclude(status="done")), Decimal("0"))
        profile = EmployeeProfile.objects.filter(user=request.user).first()
        capacity = profile.weekly_hours if profile else 40
        percent = None if not capacity else round(float(open_hours) * 100 / capacity)
        finance = None
        if membership.role in MANAGERS:
            contract = received = expense = Decimal("0")
            for project in projects:
                numbers = finance_numbers(project)
                contract += Decimal(numbers["contract_amount"])
                received += Decimal(numbers["received"])
                expense += Decimal(numbers["expense"])
            finance = {
                "contract_amount": money(contract),
                "received": money(received),
                "receivable": money(contract - received),
                "expense": money(expense),
                "profit": money(contract - expense),
            }
        upcoming = [
            task_payload(row)
            for row in scope.exclude(status="done").select_related("project__brand", "primary_assignee").order_by("due_date")[:6]
        ]
        return Response(
            {
                "projects": {
                    "total": projects.count(),
                    "active": projects.filter(status="in_progress").count(),
                    "planned": projects.filter(status="planned").count(),
                    "done": projects.filter(status="done").count(),
                },
                "tasks": {
                    status: scope.filter(status=status).count()
                    for status in ("todo", "in_progress", "in_review", "revision", "done")
                }
                | {"overdue": sum(1 for row in scope if is_overdue(row, today))},
                "approvals_pending": pending_approvals(membership).count() if membership.role in MANAGERS else 0,
                "finance": finance,
                "upcoming": upcoming,
                "workload": {"hours": str(open_hours), "capacity": capacity, "percent": percent},
                "refreshed_at": timezone.now().isoformat(),
            }
        )


class SearchView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        q = (request.GET.get("q") or "").strip()
        if len(q) < 2:
            return Response({"projects": [], "tasks": [], "brands": []})
        projects = [
            {"id": str(row.id), "name": row.name, "kind": "project"}
            for row in project_list_qs(membership).filter(name__icontains=q)[:8]
        ]
        tasks = [
            {"id": str(row.id), "name": row.title, "kind": "task"}
            for row in task_qs(membership).filter(title__icontains=q, parent__isnull=True).select_related("project")[:8]
        ]
        brands = [
            {"id": str(row.id), "name": row.name, "kind": "brand"}
            for row in brand_qs(membership).filter(name__icontains=q)[:8]
        ]
        return Response({"projects": projects, "tasks": tasks, "brands": brands})


class BrandListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        qs = brand_qs(membership).select_related("primary_manager")
        search = (request.GET.get("search") or "").strip()
        if search:
            qs = qs.filter(name__icontains=search)
        status = request.GET.get("status")
        if status:
            qs = qs.filter(status=status)
        return Response(page([brand_payload(row, membership) for row in qs.order_by("name")]))

    @guard
    def post(self, request):
        membership = membership_for(request.user)
        require_roles(membership, {"super_admin", "ceo"})
        data = request.data
        name = (data.get("name") or "").strip()
        client_name = (data.get("client_name") or "").strip()
        manager_id = data.get("primary_manager_id")
        email = (data.get("email") or "").strip()
        phone = (data.get("phone") or "").strip()
        if not name or not client_name or not manager_id or not (email or phone):
            raise ApiError(400, "validation", "Нэр, харилцагч, менежер, имэйл эсвэл утас заавал.")
        manager = User.objects.filter(id=manager_id).first()
        if manager is None:
            raise ApiError(400, "validation", "Менежер олдсонгүй.")
        brand = Brand.objects.create(
            organization=membership.organization,
            name=name,
            client_name=client_name,
            contact_email=email,
            contact_phone=phone,
            description=(data.get("description") or "").strip(),
            primary_manager=manager,
            color=data.get("color") or "#c2410c",
            created_by=request.user,
        )
        BrandMember.objects.create(brand=brand, user=manager, responsibility="Үндсэн менежер")
        audit(membership, "brand.create", "brand", brand.id, f"{brand.name} брэнд үүслээ")
        return Response(brand_payload(brand, membership, detailed=True), status=201)


class BrandDetailView(APIView):
    @guard
    def get(self, request, brand_id):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        brand = brand_qs(membership).filter(id=brand_id).select_related("primary_manager").first()
        if brand is None:
            raise ApiError(404, "not_found", "Брэнд олдсонгүй.")
        payload = brand_payload(brand, membership, detailed=True)
        visible_projects = project_detail_qs(membership).filter(brand=brand).select_related("brand", "primary_manager")
        payload["projects"] = [project_payload(row, membership) for row in visible_projects]
        return Response(payload)


class ProjectIntakeDraftView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_permission(membership, "project.create")
        record = ProjectIntakeDraft.objects.filter(organization=membership.organization, owner=request.user).first()
        return Response({"draft": {"version": record.version, "payload": record.payload} if record else None})

    @guard
    @transaction.atomic
    def post(self, request):
        membership = membership_for(request.user)
        require_permission(membership, "project.create")
        payload = request.data.get("payload")
        version = request.data.get("version")
        if not isinstance(payload, dict) or type(version) is not int or len(json.dumps(payload).encode()) > 100000:
            raise ApiError(400, "validation", "Ноорог буруу байна.")
        User.objects.select_for_update().get(pk=request.user.pk)
        drafts = ProjectIntakeDraft.objects.filter(organization=membership.organization, owner=request.user)
        current = drafts.first()
        if version != (current.version if current else 0):
            raise ApiError(409, "edit_conflict", "Ноорог өөрчлөгдсөн.")
        if current:
            drafts.update(version=version + 1, payload=payload)
        else:
            drafts.create(organization=membership.organization, owner=request.user, version=1, payload=payload)
        return Response({"version": version + 1})


class ProjectListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        qs = project_list_qs(membership).select_related("brand", "primary_manager")
        search = (request.GET.get("search") or "").strip()
        if search:
            qs = qs.filter(name__icontains=search)
        if request.GET.get("brand"):
            qs = qs.filter(brand_id=request.GET["brand"])
        if request.GET.get("status"):
            qs = qs.filter(status=request.GET["status"])
        return Response(page([project_payload(row, membership) for row in qs.order_by("-created_at")]))

    @guard
    @transaction.atomic
    def post(self, request):
        membership = membership_for(request.user)
        require_permission(membership, "project.create")
        data = request.data
        brand = brand_qs(membership).filter(id=data.get("brand_id")).first()
        if brand is None:
            raise ApiError(404, "not_found", "Брэнд олдсонгүй.")
        if brand.status in {"paused", "completed", "archived"}:
            raise ApiError(422, "brand_closed", "Энэ төлөвтэй брэндэд шинэ төсөл үүсгэхгүй.")
        name = (data.get("name") or "").strip()
        start = parse_date(data.get("start_date") or "")
        due = parse_date(data.get("due_date") or "")
        manager = User.objects.filter(id=data.get("primary_manager_id")).first()
        if not name or not start or not due or manager is None:
            raise ApiError(400, "validation", "Нэр, брэнд, менежер, эхлэх ба дуусах огноо заавал.")
        if due < start:
            raise ApiError(400, "validation", "Дуусах огноо эхлэхээс өмнө байж болохгүй.")
        if membership.role == "manager" and not brand_qs(membership).filter(pk=brand.pk).exists():
            raise ApiError(403, "forbidden", "Энэ брэндийг удирдах эрхгүй.")
        task_rows = data.get("tasks") or []
        if not isinstance(task_rows, list) or len(task_rows) > 100 or any(not isinstance(row, dict) for row in task_rows):
            raise ApiError(400, "validation", "Даалгаврын жагсаалт буруу байна.")
        if task_rows:
            require_permission(membership, "task.assign")
        project_key = None
        fingerprint = ""
        drafts = None
        if data.get("request_id"):
            try:
                project_key = UUID(str(data["request_id"]))
            except ValueError:
                raise ApiError(400, "validation", "Төслийн хүсэлт буруу байна.")
            User.objects.select_for_update().get(pk=request.user.pk)
            fingerprint = hashlib.sha256(json.dumps({
                key: value for key, value in data.items() if key != "draft_version"
            }, sort_keys=True).encode()).hexdigest()
            existing = Project.objects.filter(pk=project_key).first()
            if existing:
                if (
                    existing.created_by_id != request.user.id or existing.organization_id != membership.organization_id
                    or existing.brand_id != brand.id or existing.intake_fingerprint != fingerprint
                ):
                    raise ApiError(409, "edit_conflict", "Төслийн хүсэлт өөрчлөгдсөн.")
                return Response(project_payload(existing, membership, detailed=True), status=201)
            drafts = ProjectIntakeDraft.objects.filter(organization=membership.organization, owner=request.user)
            selected_draft = drafts.first()
            if data.get("draft_version", 0) != (selected_draft.version if selected_draft else 0):
                raise ApiError(409, "edit_conflict", "Ноорог өөрчлөгдсөн.")
        project = Project.objects.create(
            **({"id": project_key} if project_key else {}),
            organization=membership.organization,
            brand=brand,
            name=name,
            description=(data.get("description") or "").strip(),
            priority=data.get("priority") or "medium",
            intake_fingerprint=fingerprint,
            start_date=start,
            due_date=due,
            primary_manager=manager,
            created_by=request.user,
        )
        ProjectMember.objects.get_or_create(project=project, user=manager, defaults={"project_role": "manager"})
        _require_brand_eligible(membership, brand.id, manager)
        raw_members = data.get("member_ids") or []
        if isinstance(raw_members, str):
            raw_members = [raw_members]
        for user_id in raw_members:
            if str(user_id) == str(manager.id):
                continue
            member = _org_internal(membership, user_id)
            _require_brand_eligible(membership, brand.id, member)
            _ensure_member(project, member)
        parents = {}
        for row in task_rows:
            key = row.get("key")
            parent_key = row.get("parent_key")
            title = str(row.get("title") or "").strip()
            try:
                deadline = parse_date(str(row.get("due_date") or ""))
                assignee_id = UUID(str(row.get("assignee_id")))
            except ValueError:
                raise ApiError(400, "validation", "Хариуцагч, хугацаа буруу байна.")
            if not isinstance(key, str) or not key or key in parents or not title or not deadline or not start <= deadline <= due:
                raise ApiError(400, "validation", "Ажлын нэр, дараалал, хугацаа буруу байна.")
            if parent_key is not None and (not isinstance(parent_key, str) or parent_key not in parents):
                raise ApiError(400, "invalid_subtask_parent", "Дэд ажлын үндсэн даалгавар буруу байна.")
            assignee = _org_internal(membership, assignee_id)
            if not Membership.objects.filter(organization=membership.organization, user=assignee, role="employee", status="active").exists():
                raise ApiError(400, "validation", "Ажлыг ажилтанд онооно.")
            _require_brand_eligible(membership, brand.id, assignee)
            _ensure_member(project, assignee)
            child = Task.objects.create(
                project=project, parent=parents.get(parent_key), title=title,
                start_date=start, due_date=deadline, primary_assignee=assignee, created_by=request.user,
                sort_order=len(parents) + 1,
            )
            parents[key] = child
            notify(assignee, "assignment", f"Танд «{child.title}» ажил оноогдлоо.", f"/tasks?task={child.id}", f"assign:{child.id}")
        Conversation.objects.create(project=project)
        ProjectFinance.objects.create(project=project, contract_amount=parse_amount(data.get("contract_amount") or "0") if data.get("contract_amount") else 0)
        audit(membership, "project.create", "project", project.id, f"{project.name} төсөл үүслээ")
        if drafts is not None:
            drafts.delete()
        # CEO / Super Admin inbox: pending project approval (parity with rpc_create_project).
        for recipient in (
            Membership.objects.filter(
                organization=membership.organization,
                status="active",
                role__in={"ceo", "super_admin"},
            )
            .exclude(user_id=request.user.id)
            .select_related("user")
        ):
            notify(
                recipient.user,
                "project.pending",
                f"Шинэ төсөл батлах хүсэлт: {project.name}",
                f"/projects/{project.id}",
                f"project.pending:{project.id}:{recipient.user_id}",
            )
        return Response(project_payload(project, membership, detailed=True), status=201)


class ProjectDetailView(APIView):
    @guard
    def get(self, request, project_id):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        project = project_list_qs(membership).filter(id=project_id).select_related("brand", "primary_manager").first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        payload = project_payload(project, membership, detailed=True)
        if can_detail_project(membership, project):
            payload["tasks"] = [
                task_payload(row)
                for row in project.tasks.filter(parent__isnull=True).select_related("project__brand", "primary_assignee").prefetch_related("checklist", "comments__author", "contributors__user", "subtasks")
            ]
        return Response(payload)

    @guard
    @transaction.atomic
    def patch(self, request, project_id):
        membership = membership_for(request.user)
        require_permission(membership, "project.schedule.update")
        project = Project.objects.select_for_update().filter(
            id=project_id, id__in=project_detail_qs(membership).values("id")
        ).first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        _require_managed_brand(membership, project.brand_id)
        if project.archived or project.status == "done":
            raise ApiError(422, "closed", "Дууссан төслийг засахгүй.")
        field = request.data.get("field")
        value = request.data.get("value")
        if field not in ("name", "description") or not isinstance(value, str):
            raise ApiError(400, "validation", "Өгөгдөл буруу.")
        if field == "name":
            value = value.strip()
        if (field == "name" and not 0 < len(value) <= 200) or (field == "description" and len(value) > 4000):
            raise ApiError(400, "validation", "Өгөгдөл буруу.")
        if getattr(project, field) != request.data.get("previous"):
            raise ApiError(409, "edit_conflict", "Өгөгдөл өөрчлөгдсөн.")
        setattr(project, field, value)
        project.save(update_fields=[field, "updated_at"])
        audit(membership, "project.update", "project", project.id, field)
        return Response(project_payload(project, membership, detailed=True))


class ProjectMemberView(APIView):
    @guard
    def post(self, request, project_id):
        membership = membership_for(request.user)
        if not (has_permission(membership, "task.assign") or has_permission(membership, "project.create")):
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        project = project_detail_qs(membership).filter(id=project_id).first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        if project.archived or project.status == "done":
            raise ApiError(422, "closed", "Хаагдсан төсөлд гишүүн нэмэхгүй.")
        _require_managed_brand(membership, project.brand_id)
        user = _org_internal(membership, request.data.get("user_id"))
        _require_brand_eligible(membership, project.brand_id, user)
        _ensure_member(project, user)
        notify(
            user,
            "assignment",
            f"Танд «{project.name}» төсөлд гишүүнээр нэмэгдлээ.",
            f"/projects/{project.id}",
            f"project_member:{project.id}:{user.id}",
        )
        audit(membership, "project.member", "project", project.id, user.email)
        return Response(project_payload(project, membership, detailed=True))

    @guard
    def delete(self, request, project_id, user_id=None):
        membership = membership_for(request.user)
        if not (has_permission(membership, "task.assign") or has_permission(membership, "project.create")):
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        project = project_detail_qs(membership).filter(id=project_id).first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        if project.archived or project.status == "done":
            raise ApiError(422, "closed", "Хаагдсан төслөөс гишүүн хасахгүй.")
        _require_managed_brand(membership, project.brand_id)
        target_id = user_id or request.data.get("user_id")
        if not target_id:
            raise ApiError(400, "validation", "Ажилтан олдсонгүй.")
        if project.primary_manager_id and str(project.primary_manager_id) == str(target_id):
            raise ApiError(422, "validation", "Үндсэн менежерийг хасахгүй.")
        ProjectMember.objects.filter(project=project, user_id=target_id).delete()
        audit(membership, "project.member.remove", "project", project.id, str(target_id))
        return Response(project_payload(project, membership, detailed=True))


class ProjectEligibleMembersView(APIView):
    @guard
    def get(self, request, project_id):
        membership = membership_for(request.user)
        if not (has_permission(membership, "task.assign") or has_permission(membership, "project.create")):
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        project = project_detail_qs(membership).filter(id=project_id).first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        _require_managed_brand(membership, project.brand_id)
        existing = set(
            ProjectMember.objects.filter(project=project).values_list("user_id", flat=True)
        )
        people = [
            person(row.user)
            for row in _eligible_memberships(membership, project.brand_id)
            if row.user_id not in existing
        ]
        return Response({"people": people})


def _org_internal(membership, user_id):
    row = (
        Membership.objects.filter(organization=membership.organization, user_id=user_id, status="active")
        .exclude(role="client")
        .select_related("user")
        .first()
    )
    if row is None:
        raise ApiError(400, "validation", "Ажилтан олдсонгүй.")
    return row.user


def _require_managed_brand(membership, brand_id):
    if membership.role in {"super_admin", "ceo"}:
        return
    if not managed_brand_qs(membership).filter(id=brand_id).exists():
        raise ApiError(403, "forbidden", "Энэ брэндэд эрхгүй.")


def _eligible_memberships(membership, brand_id):
    qs = (
        Membership.objects.filter(organization=membership.organization, status="active")
        .exclude(role="client")
        .select_related("user")
    )
    roster = BrandMember.objects.filter(brand_id=brand_id).values_list("user_id", flat=True)
    if roster.exists():
        qs = qs.filter(Q(user_id__in=roster) | Q(role__in={"manager", "ceo", "super_admin"}))
    return qs


def _require_brand_eligible(membership, brand_id, user):
    row = Membership.objects.filter(
        organization=membership.organization, user=user, status="active"
    ).exclude(role="client").first()
    if row is None:
        raise ApiError(400, "validation", "Ажилтан олдсонгүй.")
    if row.role == "employee" and BrandMember.objects.filter(brand_id=brand_id).exists():
        if not BrandMember.objects.filter(brand_id=brand_id, user=user).exists():
            raise ApiError(403, "forbidden", "Энэ брэндэд эрхгүй.")


def _ensure_member(project, user, role="member"):
    ProjectMember.objects.get_or_create(project=project, user=user, defaults={"project_role": role})


class ProjectActionView(APIView):
    @guard
    @transaction.atomic
    def post(self, request, project_id, action):
        membership = membership_for(request.user)
        project = Project.objects.select_for_update().filter(
            id=project_id, id__in=project_detail_qs(membership).values("id")
        ).first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        # Lifecycle: Pending(planned) → Active(in_progress) → Review → Completed(done)
        # Review → Revisions(revision) → Review; Super Admin may override via approve/start.
        if action in {"start", "approve"}:
            # Dual-run Django cookies have no AAL; SoR enforces session AAL2 on RPC.
            # No per-action TOTP prompt here — tip SPA elevates at login.
            require_permission(membership, "project.approve")
            if project.status != "planned" or project.archived:
                raise ApiError(422, "invalid_state", "Зөвхөн хүлээгдэж буй төслийг идэвхжүүлнэ.")
            project.status = "in_progress"
            if getattr(project, "approved_at", None) is None:
                project.approved_at = timezone.now()
                project.approved_by = request.user
        elif action == "request-completion":
            require_permission(membership, "project.schedule.update")
            if project.status not in {"in_progress", "revision"} or project.archived:
                raise ApiError(422, "invalid_state", "Зөвхөн идэвхтэй/засварын төслийг хяналтад илгээнэ.")
            if Task.objects.filter(project=project, parent__isnull=True, archived=False).exclude(status="done").exists():
                raise ApiError(422, "open_tasks", "Дуусаагүй ажилтай тул хаахгүй.")
            if Approval.objects.filter(task__project=project, status="pending").exists():
                raise ApiError(422, "pending_approval", "Хүлээгдэж буй хяналттай тул хаахгүй.")
            project.status = "review"
        elif action == "request-revisions":
            require_permission(membership, "project.approve")
            reason = (request.data.get("reason") or "").strip()
            if not reason:
                raise ApiError(400, "validation", "Засварын шалтгаан заавал.")
            if project.status != "review" or project.archived:
                raise ApiError(422, "invalid_state", "Зөвхөн хяналтын төслийг засварт буцаана.")
            project.status = "revision"
        elif action == "complete":
            require_permission(membership, "project.approve")
            if project.status != "review" or project.archived:
                raise ApiError(422, "invalid_state", "Зөвхөн хяналтын төслийг дуусгана.")
            if Task.objects.filter(project=project, parent__isnull=True, archived=False).exclude(status="done").exists():
                raise ApiError(422, "open_tasks", "Дуусаагүй ажилтай тул хаахгүй.")
            project.status = "done"
            project.completed_at = timezone.now()
        elif action == "archive":
            require_roles(membership, {"super_admin", "ceo"})
            if project.status != "done":
                raise ApiError(422, "invalid_state", "Дууссан төслийг л архивлана.")
            if Decimal(finance_numbers(project)["receivable"]) > 0:
                raise ApiError(422, "receivable", "Авлагатай төслийг архивлахгүй.")
            project.archived = True
        elif action == "update-schedule":
            require_permission(membership, "project.schedule.update")
            _require_managed_brand(membership, project.brand_id)
            start = parse_date(request.data.get("start_date") or "")
            due = parse_date(request.data.get("due_date") or "")
            if not start or not due or due < start:
                raise ApiError(400, "validation", "Эхлэх ба дуусах огноо буруу.")
            if project.archived or project.status == "done":
                raise ApiError(422, "closed", "Дууссан төслийн хуваарь засахгүй.")
            require_previous_schedule(project, request.data.get("previous_schedule"))
            if request.data.get("previous_schedule") and project.tasks.filter(archived=False).filter(
                Q(start_date__lt=start) | Q(due_date__gt=due)
            ).exists():
                raise ApiError(422, "schedule_conflict", "Төслийн хугацаанаас гарах даалгавар байна.")
            project.start_date = start
            project.due_date = due
        else:
            raise ApiError(404, "not_found", "Үйлдэл олдсонгүй.")
        project.save()
        audit(membership, f"project.{action}", "project", project.id, project.name)
        return Response(project_payload(project, membership, detailed=True))


class TaskListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        qs = task_qs(membership).filter(parent__isnull=True).select_related("project__brand", "primary_assignee").prefetch_related("checklist", "comments__author", "contributors__user", "subtasks")
        if request.GET.get("project"):
            qs = qs.filter(project_id=request.GET["project"])
        if request.GET.get("status"):
            qs = qs.filter(status=request.GET["status"])
        if request.GET.get("mine") == "1":
            qs = qs.filter(Q(primary_assignee=request.user) | Q(contributors__user=request.user)).distinct()
        search = (request.GET.get("search") or "").strip()
        if search:
            qs = qs.filter(title__icontains=search)
        return Response(page([task_payload(row) for row in qs.order_by("due_date")]))

    @guard
    @transaction.atomic
    def post(self, request):
        membership = membership_for(request.user)
        require_permission(membership, "task.assign")
        data = request.data
        project = project_detail_qs(membership).filter(id=data.get("project_id")).select_related("brand").first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        project = Project.objects.select_for_update().select_related("brand").get(pk=project.pk)
        if project.archived or project.status == "done" or project.brand.status in {"paused", "completed", "archived"}:
            raise ApiError(422, "closed", "Хаагдсан төсөлд ажил нэмэхгүй.")
        _require_managed_brand(membership, project.brand_id)
        title = (data.get("title") or "").strip()
        due = parse_date(data.get("due_date") or "")
        assignee = User.objects.filter(id=data.get("primary_assignee_id")).first()
        if not title or due is None or assignee is None:
            raise ApiError(400, "validation", "Нэр, хариуцагч, дуусах огноо заавал.")
        if not project.members.filter(user=assignee).exists():
            raise ApiError(422, "not_member", "Хариуцагч төслийн гишүүн байх ёстой.")
        if due < project.start_date:
            raise ApiError(400, "validation", "Ажлын хугацаа төслөөс өмнө байна.")
        start = parse_date(data.get("start_date") or "") or project.start_date
        if due < start:
            raise ApiError(400, "validation", "Дуусах огноо эхлэх огнооноос өмнө байна.")
        parent = None
        if data.get("parent_id"):
            try:
                parent_id = UUID(str(data["parent_id"]))
            except ValueError:
                raise ApiError(400, "invalid_subtask_parent", "Дэд ажлын үндсэн даалгавар буруу байна.")
            parent = task_qs(membership).filter(id=parent_id, project=project, archived=False).exclude(
                status__in=("done", "in_review")
            ).first()
            if parent is None:
                raise ApiError(400, "invalid_subtask_parent", "Дэд ажлын үндсэн даалгавар буруу байна.")
        hours = data.get("estimated_hours") or "0"
        try:
            estimate = Decimal(str(hours))
        except InvalidOperation:
            raise ApiError(400, "validation", "Цаг буруу байна.")
        if estimate < 0:
            raise ApiError(400, "validation", "Цаг сөрөг байж болохгүй.")
        task = Task.objects.create(
            project=project,
            parent=parent,
            sort_order=(Task.objects.filter(project=project, parent=parent, archived=False).aggregate(last=Max("sort_order"))["last"] or 0) + 1,
            title=title,
            description=(data.get("description") or "").strip(),
            priority=data.get("priority") or "medium",
            start_date=start,
            due_date=due,
            estimated_hours=estimate,
            primary_assignee=assignee,
            created_by=request.user,
        )
        notify(assignee, "assignment", f"Танд «{task.title}» ажил оноогдлоо.", f"/tasks?task={task.id}", f"assign:{task.id}")
        audit(membership, "task.create", "task", task.id, task.title)
        task = Task.objects.select_related("project__brand", "primary_assignee").prefetch_related("checklist", "comments__author", "contributors__user", "subtasks").get(pk=task.pk)
        return Response(task_payload(task), status=201)


def require_previous_schedule(record, previous):
    if previous is None:
        return
    snapshot = {
        "start": record.start_date.isoformat() if record.start_date else None,
        "due": record.due_date.isoformat() if record.due_date else None,
    }
    if snapshot != previous:
        raise ApiError(409, "edit_conflict", "Хуваарь өөрчлөгдсөн.")


class TaskDetailView(APIView):
    @guard
    def get(self, request, task_id):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        task = self._task(membership, task_id)
        payload = task_payload(task)
        payload["can_edit"] = (
            has_permission(membership, "task.assign")
            or has_permission(membership, "project.schedule.update")
            or assigned(request.user, task)
        )
        return Response(payload)

    @guard
    @transaction.atomic
    def patch(self, request, task_id):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        task = self._task(membership, task_id)
        task = Task.objects.select_for_update().select_related("project").get(pk=task.pk)
        if task.project.archived or task.project.status == "done":
            raise ApiError(422, "closed", "Хаагдсан төслийн ажлыг засахгүй.")
        data = request.data
        require_previous_schedule(task, data.get("previous_schedule"))
        previous_field = data.get("previous_field")
        if previous_field is not None:
            if not isinstance(previous_field, dict) or previous_field.get("field") not in ("title", "description", "priority"):
                raise ApiError(400, "validation", "Өгөгдөл буруу.")
            if getattr(task, previous_field["field"]) != previous_field.get("value"):
                raise ApiError(409, "edit_conflict", "Өгөгдөл өөрчлөгдсөн.")
        if membership.role == "employee" or not (
            has_permission(membership, "task.assign")
            or has_permission(membership, "project.schedule.update")
        ):
            if not assigned(request.user, task):
                raise ApiError(403, "forbidden", "Зөвхөн өөрийн ажлыг засна.")
            blocked = set(data) & {
                "status",
                "title",
                "priority",
                "due_date",
                "start_date",
                "estimated_hours",
                "primary_assignee_id",
                "archived",
            }
            if blocked:
                raise ApiError(403, "forbidden", "Ажилтан зөвхөн тайлбараа засна.")
            if "description" in data:
                task.description = data.get("description") or ""
            task.save()
        else:
            if "title" in data:
                task.title = (data.get("title") or "").strip() or task.title
            if "description" in data:
                task.description = data.get("description") or ""
            if "priority" in data:
                task.priority = data["priority"]
            dates_changed = "due_date" in data or "start_date" in data
            if dates_changed or data.get("estimated_hours") is not None:
                require_permission(membership, "project.schedule.update")
            if data.get("due_date"):
                task.due_date = parse_date(data["due_date"])
            if "start_date" in data:
                task.start_date = parse_date(data["start_date"] or "")
            if dates_changed and (
                not task.due_date
                or (task.start_date or task.due_date) > task.due_date
                or (task.start_date or task.due_date) < task.project.start_date
                or task.due_date > task.project.due_date
            ):
                raise ApiError(422, "schedule_conflict", "Даалгаврын хугацаа төслийн хуваариас гарсан.")
            if data.get("estimated_hours") is not None:
                task.estimated_hours = Decimal(str(data["estimated_hours"]))
            if data.get("primary_assignee_id"):
                require_permission(membership, "task.assign")
                _require_managed_brand(membership, task.project.brand_id)
                assignee = User.objects.filter(id=data["primary_assignee_id"]).first()
                if assignee is None or not task.project.members.filter(user=assignee).exists():
                    raise ApiError(422, "not_member", "Хариуцагч төслийн гишүүн байх ёстой.")
                task.primary_assignee = assignee
                notify(assignee, "assignment", f"Танд «{task.title}» ажил оноогдлоо.", f"/tasks?task={task.id}", f"assign:{task.id}:{assignee.id}")
            task.save()
        audit(membership, "task.update", "task", task.id, task.title)
        return Response(task_payload(self._task(membership, task_id)))

    def _task(self, membership, task_id):
        task = (
            task_qs(membership)
            .filter(id=task_id)
            .select_related("project__brand", "primary_assignee")
            .prefetch_related("checklist", "comments__author", "contributors__user", "subtasks")
            .first()
        )
        if task is None:
            raise ApiError(404, "not_found", "Ажил олдсонгүй.")
        return task


class TaskTreeView(APIView):
    @guard
    @transaction.atomic
    def post(self, request, task_id):
        membership = membership_for(request.user)
        require_permission(membership, "task.assign")
        task = TaskDetailView()._task(membership, task_id)
        project = Project.objects.select_for_update().get(pk=task.project_id)
        _require_managed_brand(membership, project.brand_id)
        task = Task.objects.select_for_update().get(pk=task.id)
        if project.archived or project.status == "done" or task.archived or task.status in {"done", "in_review"}:
            raise ApiError(422, "closed", "Хаагдсан ажлын дарааллыг засахгүй.")
        data = request.data
        if data.get("previous_parent") != (str(task.parent_id) if task.parent_id else None) or data.get("previous_order") != task.sort_order:
            raise ApiError(409, "edit_conflict", "Даалгаврын дараалал өөрчлөгдсөн.")
        try:
            parent_id = UUID(str(data["parent_id"])) if data.get("parent_id") else None
            before_id = UUID(str(data["before_id"])) if data.get("before_id") else None
        except ValueError:
            raise ApiError(400, "invalid_subtask_parent", "Дэд ажлын үндсэн даалгавар буруу байна.")
        if parent_id:
            parent = Task.objects.filter(project=project, pk=parent_id, archived=False).exclude(status__in={"done", "in_review"}).first()
            if parent is None:
                raise ApiError(400, "invalid_subtask_parent", "Дэд ажлын үндсэн даалгавар буруу байна.")
            seen = {task.pk}
            ancestor = parent
            while ancestor is not None:
                if ancestor.pk in seen or ancestor.project_id != project.id:
                    raise ApiError(400, "invalid_subtask_parent", "Дэд ажил өөрийгөө агуулж болохгүй.")
                seen.add(ancestor.pk)
                ancestor = ancestor.parent
        siblings = list(Task.objects.filter(
            project=project, parent_id=parent_id, archived=False
        ).exclude(pk=task.pk).order_by("sort_order", "created_at", "id"))
        sibling_ids = [row.id for row in siblings]
        if before_id and before_id not in sibling_ids:
            raise ApiError(400, "invalid_subtask_parent", "Дэд ажлын дараалал буруу байна.")
        index = sibling_ids.index(before_id) if before_id else len(siblings)
        task.parent_id = parent_id
        siblings.insert(index, task)
        for position, row in enumerate(siblings, start=1):
            row.sort_order = position
        Task.objects.bulk_update(siblings, ["parent", "sort_order"])
        audit(membership, "task.move", "task", task.id, task.title)
        return Response(task_payload(task))


class TaskStartView(APIView):
    @guard
    def post(self, request, task_id):
        membership = membership_for(request.user)
        task = TaskDetailView()._task(membership, task_id)
        if membership.role == "employee" and not assigned(request.user, task):
            raise ApiError(403, "forbidden", "Зөвхөн өөрийн ажлыг эхлүүлнэ.")
        if task.project.archived or task.project.status not in {"in_progress", "revision"}:
            raise ApiError(422, "invalid_state", "Төсөл идэвхтэй болсны дараа ажил эхлүүлнэ.")
        if task.status not in {"todo", "revision"}:
            raise ApiError(422, "invalid_state", "Энэ төлвөөс эхлүүлэхгүй.")
        task.status = "in_progress"
        task.save(update_fields=["status", "updated_at"])
        audit(membership, "task.start", "task", task.id, task.title)
        return Response(task_payload(TaskDetailView()._task(membership, task_id)))


def _visible_attachments_for_ids(membership, ids):
    """Authorize each id with the same project/brand/uploader ACL as downloads."""
    if not ids:
        return []
    unique = list(dict.fromkeys(str(value) for value in ids))
    rows = []
    for attachment_id in unique:
        row = _visible_attachment(membership, attachment_id)
        rows.append(row)
    return rows


def _live_attachment_links(links):
    """Skip soft-deleted attachments so clients never show undownloadable links."""
    return [link for link in links if link.attachment_id and not link.attachment.archived]


def _bind_attachment_to_project(attachment, project, *, task=None, version=None):
    """Allow linking only when unset or already scoped to the destination project/brand."""
    if attachment.archived:
        raise ApiError(403, "forbidden", "Зарим файлд хандах эрхгүй.")
    if attachment.project_id and str(attachment.project_id) != str(project.id):
        raise ApiError(403, "forbidden", "Өөр төслийн файлыг холбохгүй.")
    if attachment.brand_id and str(attachment.brand_id) != str(project.brand_id):
        raise ApiError(403, "forbidden", "Өөр брэндийн файлыг холбохгүй.")
    fields = []
    if attachment.project_id is None:
        attachment.project = project
        fields.append("project")
    if attachment.brand_id is None:
        attachment.brand = project.brand
        fields.append("brand")
    if task is not None and attachment.task_id is None:
        attachment.task = task
        fields.append("task")
    if version is not None:
        attachment.version = max(attachment.version or 1, version)
        fields.append("version")
    if fields:
        attachment.save(update_fields=fields)
    return attachment


def _link_task_review_deliverables(membership, task, approval, comment, attachment_ids):
    version = (
        DeliverableSubmission.objects.filter(kind="task_review", task=task).order_by("-version_number").values_list("version_number", flat=True).first()
        or 0
    ) + 1
    submission = DeliverableSubmission.objects.create(
        organization=membership.organization,
        kind="task_review",
        project=task.project,
        task=task,
        approval=approval,
        version_number=version,
        note=comment or "",
        created_by=membership.user,
    )
    for attachment in _visible_attachments_for_ids(membership, attachment_ids):
        _bind_attachment_to_project(attachment, task.project, task=task, version=version)
        DeliverableSubmissionAttachment.objects.get_or_create(submission=submission, attachment=attachment)
    return submission


class TaskSubmitView(APIView):
    @guard
    def post(self, request, task_id):
        membership = membership_for(request.user)
        task = TaskDetailView()._task(membership, task_id)
        if not assigned(request.user, task) and membership.role not in MANAGERS:
            raise ApiError(403, "forbidden", "Энэ ажлыг хяналтад илгээх эрхгүй.")
        if task.status not in {"in_progress", "revision"}:
            raise ApiError(422, "invalid_state", "Хийгдэж буй эсвэл засварын ажлыг л илгээнэ.")
        if task.checklist.filter(required=True, is_done=False).exists():
            raise ApiError(422, "checklist", "Заавал шалгах зүйл дуусаагүй байна.")
        if task.subtasks.exclude(status="done").exists():
            raise ApiError(422, "subtasks", "Дэд ажил дуусаагүй байна.")
        attachment_ids = request.data.get("attachment_ids") or []
        if not isinstance(attachment_ids, list):
            raise ApiError(400, "validation", "attachment_ids буруу.")
        with transaction.atomic():
            locked_task = Task.objects.select_for_update().get(pk=task.pk)
            if locked_task.status not in {"in_progress", "revision"} or Approval.objects.filter(task=locked_task, status="pending").exists():
                raise ApiError(409, "conflict", "Хяналт аль хэдийн хүлээгдэж байна.")
            locked_task.status = "in_review"
            locked_task.save(update_fields=["status", "updated_at"])
            comment = (request.data.get("comment") or "").strip()
            try:
                approval = Approval.objects.create(
                    task=locked_task,
                    requested_by=request.user,
                    comment=comment,
                )
            except IntegrityError:
                raise ApiError(409, "conflict", "Хяналт аль хэдийн хүлээгдэж байна.")
            _link_task_review_deliverables(membership, locked_task, approval, comment, attachment_ids)
        notify(
            task.project.primary_manager,
            "approval",
            f"«{task.title}» хяналтад ирлээ.",
            "/approvals",
            f"review:{approval.id}",
        )
        audit(membership, "task.submit", "task", task.id, task.title)
        return Response(task_payload(TaskDetailView()._task(membership, task_id)))


class ChecklistView(APIView):
    @guard
    def post(self, request, task_id):
        membership = membership_for(request.user)
        task = TaskDetailView()._task(membership, task_id)
        if membership.role not in MANAGERS and not assigned(request.user, task):
            raise ApiError(403, "forbidden", "Эрхгүй.")
        title = (request.data.get("title") or "").strip()
        if not title:
            raise ApiError(400, "validation", "Гарчиг заавал.")
        item = ChecklistItem.objects.create(task=task, title=title, required=bool(request.data.get("required", True)))
        return Response({"id": str(item.id), "title": item.title, "is_done": item.is_done, "required": item.required}, status=201)


class ChecklistItemView(APIView):
    @guard
    def patch(self, request, task_id, item_id):
        membership = membership_for(request.user)
        task = TaskDetailView()._task(membership, task_id)
        if membership.role not in MANAGERS and not assigned(request.user, task):
            raise ApiError(403, "forbidden", "Эрхгүй.")
        item = task.checklist.filter(id=item_id).first()
        if item is None:
            raise ApiError(404, "not_found", "Мөр олдсонгүй.")
        if "is_done" in request.data:
            item.is_done = bool(request.data.get("is_done"))
        if request.data.get("title"):
            item.title = request.data["title"]
        item.save()
        return Response({"id": str(item.id), "title": item.title, "is_done": item.is_done, "required": item.required})


class CommentView(APIView):
    @guard
    def post(self, request, task_id):
        membership = membership_for(request.user)
        task = TaskDetailView()._task(membership, task_id)
        if membership.role == "employee" and not assigned(request.user, task) and not task.project.members.filter(user=request.user).exists():
            raise ApiError(403, "forbidden", "Эрхгүй.")
        body = (request.data.get("body") or "").strip()
        if not body:
            raise ApiError(400, "validation", "Сэтгэгдэл хоосон байна.")
        row = Comment.objects.create(task=task, author=request.user, body=body)
        return Response({"id": str(row.id), "body": row.body, "author": person(request.user), "created_at": row.created_at.isoformat()}, status=201)


class ApprovalListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        if not (
            has_permission(membership, "report.approve")
            or has_permission(membership, "project.approve")
        ):
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        rows = []
        for approval in pending_approvals(membership).prefetch_related(
            "task__checklist",
            "deliverable_submissions__attachment_links__attachment",
        ):
            rows.append(
                {
                    "id": str(approval.id),
                    "status": approval.status,
                    "comment": approval.comment,
                    "requested_at": approval.requested_at.isoformat(),
                    "requested_by": person(approval.requested_by),
                    "task": task_payload(approval.task),
                    "deliverables": [
                        {
                            "version_number": submission.version_number,
                            "attachments": [
                                {
                                    "attachment_id": str(link.attachment_id),
                                    "name": link.attachment.name,
                                    "mime": link.attachment.mime,
                                    "size": link.attachment.size,
                                }
                                for link in _live_attachment_links(submission.attachment_links.all())
                            ],
                        }
                        for submission in approval.deliverable_submissions.all()
                    ],
                }
            )
        return Response(page(rows))


class ApprovalActionView(APIView):
    @guard
    def post(self, request, approval_id, action):
        membership = membership_for(request.user)
        if not (
            has_permission(membership, "report.approve")
            or has_permission(membership, "project.approve")
        ):
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        with transaction.atomic():
            approval = Approval.objects.select_for_update().select_related("task__project", "task__primary_assignee").filter(id=approval_id).first()
            if approval is None or not can_detail_project(membership, approval.task.project):
                raise ApiError(404, "not_found", "Хүсэлт олдсонгүй.")
            if approval.status != "pending":
                raise ApiError(409, "conflict", "Энэ хүсэлтийг аль хэдийн шийдсэн.")
            if membership.role != "super_admin" and (
                approval.requested_by_id == request.user.id
                or approval.task.primary_assignee_id == request.user.id
            ):
                raise ApiError(403, "self_approval", "Өөрийн хүсэлтийг зөвшөөрөхгүй.")
            task = Task.objects.select_for_update().get(pk=approval.task_id)
            if task.status != "in_review":
                raise ApiError(409, "conflict", "Энэ ажил хяналтад байхаа больсон.")
            if action == "approve":
                approval.status = "approved"
                approval.comment = (request.data.get("comment") or approval.comment or "").strip()
                task.status = "done"
                task.completed_at = timezone.now()
                message = f"«{task.title}» батлагдлаа."
            elif action == "request-revision":
                reason = (request.data.get("reason") or "").strip()
                if not reason:
                    raise ApiError(400, "validation", "Засварын шалтгаан заавал.")
                approval.status = "revision"
                approval.reason = reason
                task.status = "revision"
                message = f"«{task.title}» засварт буцлаа."
            else:
                raise ApiError(404, "not_found", "Үйлдэл олдсонгүй.")
            approval.decided_by = request.user
            approval.decided_at = timezone.now()
            approval.save()
            task.save()
        notify(task.primary_assignee, "approval", message, f"/tasks?task={task.id}", f"decision:{approval.id}")
        audit(membership, f"approval.{action}", "approval", approval.id, message)
        return Response({"id": str(approval.id), "status": approval.status, "task_status": task.status})


class AttachmentListView(APIView):
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        qs = Attachment.objects.filter(organization=membership.organization, archived=False).select_related("project", "brand", "uploaded_by")
        if membership.role == "manager":
            projects = project_detail_qs(membership)
            qs = qs.filter(Q(project__in=projects) | Q(brand__in=brand_qs(membership)) | Q(uploaded_by=request.user))
        elif membership.role == "employee":
            projects = project_detail_qs(membership)
            qs = qs.filter(Q(project__in=projects) | Q(uploaded_by=request.user))
        if request.GET.get("project"):
            qs = qs.filter(project_id=request.GET["project"])
        search = (request.GET.get("search") or "").strip()
        if search:
            qs = qs.filter(name__icontains=search)
        return Response(page([attachment_payload(row) for row in qs.order_by("-created_at")]))


class AttachmentLinkView(APIView):
    @guard
    def post(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        url = (request.data.get("url") or "").strip()
        name = (request.data.get("name") or "").strip()
        if not url.startswith("https://") or not name:
            raise ApiError(400, "validation", "HTTPS холбоос ба нэр заавал.")
        project = _linked_project(membership, request.data.get("project_id"))
        brand = brand_qs(membership).filter(id=request.data.get("brand_id")).first() if request.data.get("brand_id") else None
        row = Attachment.objects.create(
            organization=membership.organization,
            project=project,
            brand=brand or (project.brand if project else None),
            name=name,
            kind="link",
            external_url=url,
            uploaded_by=request.user,
            description=(request.data.get("description") or "").strip(),
        )
        audit(membership, "attachment.link", "attachment", row.id, row.name)
        return Response(attachment_payload(row), status=201)


class AttachmentUploadView(APIView):
    parser_classes = [MultiPartParser, FormParser]

    @guard
    def post(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        upload = request.FILES.get("file")
        name = (request.data.get("name") or (upload.name if upload else "")).strip()
        if upload is None or not name:
            raise ApiError(400, "validation", "Файл ба нэр заавал.")
        if upload.size > 50 * 1024 * 1024:
            raise ApiError(413, "too_large", "Файл 50 MB-аас их байна.")
        if file_extension(upload.name) in BLOCKED_EXTENSIONS or file_extension(name) in BLOCKED_EXTENSIONS:
            raise ApiError(400, "blocked_type", "Энэ төрлийн файлыг хориглоно.")
        stored_ext = file_extension(upload.name)
        digest = _sha256_upload(upload)
        project = _linked_project(membership, request.data.get("project_id"))
        task = None
        if request.data.get("task_id"):
            task = task_qs(membership).filter(id=request.data.get("task_id")).first()
            if task is None:
                raise ApiError(404, "not_found", "Ажил олдсонгүй.")
            project = task.project
        blob = _reuse_or_store_blob(membership.organization, upload, digest, upload.size, stored_ext)
        row = Attachment.objects.create(
            organization=membership.organization,
            project=project,
            brand=project.brand if project else None,
            task=task,
            name=name,
            kind="file",
            blob=blob,
            mime=upload.content_type or "",
            size=upload.size,
            uploaded_by=request.user,
        )
        audit(membership, "attachment.upload", "attachment", row.id, row.name)
        return Response(attachment_payload(row), status=201)


def _sha256_upload(upload):
    digest = hashlib.sha256()
    for chunk in upload.chunks():
        digest.update(chunk)
    upload.seek(0)
    return digest.hexdigest()


def _reuse_or_store_blob(organization, upload, digest, size, stored_ext):
    existing = FileBlob.objects.filter(organization=organization, content_sha256=digest).first()
    if existing is not None:
        return existing
    stored_name = f"{digest}.{stored_ext}" if stored_ext else digest
    upload.name = stored_name
    blob = FileBlob(organization=organization, content_sha256=digest, size=size, file=upload)
    try:
        blob.save()
    except IntegrityError:
        blob = FileBlob.objects.get(organization=organization, content_sha256=digest)
    return blob


def storage_usage(organization):
    blobs = FileBlob.objects.filter(organization=organization)
    physical = blobs.aggregate(total=Sum("size"))["total"] or 0
    logical = Attachment.objects.filter(organization=organization, kind="file").aggregate(total=Sum("size"))["total"] or 0
    return {
        "physical_bytes": physical,
        "logical_bytes": logical,
        "saved_bytes": max(logical - physical, 0),
        "blob_count": blobs.count(),
        "file_count": Attachment.objects.filter(organization=organization, kind="file").count(),
        "free_tier_storage_bytes": 1024**3,
    }


def _stored_file(row):
    if row.blob_id and row.blob.file:
        return row.blob.file
    if row.file:
        return row.file
    return None


def _release_blob(blob):
    if blob is None or Attachment.objects.filter(blob=blob).exists():
        return
    if blob.file:
        blob.file.delete(save=False)
    blob.delete()


class AttachmentShareView(APIView):
    @guard
    def post(self, request, attachment_id):
        membership = membership_for(request.user)
        require_roles(membership, MANAGERS)
        row = _visible_attachment(membership, attachment_id)
        if row.brand_id is None:
            raise ApiError(422, "no_brand", "Брэндгүй материалыг харилцагчид хуваалцахгүй.")
        client_membership = (
            Membership.objects.filter(
                user_id=request.data.get("user_id"),
                organization=membership.organization,
                role="client",
                status="active",
            )
            .select_related("user")
            .first()
        )
        if client_membership is None or not ClientBrand.objects.filter(user=client_membership.user, brand_id=row.brand_id).exists():
            raise ApiError(422, "wrong_client", "Энэ харилцагч энэ брэндийнх биш.")
        client = client_membership.user
        row.shared_with.add(client)
        audit(membership, "attachment.share", "attachment", row.id, f"{row.name} → {client.email}")
        notify(client, "share", f"«{row.name}» материал тантай хуваалцлаа.", "/portal", f"share:{row.id}:{client.id}")
        return Response(attachment_payload(row))


class AttachmentDownloadView(APIView):
    @guard
    def get(self, request, attachment_id):
        membership = membership_for(request.user)
        row = _visible_attachment(membership, attachment_id)
        if row.kind == "link":
            return Response({"url": row.external_url})
        stored = _stored_file(row)
        if stored is None:
            raise ApiError(404, "not_found", "Файл алга.")
        response = FileResponse(stored.open("rb"), as_attachment=True, filename=row.name)
        response["Content-Type"] = "application/octet-stream"
        response["X-Content-Type-Options"] = "nosniff"
        return response


def _linked_project(membership, project_id):
    if not project_id:
        return None
    project = project_detail_qs(membership).filter(id=project_id).first()
    if project is None:
        raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
    return project


def _visible_attachment(membership, attachment_id):
    row = Attachment.objects.filter(organization=membership.organization, id=attachment_id).select_related("project", "brand").first()
    if row is None or row.archived:
        raise ApiError(404, "not_found", "Материал олдсонгүй.")
    if membership.role in {"super_admin", "ceo"}:
        return row
    if membership.role == "client":
        if not row.shared_with.filter(id=membership.user_id).exists():
            raise ApiError(404, "not_found", "Материал олдсонгүй.")
        return row
    if row.project_id and can_detail_project(membership, row.project):
        return row
    if row.brand_id and brand_qs(membership).filter(pk=row.brand_id).exists() and membership.role == "manager":
        return row
    if membership.role == "employee" and row.project_id and can_detail_project(membership, row.project):
        return row
    if row.uploaded_by_id == membership.user_id:
        return row
    raise ApiError(404, "not_found", "Материал олдсонгүй.")


def attachment_payload(row):
    return {
        "id": str(row.id),
        "name": row.name,
        "description": row.description,
        "kind": row.kind,
        "url": row.external_url,
        "mime": row.mime,
        "size": row.size,
        "version": row.version,
        "brand_id": str(row.brand_id) if row.brand_id else None,
        "project_id": str(row.project_id) if row.project_id else None,
        "task_id": str(row.task_id) if row.task_id else None,
        "project_name": row.project.name if row.project_id else None,
        "brand_name": row.brand.name if row.brand_id else None,
        "uploader": person(row.uploaded_by),
        "shared": [person(user) for user in row.shared_with.all()],
        "created_at": row.created_at.isoformat(),
    }


class AttachmentDetailView(APIView):
    @guard
    def patch(self, request, attachment_id):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        row = _visible_attachment(membership, attachment_id)
        if membership.role not in MANAGERS and row.uploaded_by_id != request.user.id:
            raise ApiError(403, "forbidden", "Энэ материалыг засах эрхгүй.")
        name = (request.data.get("name") or "").strip()
        if not name:
            raise ApiError(400, "validation", "Нэр заавал.")
        row.name = name[:200]
        row.save(update_fields=["name"])
        audit(membership, "attachment.rename", "attachment", row.id, row.name)
        return Response(attachment_payload(row))

    @guard
    def delete(self, request, attachment_id):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        row = _visible_attachment(membership, attachment_id)
        if membership.role not in MANAGERS and row.uploaded_by_id != request.user.id:
            raise ApiError(403, "forbidden", "Энэ материалыг устгах эрхгүй.")
        row.archived = True
        row.save(update_fields=["archived"])
        audit(membership, "attachment.delete", "attachment", attachment_id, row.name)
        return Response({"ok": True})


def _chat_id(value):
    try:
        return UUID(str(value))
    except (ValueError, TypeError):
        raise ApiError(400, "validation", "Чатын мэдээлэл буруу.")


def _chat_participants(membership, brand):
    candidates = Membership.objects.filter(
        organization=membership.organization, status="active", role__in=INTERNAL,
    ).filter(
        Q(role__in=("super_admin", "ceo"))
        | Q(role="manager", user_id=brand.primary_manager_id)
        | Q(role="manager", user_id__in=BrandMember.objects.filter(brand=brand).values("user_id"))
        | Q(role="employee", user_id__in=ProjectMember.objects.filter(project__brand=brand).values("user_id"))
    )
    return candidates.select_related("user")


def _conversation_qs(membership):
    return Conversation.objects.filter(
        Q(project__in=project_detail_qs(membership))
        | Q(brand__in=brand_qs(membership), participants__user_id=membership.user_id)
    ).select_related("project__brand", "brand")


def _chat_summary(conversation, user):
    project = conversation.project
    last = conversation.messages.prefetch_related("attachment_links__attachment").order_by("-created_at", "-id").first()
    cursor = conversation.cursors.filter(user=user).first()
    unread = conversation.messages.exclude(sender=user)
    if cursor and cursor.last_read_at:
        unread = unread.filter(created_at__gt=cursor.last_read_at)
    preview = last.body.strip() if last else ""
    if last and not preview:
        names = [link.attachment.name for link in _live_attachment_links(last.attachment_links.all())]
        preview = names[0] if len(names) == 1 else ("файл илгээлээ" if names else "")
    return {
        "id": str(conversation.id),
        "kind": conversation.kind,
        "title": conversation.title,
        "brand_id": str(conversation.brand_id or project.brand_id),
        "project": {"id": str(project.id), "name": project.name, "brand": project.brand.name} if project else None,
        "read_only": _chat_read_only(conversation),
        "last_message": preview,
        "unread": unread.count(),
    }


def _chat_read_only(conversation):
    project = conversation.project
    # Private chat writes are enabled with the shared message and attachment contract.
    return project is None or project.archived or project.status == "done"


def _validate_chat_users(membership, brand, values):
    if not isinstance(values, list) or len(values) > 100:
        raise ApiError(400, "validation", "Чатын оролцогчид буруу.")
    ids = {_chat_id(value) for value in values}
    ids.add(membership.user_id)
    if set(_chat_participants(membership, brand).filter(user_id__in=ids).values_list("user_id", flat=True)) != ids:
        raise ApiError(404, "not_found", "Чатын оролцогч олдсонгүй.")
    return ids


class ChatListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        rows = [_chat_summary(conversation, request.user) for conversation in _conversation_qs(membership)]
        return Response(page(rows))

    @guard
    def post(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        kind, title = request.data.get("kind"), request.data.get("title", "")
        if kind not in ("direct", "group") or not isinstance(title, str):
            raise ApiError(400, "validation", "Чатын мэдээлэл буруу.")
        title = title.strip()
        brand = brand_qs(membership).filter(pk=_chat_id(request.data.get("brand_id"))).first()
        if brand is None:
            raise ApiError(404, "not_found", "Брэнд олдсонгүй.")
        with transaction.atomic():
            ids = _validate_chat_users(membership, brand, request.data.get("participant_ids"))
            if kind == "direct" and len(ids) == 2 and not title:
                key = ":".join([str(membership.organization_id), *sorted(map(str, ids))])
                conversation, created = Conversation.objects.get_or_create(kind=kind, direct_key=key, defaults={"brand": brand})
                if not created:
                    conversation = _conversation(membership, conversation.pk)
                    _validate_chat_users(membership, conversation.brand, list(ids))
            elif kind == "group" and len(ids) >= 2 and 0 < len(title) <= 120:
                conversation = Conversation.objects.create(kind=kind, brand=brand, title=title)
                created = True
            else:
                raise ApiError(400, "validation", "Чатын мэдээлэл буруу.")
            if created:
                ConversationParticipant.objects.bulk_create([
                    ConversationParticipant(conversation=conversation, user_id=user_id, manages_group=kind == "group" and user_id == request.user.id)
                    for user_id in ids
                ])
        return Response(_chat_summary(conversation, request.user), status=201 if created else 200)


class ChatCandidatesView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        brand = brand_qs(membership).filter(pk=_chat_id(request.GET.get("brand_id"))).first()
        if brand is None:
            raise ApiError(404, "not_found", "Брэнд олдсонгүй.")
        return Response(page([
            {"id": str(row.user_id), "name": row.user.full_name}
            for row in _chat_participants(membership, brand).exclude(user=request.user).order_by("user__first_name", "user_id")
        ]))


class ChatParticipantsView(APIView):
    @guard
    def get(self, request, chat_id):
        membership = membership_for(request.user)
        conversation = _conversation(membership, chat_id)
        if conversation.project_id:
            raise ApiError(404, "not_found", "Чат олдсонгүй.")
        eligible = _chat_participants(membership, conversation.brand).values("user_id")
        return Response(page([
            {"id": str(row.user_id), "name": row.user.full_name, "manages_group": row.manages_group}
            for row in conversation.participants.filter(user_id__in=eligible).select_related("user").order_by("joined_at", "user_id")
        ]))

    @guard
    def put(self, request, chat_id):
        membership = membership_for(request.user)
        with transaction.atomic():
            conversation = _conversation(membership, chat_id, lock=True)
            if conversation.kind != "group" or not conversation.participants.filter(user=request.user, manages_group=True).exists():
                raise ApiError(403, "forbidden", "Чатын оролцогчдыг өөрчлөх эрхгүй.")
            ids = _validate_chat_users(membership, conversation.brand, request.data.get("participant_ids"))
            removed = conversation.participants.exclude(user_id__in=ids)
            conversation.cursors.filter(user_id__in=removed.values("user_id")).delete()
            removed.delete()
            existing = set(conversation.participants.values_list("user_id", flat=True))
            ConversationParticipant.objects.bulk_create([
                ConversationParticipant(conversation=conversation, user_id=user_id) for user_id in ids - existing
            ])
        return Response({"ok": True})


class ChatMessageView(APIView):
    @guard
    def get(self, request, chat_id):
        membership = membership_for(request.user)
        conversation = _conversation(membership, chat_id)
        messages = []
        for row in conversation.messages.select_related("sender").prefetch_related("attachment_links__attachment").order_by("created_at"):
            messages.append(
                {
                    "id": str(row.id),
                    "body": row.body,
                    "sender": person(row.sender),
                    "created_at": row.created_at.isoformat(),
                    "mine": row.sender_id == request.user.id,
                    "attachments": [
                        {
                            "id": str(link.attachment_id),
                            "name": link.attachment.name,
                            "mime": link.attachment.mime,
                            "size": link.attachment.size,
                            "kind": link.attachment.kind,
                        }
                        for link in _live_attachment_links(row.attachment_links.all())
                    ],
                }
            )
        return Response({"id": str(conversation.id), "read_only": _chat_read_only(conversation), "messages": messages})

    @guard
    def post(self, request, chat_id):
        membership = membership_for(request.user)
        conversation = _conversation(membership, chat_id)
        if _chat_read_only(conversation):
            raise ApiError(422, "read_only", "Дууссан төслийн чат зөвхөн уншина.")
        body = (request.data.get("body") or "").strip()
        attachment_ids = request.data.get("attachment_ids") or []
        if not isinstance(attachment_ids, list):
            raise ApiError(400, "validation", "attachment_ids буруу.")
        if not body and not attachment_ids:
            raise ApiError(400, "validation", "Мессеж хоосон байна.")
        with transaction.atomic():
            row = Message.objects.create(conversation=conversation, sender=request.user, body=body)
            for attachment in _visible_attachments_for_ids(membership, attachment_ids):
                _bind_attachment_to_project(attachment, conversation.project)
                MessageAttachment.objects.get_or_create(message=row, attachment=attachment)
        preview = body or "файл илгээлээ"
        for member in conversation.project.members.exclude(user=request.user):
            notify(member.user, "chat", f"{request.user.full_name}: {preview[:80]}", f"/chats?chat={conversation.id}", "")
        return Response(
            {
                "id": str(row.id),
                "body": row.body,
                "sender": person(request.user),
                "created_at": row.created_at.isoformat(),
                "mine": True,
                "attachments": [
                    {"id": str(aid), "name": Attachment.objects.get(id=aid).name}
                    for aid in attachment_ids
                ],
            },
            status=201,
        )


class DeliverableSubmissionListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        qs = DeliverableSubmission.objects.filter(organization=membership.organization).select_related("project", "task").prefetch_related("attachment_links__attachment")
        project_id = request.GET.get("project_id")
        task_id = request.GET.get("task_id")
        if project_id:
            qs = qs.filter(project_id=project_id)
        if task_id:
            qs = qs.filter(task_id=task_id)
        allowed = project_detail_qs(membership)
        qs = qs.filter(project__in=allowed)
        rows = []
        for submission in qs.order_by("-version_number", "-created_at"):
            rows.append(
                {
                    "id": str(submission.id),
                    "kind": submission.kind,
                    "project_id": str(submission.project_id),
                    "task_id": str(submission.task_id) if submission.task_id else None,
                    "approval_id": str(submission.approval_id) if submission.approval_id else None,
                    "version_number": submission.version_number,
                    "note": submission.note,
                    "created_at": submission.created_at.isoformat(),
                    "attachments": [
                        {
                            "attachment_id": str(link.attachment_id),
                            "name": link.attachment.name,
                            "kind": link.attachment.kind,
                            "mime": link.attachment.mime,
                            "size": link.attachment.size,
                            "version": link.attachment.version,
                        }
                        for link in _live_attachment_links(submission.attachment_links.all())
                    ],
                }
            )
        return Response({"results": rows})


class ProjectCompletionFilesView(APIView):
    @guard
    def post(self, request, project_id):
        membership = membership_for(request.user)
        require_permission(membership, "project.schedule.update")
        project = project_detail_qs(membership).filter(id=project_id).first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        attachment_ids = request.data.get("attachment_ids") or []
        if not isinstance(attachment_ids, list) or not attachment_ids:
            raise ApiError(400, "validation", "attachment_ids заавал.")
        note = (request.data.get("note") or "").strip()
        version = (
            DeliverableSubmission.objects.filter(kind="project_completion", project=project).order_by("-version_number").values_list("version_number", flat=True).first()
            or 0
        ) + 1
        with transaction.atomic():
            submission = DeliverableSubmission.objects.create(
                organization=membership.organization,
                kind="project_completion",
                project=project,
                version_number=version,
                note=note,
                created_by=request.user,
            )
            for attachment in _visible_attachments_for_ids(membership, attachment_ids):
                _bind_attachment_to_project(attachment, project, version=version)
                DeliverableSubmissionAttachment.objects.get_or_create(submission=submission, attachment=attachment)
        return Response({"submission_id": str(submission.id), "version_number": version}, status=201)


class ChatReadView(APIView):
    @guard
    def post(self, request, chat_id):
        membership = membership_for(request.user)
        conversation = _conversation(membership, chat_id)
        cursor, _ = ReadCursor.objects.get_or_create(conversation=conversation, user=request.user)
        cursor.last_read_at = timezone.now()
        cursor.save()
        return Response({"ok": True})


def _conversation(membership, chat_id, lock=False):
    require_roles(membership, INTERNAL)
    queryset = _conversation_qs(membership).filter(id=chat_id)
    if lock:
        queryset = queryset.select_for_update(of=("self",))
    conversation = queryset.first()
    if conversation is None:
        raise ApiError(404, "not_found", "Чат олдсонгүй.")
    return conversation


class CalendarView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        projects = project_detail_qs(membership).select_related("brand")
        items = []
        for project in projects:
            items.append({"kind": "project", "id": str(project.id), "title": project.name, "start": project.start_date.isoformat(), "end": project.due_date.isoformat(), "color": project.brand.color})
        tasks = task_qs(membership).filter(parent__isnull=True).select_related("project__brand")
        for task in tasks:
            items.append({"kind": "task", "id": str(task.id), "title": task.title, "start": (task.start_date or task.due_date).isoformat(), "end": task.due_date.isoformat(), "status": task.status})
        events = CalendarEvent.objects.filter(organization=membership.organization).filter(Q(project__isnull=True) | Q(project__in=projects))
        for event in events:
            items.append(
                {
                    "kind": "event",
                    "id": str(event.id),
                    "title": event.title,
                    "start": timezone.localtime(event.starts_at).isoformat(),
                    "end": timezone.localtime(event.ends_at).isoformat(),
                    "project_id": str(event.project_id) if event.project_id else None,
                }
            )
        holidays = [{"date": row.date.isoformat(), "name": row.name} for row in Holiday.objects.filter(organization=membership.organization)]
        return Response({"items": items, "holidays": holidays})


def _parse_event_bounds(data):
    start = parse_datetime(data.get("starts_at") or "")
    end = parse_datetime(data.get("ends_at") or "")
    if start is None or end is None:
        raise ApiError(400, "validation", "Эхлэх ба дуусах цаг заавал.")
    if timezone.is_naive(start):
        start = timezone.make_aware(start, timezone.get_current_timezone())
    if timezone.is_naive(end):
        end = timezone.make_aware(end, timezone.get_current_timezone())
    if end < start:
        raise ApiError(400, "validation", "Дуусах цаг эхлэхээс өмнө байна.")
    return start, end


class EventCreateView(APIView):
    @guard
    def post(self, request):
        membership = membership_for(request.user)
        require_permission(membership, "calendar.update")
        title = (request.data.get("title") or "").strip()
        if not title:
            raise ApiError(400, "validation", "Нэр заавал.")
        start, end = _parse_event_bounds(request.data)
        project = _linked_project(membership, request.data.get("project_id"))
        event = CalendarEvent.objects.create(
            organization=membership.organization,
            project=project,
            title=title,
            description=(request.data.get("description") or "").strip(),
            starts_at=start,
            ends_at=end,
            organizer=request.user,
        )
        return Response({"id": str(event.id), "title": event.title}, status=201)


def _visible_calendar_event(membership, event_id):
    """Org + brand isolation: project-linked events must be in project_detail_qs."""
    event = CalendarEvent.objects.filter(id=event_id, organization=membership.organization).first()
    if event is None:
        raise ApiError(404, "not_found", "Үйл явдал олдсонгүй.")
    if event.project_id and not project_detail_qs(membership).filter(id=event.project_id).exists():
        raise ApiError(404, "not_found", "Үйл явдал олдсонгүй.")
    return event


def _require_calendar_event_mutate(membership, event):
    """Project-less org events: only organizer or SA/CEO may mutate/delete."""
    if event.project_id is not None:
        return
    if membership.role in {"super_admin", "ceo"}:
        return
    if event.organizer_id == membership.user_id:
        return
    raise ApiError(403, "forbidden", "Энэ үйл явдлыг засах эрхгүй.")


class EventDetailView(APIView):
    @guard
    def patch(self, request, event_id):
        membership = membership_for(request.user)
        require_permission(membership, "calendar.update")
        event = _visible_calendar_event(membership, event_id)
        _require_calendar_event_mutate(membership, event)
        if "title" in request.data:
            title = (request.data.get("title") or "").strip()
            if not title:
                raise ApiError(400, "validation", "Нэр заавал.")
            event.title = title
        if "description" in request.data:
            event.description = (request.data.get("description") or "").strip()
        if "starts_at" in request.data or "ends_at" in request.data:
            data = {
                "starts_at": request.data.get("starts_at") or event.starts_at.isoformat(),
                "ends_at": request.data.get("ends_at") or event.ends_at.isoformat(),
            }
            start, end = _parse_event_bounds(data)
            event.starts_at = start
            event.ends_at = end
        if "project_id" in request.data:
            project_id = request.data.get("project_id")
            next_project = None if not project_id else _linked_project(membership, project_id)
            if (next_project.id if next_project else None) != event.project_id:
                managed = managed_brand_qs(membership)
                privileged = membership.role in {"super_admin", "ceo"}
                if event.project_id and not privileged and not managed.filter(id=event.project.brand_id).exists():
                    raise ApiError(403, "forbidden", "Төсөл холбоосыг солих эрхгүй.")
                if next_project is not None and not privileged and not managed.filter(id=next_project.brand_id).exists():
                    raise ApiError(403, "forbidden", "Төсөл холбоосыг солих эрхгүй.")
                if next_project is None and not privileged:
                    if event.project_id is None or not managed.filter(id=event.project.brand_id).exists():
                        raise ApiError(403, "forbidden", "Төсөл салгах эрхгүй.")
            event.project = next_project
        event.save()
        audit(membership, "calendar.update", "calendar_event", event.id, event.title)
        return Response(
            {
                "id": str(event.id),
                "title": event.title,
                "starts_at": timezone.localtime(event.starts_at).isoformat(),
                "ends_at": timezone.localtime(event.ends_at).isoformat(),
                "project_id": str(event.project_id) if event.project_id else None,
            }
        )

    @guard
    def delete(self, request, event_id):
        membership = membership_for(request.user)
        require_permission(membership, "calendar.update")
        event = _visible_calendar_event(membership, event_id)
        _require_calendar_event_mutate(membership, event)
        audit(membership, "calendar.delete", "calendar_event", event.id, event.title)
        event.delete()
        return Response({"id": str(event_id), "deleted": True})


class NotificationListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        qs = Notification.objects.filter(recipient=request.user)
        unread = qs.filter(read_at__isnull=True).count()
        rows = [
            {
                "id": str(row.id),
                "kind": row.kind,
                "message": row.message,
                "url": row.url,
                "read": row.read_at is not None,
                "created_at": row.created_at.isoformat(),
            }
            for row in qs.order_by("-created_at")[:50]
        ]
        return Response({"unread": unread, "results": rows, "role": membership.role})


class NotificationReadView(APIView):
    @guard
    def post(self, request, notification_id=None):
        membership_for(request.user)
        qs = Notification.objects.filter(recipient=request.user, read_at__isnull=True)
        if notification_id:
            qs = qs.filter(id=notification_id)
        qs.update(read_at=timezone.now())
        return Response({"ok": True})


class FinanceSummaryView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        # Finance ledger remains manager-tier; report.write does not unlock money reads.
        require_roles(membership, MANAGERS)
        rows = []
        totals = {key: Decimal("0") for key in ("contract_amount", "received", "receivable", "expense", "profit")}
        for project in project_detail_qs(membership).select_related("brand"):
            numbers = finance_numbers(project)
            for key in totals:
                totals[key] += Decimal(numbers[key])
            rows.append({"project": project_payload(project, membership), **numbers})
        return Response({"totals": {key: money(value) for key, value in totals.items()}, "projects": rows})


class FinanceMutationView(APIView):
    @guard
    def post(self, request, project_id, kind):
        membership = membership_for(request.user)
        require_roles(membership, MANAGERS)
        project = project_detail_qs(membership).filter(id=project_id).first()
        if project is None:
            raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
        if project.archived:
            raise ApiError(422, "archived", "Архивласан төсөлд бүртгэл нэмэхгүй.")
        with transaction.atomic():
            Project.objects.select_for_update().get(pk=project.pk)
            finance, _ = ProjectFinance.objects.select_for_update().get_or_create(project=project)
            if kind == "contract":
                finance.contract_amount = parse_amount(request.data.get("contract_amount"))
                received = Decimal(finance_numbers(project)["received"])
                if finance.contract_amount < received:
                    raise ApiError(422, "overpay", "Гэрээний үнэ төлсөн дүнгээс бага байна.")
                finance.save()
                audit(membership, "finance.contract", "project", project.id, money(finance.contract_amount))
                return Response(finance_numbers(project))
            amount = parse_amount(request.data.get("amount"))
            happened = parse_date(request.data.get("date") or "") or timezone.localdate()
            key = (request.headers.get("Idempotency-Key") or "").strip()
            if key and LedgerEntry.objects.filter(project=project, idempotency_key=key).exists():
                return Response(finance_numbers(project))
            if kind == "payments":
                numbers = finance_numbers(project)
                if amount > Decimal(numbers["receivable"]):
                    raise ApiError(422, "overpay", "Илүү төлбөр бүртгэхгүй.")
                entry_kind = "payment"
            elif kind == "expenses":
                entry_kind = "expense"
            else:
                raise ApiError(404, "not_found", "Үйлдэл олдсонгүй.")
            try:
                LedgerEntry.objects.create(
                    project=project,
                    kind=entry_kind,
                    amount=amount,
                    happened_on=happened,
                    category=(request.data.get("category") or "").strip(),
                    note=(request.data.get("note") or "").strip(),
                    idempotency_key=key,
                    created_by=request.user,
                )
            except IntegrityError:
                return Response(finance_numbers(project))
        audit(membership, f"finance.{entry_kind}", "project", project.id, money(amount))
        return Response(finance_numbers(project), status=201)


class FinanceReverseView(APIView):
    @guard
    def post(self, request, entry_id):
        membership = membership_for(request.user)
        require_roles(membership, MANAGERS)
        reason = (request.data.get("reason") or "").strip()
        if not reason:
            raise ApiError(400, "validation", "Шалтгаан заавал.")
        entry = LedgerEntry.objects.filter(id=entry_id, project__in=project_detail_qs(membership)).first()
        if entry is None:
            raise ApiError(404, "not_found", "Бичлэг олдсонгүй.")
        if entry.reverses_id or LedgerEntry.objects.filter(reverses=entry).exists():
            raise ApiError(409, "conflict", "Энэ бичлэгийг аль хэдийн залруулсан.")
        LedgerEntry.objects.create(
            project=entry.project,
            kind=entry.kind,
            amount=entry.amount,
            happened_on=timezone.localdate(),
            note=reason,
            reverses=entry,
            created_by=request.user,
        )
        audit(membership, "finance.reverse", "ledger", entry.id, reason)
        return Response(finance_numbers(entry.project))


def report_rows(membership, kind, date_from=None, date_to=None):
    projects = project_detail_qs(membership).select_related("brand", "primary_manager")
    if kind == "projects":
        return ["Төсөл", "Брэнд", "Төлөв", "Явц"], [
            [row.name, row.brand.name, row.status, f"{progress_for(row)}%"] for row in projects
        ]
    if kind == "tasks":
        tasks = task_qs(membership).filter(parent__isnull=True).select_related("project", "primary_assignee")
        if date_from:
            tasks = tasks.filter(due_date__gte=date_from)
        if date_to:
            tasks = tasks.filter(due_date__lte=date_to)
        return ["Ажил", "Төсөл", "Төлөв", "Хариуцагч", "Дуусах"], [
            [row.title, row.project.name, row.status, row.primary_assignee.full_name, row.due_date.isoformat()] for row in tasks
        ]
    if kind == "brands":
        return ["Брэнд", "Төлөв", "Менежер", "Төсөл"], [
            [row.name, row.status, row.primary_manager.full_name, row.projects.count()] for row in brand_qs(membership).select_related("primary_manager")
        ]
    if kind == "finance":
        header = ["Төсөл", "Үнэ", "Төлсөн", "Авлага", "Зардал", "Ашиг"]
        body = []
        for project in projects:
            numbers = finance_numbers(project)
            body.append([project.name, numbers["contract_amount"], numbers["received"], numbers["receivable"], numbers["expense"], numbers["profit"]])
        return header, body
    if kind == "employees":
        # Account directory (PII). Callers must already be Super Admin (ReportView).
        # Workload statistics live under kind=workload / rpc_workload — not here.
        header = ["Нэр", "Имэйл", "Эрх", "Төлөв"]
        body = []
        roster = (
            Membership.objects.filter(organization=membership.organization, status="active")
            .exclude(role="client")
            .select_related("user")
            .order_by("user__last_name", "user__first_name", "user__email")
        )
        for row in roster:
            body.append([row.user.full_name, row.user.email, row.role, row.status])
        return header, body
    if kind == "personal":
        tasks = (
            task_qs(membership)
            .filter(parent__isnull=True)
            .filter(Q(primary_assignee=membership.user) | Q(contributors__user=membership.user))
            .distinct()
            .select_related("project", "primary_assignee")
        )
        return ["Ажил", "Төсөл", "Төлөв", "Дуусах", "Цаг"], [
            [row.title, row.project.name, row.status, row.due_date.isoformat(), str(row.estimated_hours)] for row in tasks
        ]
    header = ["Хэсэг", "Нэр", "Утга", "Тэмдэглэл"]
    parts = []
    for label, (columns, body) in (
        ("Төсөл", report_rows(membership, "projects")),
        ("Санхүү", report_rows(membership, "finance")),
    ):
        for row in body:
            parts.append([label, row[0], row[2] if len(row) > 2 else "", row[1] if len(row) > 1 else ""])
    return header, parts


def _plain_report_text(html):
    return re.sub(r"<[^>]+>", " ", html or "").strip()


def _written_report_visible_qs(membership):
    qs = WrittenReport.objects.filter(organization=membership.organization)
    if membership.role in {"super_admin", "ceo"}:
        return qs
    if membership.role == "manager":
        projects = project_detail_qs(membership)
        # Drafts are author-private; managers only see non-draft project-scoped reports
        # in brands they manage. Unscoped work reports are exec/author-only (no
        # author-overlap heuristic — multi-brand authors would cross brand walls).
        scoped = Q(author=membership.user) | (Q(project__in=projects) & ~Q(status="draft"))
        return qs.filter(scoped).distinct()
    return qs.filter(author=membership.user)


def _snapshot_written_report(report, user, note=""):
    WrittenReportVersion.objects.update_or_create(
        report=report,
        version_number=report.current_version,
        defaults={
            "title": report.title,
            "body_html": report.body_html,
            "body_doc": report.body_doc or {},
            "status": report.status,
            "note": note,
            "created_by": user,
        },
    )


def _written_report_payload(report, detailed=False):
    data = {
        "id": str(report.id),
        "kind": report.kind,
        "status": report.status,
        "title": report.title,
        "project_id": str(report.project_id) if report.project_id else None,
        "author_id": str(report.author_id),
        "current_version": report.current_version,
        "submitted_at": report.submitted_at.isoformat() if report.submitted_at else None,
        "approved_at": report.approved_at.isoformat() if report.approved_at else None,
        "published_to_management": report.published_to_management,
        "updated_at": report.updated_at.isoformat(),
        "created_at": report.created_at.isoformat(),
        "revision_reason": report.revision_reason,
    }
    if detailed:
        data.update(
            {
                "body_html": report.body_html,
                "body_doc": report.body_doc or {},
                "task_id": str(report.task_id) if report.task_id else None,
                "approved_by_id": str(report.approved_by_id) if report.approved_by_id else None,
                "versions": [
                    {
                        "id": str(row.id),
                        "version_number": row.version_number,
                        "title": row.title,
                        "body_html": row.body_html,
                        "body_doc": row.body_doc or {},
                        "status": row.status,
                        "note": row.note,
                        "created_by_id": str(row.created_by_id),
                        "created_at": row.created_at.isoformat(),
                    }
                    for row in report.versions.order_by("-version_number")
                ],
                "attachments": [
                    {
                        "attachment_id": str(row.attachment_id),
                        "name": row.attachment.name,
                        "kind": row.attachment.kind,
                        "size": row.attachment.size,
                    }
                    for row in _live_attachment_links(
                        report.attachment_links.select_related("attachment").order_by("attachment__name")
                    )
                ],
                "decisions": [
                    {
                        "id": str(row.id),
                        "action": row.action,
                        "reason": row.reason,
                        "actor_id": str(row.actor_id),
                        "created_at": row.created_at.isoformat(),
                    }
                    for row in report.decisions.order_by("-created_at")
                ],
            }
        )
    return data


class WrittenReportListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        scope = (request.GET.get("scope") or "mine").lower()
        qs = _written_report_visible_qs(membership)
        if scope == "mine":
            qs = qs.filter(author=membership.user)
        elif scope == "inbox":
            if not (has_permission(membership, "report.approve") or has_permission(membership, "project.approve")):
                raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
            qs = qs.filter(status="submitted").exclude(author=membership.user)
        elif scope == "management":
            if not (
                has_permission(membership, "report.approve")
                or has_permission(membership, "project.approve")
                or membership.role in MANAGERS
            ):
                raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
            qs = qs.filter(status="approved", published_to_management=True)
        return Response({"results": [_written_report_payload(row) for row in qs.order_by("-updated_at")[:200]]})

    @guard
    def post(self, request):
        membership = membership_for(request.user)
        require_permission(membership, "report.write")
        kind = (request.data.get("kind") or "work").strip()
        if kind not in {"work", "project_completion"}:
            raise ApiError(400, "validation", "Төрөл буруу.")
        if kind == "project_completion":
            require_permission(membership, "project.schedule.update")
        project = _linked_project(membership, request.data.get("project_id")) if request.data.get("project_id") else None
        if kind == "project_completion" and project is None:
            raise ApiError(400, "validation", "Төсөл заавал.")
        report = WrittenReport.objects.create(
            organization=membership.organization,
            kind=kind,
            status="draft",
            title=(request.data.get("title") or "").strip(),
            body_html=request.data.get("body_html") or "",
            body_doc=request.data.get("body_doc") or {},
            project=project,
            author=request.user,
        )
        _snapshot_written_report(report, request.user, "created")
        return Response(_written_report_payload(report, detailed=True), status=201)

    @guard
    def patch(self, request):
        membership = membership_for(request.user)
        require_permission(membership, "report.write")
        report = _written_report_visible_qs(membership).filter(id=request.data.get("id")).first()
        if report is None:
            raise ApiError(404, "not_found", "Тайлан олдсонгүй.")
        if report.author_id != request.user.id and membership.role != "super_admin":
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        if report.status not in {"draft", "revision"}:
            raise ApiError(422, "invalid_state", "Зөвхөн ноорог/засварыг засана.")
        if "title" in request.data:
            report.title = (request.data.get("title") or "").strip()
        if "body_html" in request.data:
            report.body_html = request.data.get("body_html") or ""
        if "body_doc" in request.data:
            report.body_doc = request.data.get("body_doc") or {}
        if "project_id" in request.data:
            report.project = _linked_project(membership, request.data.get("project_id")) if request.data.get("project_id") else None
        report.save()
        _snapshot_written_report(report, request.user, "autosave")
        return Response(
            {
                "id": str(report.id),
                "status": report.status,
                "current_version": report.current_version,
                "updated_at": report.updated_at.isoformat(),
            }
        )


class WrittenReportDetailView(APIView):
    @guard
    def get(self, request, report_id):
        membership = membership_for(request.user)
        report = _written_report_visible_qs(membership).filter(id=report_id).first()
        if report is None:
            raise ApiError(404, "not_found", "Тайлан олдсонгүй.")
        return Response(_written_report_payload(report, detailed=True))


class WrittenReportSubmitView(APIView):
    @guard
    def post(self, request, report_id):
        membership = membership_for(request.user)
        require_permission(membership, "report.write")
        report = _written_report_visible_qs(membership).filter(id=report_id).first()
        if report is None:
            raise ApiError(404, "not_found", "Тайлан олдсонгүй.")
        if report.author_id != request.user.id and membership.role != "super_admin":
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        if report.status not in {"draft", "revision"}:
            raise ApiError(422, "invalid_state", "Зөвхөн ноорог/засварыг илгээнэ.")
        if not report.title.strip():
            raise ApiError(400, "validation", "Гарчиг заавал.")
        if len(_plain_report_text(report.body_html)) < 20:
            raise ApiError(400, "validation", "Тайлан бичнэ үү — файл тайланг орлохгүй.")
        if report.kind == "project_completion" and report.project_id is None:
            raise ApiError(400, "validation", "Төсөл заавал.")
        with transaction.atomic():
            locked = (
                WrittenReport.objects.select_for_update()
                .select_related("project")
                .filter(pk=report.pk)
                .first()
            )
            if locked is None or locked.status not in {"draft", "revision"}:
                raise ApiError(422, "invalid_state", "Зөвхөн ноорог/засварыг илгээнэ.")
            project = locked.project
            if locked.kind == "project_completion":
                if project is None or project.archived:
                    raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
                if project.status in {"in_progress", "revision"}:
                    # Same gates as rpc_project_request_completion (atomic with submit).
                    require_permission(membership, "project.schedule.update")
                    if Task.objects.filter(project=project, parent__isnull=True, archived=False).exclude(status="done").exists():
                        raise ApiError(422, "open_tasks", "Дуусаагүй ажилтай тул илгээхгүй.")
                    if Approval.objects.filter(task__project=project, status="pending").exists():
                        raise ApiError(422, "pending_approval", "Хүлээгдэж буй хяналттай тул илгээхгүй.")
                elif project.status not in {"review", "done"}:
                    raise ApiError(422, "invalid_state", "Төслийн төлөв буруу.")
            locked.status = "submitted"
            locked.submitted_at = timezone.now()
            locked.current_version += 1
            locked.revision_reason = ""
            locked.save()
            _snapshot_written_report(locked, request.user, "submitted")
            WrittenReportDecision.objects.create(
                report=locked, action="submit", reason="", actor=request.user
            )
            audit(membership, "report.submit", "written_report", locked.id, locked.title)
            if (
                locked.kind == "project_completion"
                and project
                and project.status in {"in_progress", "revision"}
                and not project.archived
            ):
                project.status = "review"
                project.save(update_fields=["status", "updated_at"])
            report = locked
        notify(request.user, "report.submitted", f"Тайлан илгээгдлээ: {report.title[:80]}", f"/reports?report={report.id}", "")
        return Response(_written_report_payload(report, detailed=True))


class WrittenReportDecideView(APIView):
    @guard
    def post(self, request, report_id):
        membership = membership_for(request.user)
        report = _written_report_visible_qs(membership).filter(id=report_id).first()
        if report is None:
            raise ApiError(404, "not_found", "Тайлан олдсонгүй.")
        if report.author_id == request.user.id and membership.role != "super_admin":
            raise ApiError(403, "self_approval", "Өөрийн тайланг батлахгүй.")
        if report.status != "submitted":
            raise ApiError(422, "invalid_state", "Зөвхөн илгээсэн тайланг шийднэ.")
        action = (request.data.get("action") or "").strip().replace("-", "_")
        if report.kind == "project_completion":
            require_permission(membership, "project.approve")
        else:
            require_permission(membership, "report.approve")
        with transaction.atomic():
            locked = (
                WrittenReport.objects.select_for_update()
                .select_related("project", "author")
                .filter(pk=report.pk)
                .first()
            )
            if locked is None or locked.status != "submitted":
                raise ApiError(422, "invalid_state", "Зөвхөн илгээсэн тайланг шийднэ.")
            if action == "request_revision":
                reason = (request.data.get("reason") or "").strip()
                if not reason:
                    raise ApiError(400, "validation", "Шалтгаан заавал.")
                locked.status = "revision"
                locked.revision_reason = reason[:500]
                locked.current_version += 1
                locked.save()
                _snapshot_written_report(locked, request.user, "revision_requested")
                WrittenReportDecision.objects.create(
                    report=locked, action="request_revision", reason=reason[:500], actor=request.user
                )
                audit(membership, "report.request_revision", "written_report", locked.id, reason[:200])
                if locked.kind == "project_completion" and locked.project_id:
                    project = locked.project
                    if project and project.status == "review" and not project.archived:
                        project.status = "revision"
                        project.save(update_fields=["status", "updated_at"])
                report = locked
            elif action == "approve":
                if locked.kind == "project_completion" and locked.project_id:
                    project = locked.project
                    if project is None or project.archived:
                        raise ApiError(404, "not_found", "Төсөл олдсонгүй.")
                    if project.status != "review":
                        raise ApiError(422, "invalid_state", "Зөвхөн хяналтын төслийг дуусгана.")
                    if Task.objects.filter(project=project, parent__isnull=True, archived=False).exclude(status="done").exists():
                        raise ApiError(422, "open_tasks", "Дуусаагүй ажилтай тул хаахгүй.")
                    project.status = "done"
                    project.completed_at = timezone.now()
                    project.save(update_fields=["status", "completed_at", "updated_at"])
                locked.status = "approved"
                locked.approved_at = timezone.now()
                locked.approved_by = request.user
                locked.published_to_management = True
                locked.current_version += 1
                locked.save()
                _snapshot_written_report(locked, request.user, "approved")
                WrittenReportDecision.objects.create(report=locked, action="approve", reason="", actor=request.user)
                audit(membership, "report.approve", "written_report", locked.id, locked.title)
                report = locked
            else:
                raise ApiError(400, "validation", "Үйлдэл буруу.")
        if action == "request_revision":
            notify(report.author, "report.revision", f"Тайланд засвар шаардлагатай: {report.title[:80]}", f"/reports?report={report.id}", "")
        else:
            notify(report.author, "report.approved", f"Тайлан батлагдлаа: {report.title[:80]}", f"/reports?report={report.id}", "")
        return Response(_written_report_payload(report, detailed=True))


class WrittenReportAttachmentView(APIView):
    @guard
    def post(self, request, report_id):
        membership = membership_for(request.user)
        require_permission(membership, "report.write")
        report = _written_report_visible_qs(membership).filter(id=report_id).select_related("project").first()
        if not report:
            raise ApiError(404, "not_found", "Тайлан олдсонгүй.")
        if report.author_id != request.user.id and membership.role != "super_admin":
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        if report.status not in {"draft", "revision"}:
            raise ApiError(400, "invalid_state", "Зөвхөн ноорог/засвар дээр файл холбоно.")
        attachment = _visible_attachment(membership, request.data.get("attachment_id"))
        if not attachment or attachment.archived:
            raise ApiError(404, "not_found", "Файл олдсонгүй.")
        if report.project_id:
            _bind_attachment_to_project(attachment, report.project)
        elif attachment.project_id or attachment.brand_id:
            # Unscoped work reports may only link unscoped attachments.
            raise ApiError(403, "forbidden", "Өөр брэндийн файлыг холбохгүй.")
        WrittenReportAttachment.objects.get_or_create(report=report, attachment=attachment)
        return Response(_written_report_payload(report, detailed=True))

    @guard
    def delete(self, request, report_id, attachment_id):
        membership = membership_for(request.user)
        require_permission(membership, "report.write")
        report = _written_report_visible_qs(membership).filter(id=report_id).first()
        if not report:
            raise ApiError(404, "not_found", "Тайлан олдсонгүй.")
        if report.author_id != request.user.id and membership.role != "super_admin":
            raise ApiError(403, "forbidden", "Энэ үйлдэлд эрхгүй.")
        if report.status not in {"draft", "revision"}:
            raise ApiError(400, "invalid_state", "Зөвхөн ноорог/засвар дээр файл салгадаг.")
        WrittenReportAttachment.objects.filter(report=report, attachment_id=attachment_id).delete()
        return Response(_written_report_payload(report, detailed=True))


class ReportView(APIView):
    @guard
    def get(self, request, kind):
        membership = membership_for(request.user)
        # Match SPA: employees with report.write get projects/tasks/personal only.
        # Finance-bearing and org-wide kinds stay manager-tier.
        if kind == "personal":
            require_roles(membership, INTERNAL)
        elif kind in {"projects", "tasks"}:
            require_permission(membership, "report.write")
        elif kind == "employees":
            # Account directory PII — Super Admin + AAL2 (parity with rpc_report_employees_directory).
            require_roles(membership, {"super_admin"})
            require_privileged_mfa(membership)
        elif kind in {"brands", "finance", "combined"}:
            require_roles(membership, MANAGERS)
        else:
            raise ApiError(404, "not_found", "Тайлан олдсонгүй.")
        date_from = parse_date(request.GET.get("date_from") or "")
        date_to = parse_date(request.GET.get("date_to") or "")
        header, body = report_rows(membership, kind, date_from, date_to)
        export = request.GET.get("format")
        if export in {"xlsx", "pdf"}:
            audit(membership, "report.export", "report", kind, export)
            if export == "xlsx":
                return xlsx_response(header, body, kind)
            return pdf_response(header, body, kind, membership.organization.name)
        return Response({"title": kind, "header": header, "rows": body, "generated_at": timezone.now().isoformat()})


def safe_text(value):
    text = "" if value is None else str(value)
    if text[:1] in ("=", "+", "-", "@"):
        return "'" + text
    return text


def xlsx_response(header, body, kind):
    book = Workbook()
    sheet = book.active
    sheet.title = kind[:31]
    sheet.append([safe_text(cell) for cell in header])
    for row in body:
        sheet.append([safe_text(cell) for cell in row])
    buffer = io.BytesIO()
    book.save(buffer)
    buffer.seek(0)
    response = HttpResponse(buffer.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    response["Content-Disposition"] = f'attachment; filename="memento-{kind}.xlsx"'
    return response


def pdf_response(header, body, kind, org_name):
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setFont(PDF_FONT, 14)
    pdf.drawString(40, 800, f"MEMENTO OS — {org_name}")
    pdf.setFont(PDF_FONT, 10)
    pdf.drawString(40, 782, f"{kind} · {timezone.localtime().strftime('%Y-%m-%d %H:%M')}")
    y = 754
    pdf.setFont(PDF_FONT, 8)
    for line in [" | ".join(safe_text(cell) for cell in header), *[" | ".join(safe_text(cell) for cell in row) for row in body]]:
        if y < 40:
            pdf.showPage()
            pdf.setFont(PDF_FONT, 8)
            y = 800
        pdf.drawString(40, y, line[:140])
        y -= 14
    pdf.save()
    buffer.seek(0)
    response = HttpResponse(buffer.getvalue(), content_type="application/pdf")
    response["Content-Disposition"] = f'attachment; filename="memento-{kind}.pdf"'
    return response


class PeopleView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        profiles = EmployeeProfile.objects.filter(organization=membership.organization).select_related("user", "department")
        if membership.role == "employee":
            profiles = profiles.filter(user=request.user)
        rows = []
        for profile in profiles:
            tasks = Task.objects.filter(primary_assignee=profile.user, parent__isnull=True, archived=False, project__organization=membership.organization)
            if membership.role == "manager":
                tasks = tasks.filter(project__in=project_detail_qs(membership))
            open_tasks = tasks.exclude(status="done")
            hours = sum((row.estimated_hours for row in open_tasks), Decimal("0"))
            percent = None if not profile.weekly_hours else round(float(hours) * 100 / profile.weekly_hours)
            rows.append(
                {
                    "id": str(profile.user_id),
                    "name": profile.user.full_name,
                    "email": profile.user.email,
                    "position": profile.position,
                    "department": profile.department.name if profile.department_id else "",
                    "employment_type": profile.employment_type,
                    "employment_status": profile.employment_status,
                    "skills": profile.skills,
                    "weekly_hours": profile.weekly_hours,
                    "open_tasks": open_tasks.count(),
                    "done_tasks": tasks.filter(status="done").count(),
                    "workload_percent": percent,
                    "role": Membership.objects.filter(user=profile.user, organization=membership.organization).values_list("role", flat=True).first(),
                }
            )
        teams = [{"id": str(team.id), "name": team.name, "members": [person(user) for user in team.members.all()]} for team in Team.objects.filter(organization=membership.organization, archived=False)]
        departments = [{"id": str(row.id), "name": row.name} for row in Department.objects.filter(organization=membership.organization, archived=False)]
        return Response({"results": rows, "teams": teams, "departments": departments})


class OrganizationSettingsView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        org = membership.organization
        return Response(
            {
                "name": org.name,
                "email": org.email,
                "phone": org.phone,
                "address": org.address,
                "website": org.website,
                "timezone": org.timezone,
                "currency": org.currency,
                "language": org.language,
                "primary_color": org.primary_color,
                **(
                    {"storage": storage_usage(org)}
                    if membership.role in {"super_admin", "ceo"}
                    else {}
                ),
            }
        )

    @guard
    def patch(self, request):
        membership = membership_for(request.user)
        require_roles(membership, {"super_admin", "ceo"})
        org = membership.organization
        for field in ("name", "email", "phone", "address", "website", "primary_color"):
            if field in request.data:
                setattr(org, field, request.data.get(field) or "")
        org.save()
        audit(membership, "settings.organization", "organization", org.id, org.name)
        return self.get(request)


class AuditListView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, {"super_admin"})
        rows = [
            {
                "id": str(row.id),
                "action": row.action,
                "message": row.message,
                "actor": row.actor.full_name if row.actor_id else "",
                "created_at": row.created_at.isoformat(),
            }
            for row in AuditLog.objects.filter(organization=membership.organization).select_related("actor").order_by("-created_at")[:100]
        ]
        return Response(page(rows))


class RegistrationQueueView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, {"super_admin"})
        rows = [
            {
                "id": str(row.id),
                "status": row.status,
                "name": row.user.full_name,
                "email": row.user.email,
                "created_at": row.created_at.isoformat(),
                "reason": row.reason,
            }
            for row in RegistrationRequest.objects.filter(organization=membership.organization).select_related("user")
        ]
        return Response(page(rows))


class RegistrationDecisionView(APIView):
    @guard
    def post(self, request, request_id, action):
        membership = membership_for(request.user)
        require_roles(membership, {"super_admin"})
        # Parity with rpc_registration_decide → admin_require_super_mfa().
        require_privileged_mfa(membership)
        row = RegistrationRequest.objects.filter(organization=membership.organization, id=request_id, status="pending").select_related("user").first()
        if row is None:
            raise ApiError(404, "not_found", "Хүсэлт олдсонгүй.")
        if action == "reject":
            reason = (request.data.get("reason") or "").strip()
            if not reason:
                raise ApiError(400, "validation", "Шалтгаан заавал.")
            row.status = "rejected"
            row.reason = reason
        elif action == "approve":
            role = request.data.get("role") or "employee"
            if role not in {"employee", "manager", "client", "ceo"}:
                raise ApiError(400, "validation", "Эрх буруу байна.")
            row.status = "approved"
            row.assigned_role = role
            Membership.objects.update_or_create(
                user=row.user,
                organization=membership.organization,
                defaults={"role": role, "status": "active"},
            )
            if role != "client":
                EmployeeProfile.objects.get_or_create(user=row.user, defaults={"organization": membership.organization, "position": "Ажилтан"})
            if role == "client" and request.data.get("brand_id"):
                brand = Brand.objects.filter(organization=membership.organization, id=request.data["brand_id"]).first()
                if brand:
                    ClientBrand.objects.get_or_create(brand=brand, user=row.user)
        else:
            raise ApiError(404, "not_found", "Үйлдэл олдсонгүй.")
        row.decided_by = request.user
        row.decided_at = timezone.now()
        row.save()
        audit(membership, f"registration.{action}", "registration", row.id, row.user.email)
        notify(row.user, "registration", "Бүртгэлийн хүсэлтийн шийдвэр гарлаа.", "/login", f"reg:{row.id}")
        return Response({"status": row.status})


class BackupView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, {"super_admin"})
        rows = [
            {"id": str(row.id), "status": row.status, "created_at": row.created_at.isoformat(), "path": row.path}
            for row in BackupRecord.objects.filter(organization=membership.organization).order_by("-created_at")
        ]
        return Response(page(rows))

    @guard
    def post(self, request):
        membership = membership_for(request.user)
        require_roles(membership, {"super_admin"})
        from django.conf import settings
        from django.core.management import call_command

        settings.BACKUP_ROOT.mkdir(parents=True, exist_ok=True)
        stamp = timezone.localtime().strftime("%Y%m%d-%H%M%S")
        path = settings.BACKUP_ROOT / f"memento-{stamp}.json"
        with path.open("w", encoding="utf-8") as handle:
            call_command("dumpdata", "accounts", "domain", stdout=handle)
        record = BackupRecord.objects.create(organization=membership.organization, created_by=request.user, path=str(path), status="completed")
        audit(membership, "backup.create", "backup", record.id, path.name)
        return Response({"id": str(record.id), "status": record.status, "path": record.path}, status=201)


class ClientPortalView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, {"client"})
        materials = Attachment.objects.filter(shared_with=request.user, archived=False).select_related("brand", "project")
        brands = ClientBrand.objects.filter(user=request.user).select_related("brand")
        return Response(
            {
                "brands": [{"id": str(row.brand_id), "name": row.brand.name, "color": row.brand.color} for row in brands],
                "materials": [client_material(row) for row in materials],
                "feedback_count": ClientFeedback.objects.filter(author=request.user).count(),
            }
        )


class ClientMaterialView(APIView):
    @guard
    def get(self, request, attachment_id):
        membership = membership_for(request.user)
        require_roles(membership, {"client"})
        row = Attachment.objects.filter(id=attachment_id, shared_with=request.user, archived=False).first()
        if row is None:
            raise ApiError(404, "not_found", "Материал олдсонгүй.")
        payload = client_material(row)
        payload["feedback"] = [
            {"id": str(item.id), "kind": item.kind, "body": item.body, "created_at": item.created_at.isoformat()}
            for item in row.feedback.filter(author=request.user)
        ]
        return Response(payload)


class ClientFeedbackView(APIView):
    @guard
    def post(self, request, attachment_id):
        membership = membership_for(request.user)
        require_roles(membership, {"client"})
        row = Attachment.objects.filter(id=attachment_id, shared_with=request.user, archived=False).select_related("brand").first()
        if row is None:
            raise ApiError(404, "not_found", "Материал олдсонгүй.")
        body = (request.data.get("body") or "").strip()
        kind = request.data.get("type") or "feedback"
        if kind not in {"feedback", "revision"} or not body:
            raise ApiError(400, "validation", "Төрөл ба текст заавал.")
        before = list(Task.objects.filter(project=row.project).values_list("status", flat=True)) if row.project_id else []
        item = ClientFeedback.objects.create(attachment=row, author=request.user, kind=kind, body=body)
        if row.brand_id:
            notify(row.brand.primary_manager, "client_feedback", f"Харилцагч «{row.name}» дээр санал үлдээлээ.", "/attachments", f"feedback:{item.id}")
        after = list(Task.objects.filter(project=row.project).values_list("status", flat=True)) if row.project_id else []
        if before != after:
            raise ApiError(500, "invariant", "Санал ажлын төлөвийг өөрчилсөн.")
        return Response({"id": str(item.id), "kind": item.kind, "body": item.body}, status=201)

    @guard
    def get(self, request, attachment_id=None):
        membership = membership_for(request.user)
        require_roles(membership, {"client"})
        rows = ClientFeedback.objects.filter(author=request.user).select_related("attachment")
        return Response(
            page(
                [
                    {"id": str(row.id), "kind": row.kind, "body": row.body, "material": row.attachment.name, "created_at": row.created_at.isoformat()}
                    for row in rows
                ]
            )
        )


def client_material(row):
    return {
        "id": str(row.id),
        "name": row.name,
        "description": row.description,
        "kind": row.kind,
        "url": row.external_url if row.kind == "link" else "",
        "version": row.version,
        "brand": row.brand.name if row.brand_id else "",
        "project": row.project.name if row.project_id else "",
        "created_at": row.created_at.isoformat(),
    }


class DirectoryView(APIView):
    """Active internal users for assignment pickers."""

    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL | {"client"})
        if membership.role == "client":
            raise ApiError(403, "forbidden", "Эрхгүй.")
        brand_id = (request.GET.get("brand_id") or "").strip() or None
        if brand_id:
            if not (has_permission(membership, "task.assign") or has_permission(membership, "project.create")):
                raise ApiError(403, "forbidden", "Эрхгүй.")
            _require_managed_brand(membership, brand_id)
            members = _eligible_memberships(membership, brand_id)
        else:
            members = Membership.objects.filter(organization=membership.organization, status="active").exclude(role="client").select_related("user")
        clients = []
        if membership.role in MANAGERS:
            rows = Membership.objects.filter(organization=membership.organization, status="active", role="client").select_related("user")
            for row in rows:
                brand_ids = [str(brand_id) for brand_id in ClientBrand.objects.filter(user=row.user).values_list("brand_id", flat=True)]
                clients.append({**person(row.user), "brand_ids": brand_ids})
        return Response(
            {
                "people": [{**person(row.user), "role": row.role} for row in members],
                "clients": clients,
            }
        )


class WorkloadView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        granularity = (request.GET.get("granularity") or "month").strip()
        anchor = parse_date(request.GET.get("anchor") or "") or timezone.localdate()
        brand = (request.GET.get("brand") or "").strip() or None
        if brand and brand.lower() in {"all brands", "all"}:
            brand = None
        person_id = (request.GET.get("person") or "").strip() or None
        return Response(build_workload(membership, granularity=granularity, anchor=anchor, brand=brand, person_id=person_id))


class WorkloadDetailView(APIView):
    @guard
    def get(self, request):
        membership = membership_for(request.user)
        require_roles(membership, INTERNAL)
        person_id = (request.GET.get("person") or "").strip()
        day = parse_date(request.GET.get("day") or "")
        granularity = (request.GET.get("granularity") or "day").strip()
        brand = (request.GET.get("brand") or "").strip() or None
        if brand and brand.lower() in {"all brands", "all"}:
            brand = None
        if not person_id or day is None:
            raise ApiError(400, "validation", "person болон day заавал.")
        return Response(build_workload_detail(membership, person_id=person_id, day=day, granularity=granularity, brand=brand))
