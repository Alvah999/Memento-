import uuid
from decimal import Decimal

from django.conf import settings
from django.db import models


def uid():
    return uuid.uuid4()


class Organization(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    name = models.CharField(max_length=200)
    slug = models.SlugField(unique=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=40, blank=True)
    address = models.CharField(max_length=300, blank=True)
    website = models.URLField(blank=True)
    timezone = models.CharField(max_length=64, default="Asia/Ulaanbaatar")
    currency = models.CharField(max_length=8, default="MNT")
    language = models.CharField(max_length=8, default="mn")
    primary_color = models.CharField(max_length=16, default="#c2410c")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class Membership(models.Model):
    ROLES = [
        ("super_admin", "Super Admin"),
        ("ceo", "CEO"),
        ("manager", "Manager"),
        ("employee", "Employee"),
        ("client", "Client"),
    ]
    STATUSES = [
        ("active", "Active"),
        ("suspended", "Suspended"),
        ("deactivated", "Deactivated"),
    ]
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="memberships")
    role = models.CharField(max_length=20, choices=ROLES)
    status = models.CharField(max_length=20, choices=STATUSES, default="active")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("user", "organization")]


class RegistrationRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="registration_requests")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE)
    status = models.CharField(max_length=20, default="pending")
    assigned_role = models.CharField(max_length=20, blank=True)
    reason = models.TextField(blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)


class Department(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="departments")
    name = models.CharField(max_length=120)
    archived = models.BooleanField(default=False)


class EmployeeProfile(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE)
    position = models.CharField(max_length=120, blank=True)
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.SET_NULL)
    employment_type = models.CharField(max_length=20, default="full_time")
    employment_status = models.CharField(max_length=20, default="active")
    weekly_hours = models.PositiveIntegerField(default=40)
    hire_date = models.DateField(null=True, blank=True)
    skills = models.CharField(max_length=240, blank=True)


class Team(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="teams")
    department = models.ForeignKey(Department, null=True, blank=True, on_delete=models.SET_NULL)
    name = models.CharField(max_length=120)
    lead = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    archived = models.BooleanField(default=False)
    members = models.ManyToManyField(settings.AUTH_USER_MODEL, blank=True, related_name="teams")


class Brand(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="brands")
    name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    client_name = models.CharField(max_length=160)
    contact_email = models.EmailField(blank=True)
    contact_phone = models.CharField(max_length=40, blank=True)
    primary_manager = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="managed_brands")
    status = models.CharField(max_length=20, default="active")
    color = models.CharField(max_length=16, default="#c2410c")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class BrandMember(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    brand = models.ForeignKey(Brand, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    responsibility = models.CharField(max_length=160, blank=True)

    class Meta:
        unique_together = [("brand", "user")]


class ClientBrand(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    brand = models.ForeignKey(Brand, on_delete=models.CASCADE, related_name="client_links")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="client_brands")

    class Meta:
        unique_together = [("brand", "user")]


class Project(models.Model):
    # Lifecycle: planned(Pending) → in_progress(Active) → review → done(Completed);
    # review → revision → review. completed history is preserved (status=done).
    STATUSES = [
        ("planned", "Pending"),
        ("in_progress", "Active"),
        ("review", "Review"),
        ("revision", "Revisions required"),
        ("done", "Completed"),
    ]
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="projects")
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT, related_name="projects")
    name = models.CharField(max_length=180)
    description = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUSES, default="planned")
    priority = models.CharField(max_length=20, default="medium")
    start_date = models.DateField()
    due_date = models.DateField()
    primary_manager = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="managed_projects")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    completed_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    recurrence_rule_id = models.UUIDField(null=True, blank=True)
    recurrence_parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="recurrence_children"
    )
    recurrence_occurrence_date = models.DateField(null=True, blank=True)
    intake_fingerprint = models.CharField(max_length=64, blank=True, default="", editable=False)
    archived = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class ProjectIntakeDraft(models.Model):
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    version = models.PositiveBigIntegerField()
    payload = models.JSONField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["organization", "owner"], name="unique_project_intake_draft")]


class ProjectMember(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    project_role = models.CharField(max_length=40, default="member")
    responsibility = models.CharField(max_length=160, blank=True)

    class Meta:
        unique_together = [("project", "user")]


class Task(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="tasks")
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.CASCADE, related_name="subtasks")
    sort_order = models.PositiveIntegerField(default=0)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    status = models.CharField(max_length=20, default="todo")
    priority = models.CharField(max_length=20, default="medium")
    start_date = models.DateField(null=True, blank=True)
    due_date = models.DateField()
    estimated_hours = models.DecimalField(max_digits=6, decimal_places=1, default=Decimal("0"))
    primary_assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="assigned_tasks"
    )
    archived = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class TaskContributor(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="contributors")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)

    class Meta:
        unique_together = [("task", "user")]


class ChecklistItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="checklist")
    title = models.CharField(max_length=200)
    is_done = models.BooleanField(default=False)
    required = models.BooleanField(default=True)


class Comment(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)


class Approval(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="approvals")
    status = models.CharField(max_length=20, default="pending")
    reason = models.TextField(blank=True)
    comment = models.TextField(blank=True)
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["task"],
                condition=models.Q(status="pending"),
                name="one_pending_approval_per_task",
            )
        ]


def blob_upload_path(instance, filename):
    return f"blobs/{instance.organization_id}/{instance.content_sha256[:2]}/{filename}"


class FileBlob(models.Model):
    """One stored object per organization and content hash. Access is on Attachment, not here."""

    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="file_blobs")
    content_sha256 = models.CharField(max_length=64)
    size = models.PositiveIntegerField(default=0)
    file = models.FileField(upload_to=blob_upload_path, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "content_sha256"], name="fileblob_org_sha256"),
        ]


class Attachment(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="attachments")
    blob = models.ForeignKey(FileBlob, null=True, blank=True, on_delete=models.PROTECT, related_name="attachments")
    brand = models.ForeignKey(Brand, null=True, blank=True, on_delete=models.CASCADE, related_name="attachments")
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.CASCADE, related_name="attachments")
    task = models.ForeignKey(Task, null=True, blank=True, on_delete=models.CASCADE, related_name="attachments")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    kind = models.CharField(max_length=20, default="link")
    file = models.FileField(upload_to="attachments/%Y/%m/", blank=True)
    external_url = models.URLField(blank=True)
    mime = models.CharField(max_length=120, blank=True)
    size = models.PositiveIntegerField(default=0)
    version = models.PositiveIntegerField(default=1)
    archived = models.BooleanField(default=False)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    shared_with = models.ManyToManyField(settings.AUTH_USER_MODEL, blank=True, related_name="shared_attachments")
    created_at = models.DateTimeField(auto_now_add=True)


class Conversation(models.Model):
    KINDS = [("project", "Project"), ("direct", "Private"), ("group", "Group")]
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    project = models.OneToOneField(Project, null=True, blank=True, on_delete=models.CASCADE, related_name="conversation")
    kind = models.CharField(max_length=10, choices=KINDS, default="project")
    brand = models.ForeignKey(Brand, null=True, blank=True, on_delete=models.PROTECT)
    title = models.CharField(max_length=120, blank=True)
    direct_key = models.CharField(max_length=112, null=True, blank=True, unique=True, editable=False)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(kind="project", project__isnull=False, brand__isnull=True, direct_key__isnull=True, title="")
                    | models.Q(kind="direct", project__isnull=True, brand__isnull=False, direct_key__isnull=False, title="")
                    | (models.Q(kind="group", project__isnull=True, brand__isnull=False, direct_key__isnull=True) & ~models.Q(title=""))
                ),
                name="conversation_kind_scope",
            )
        ]


class ConversationParticipant(models.Model):
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="participants")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    manages_group = models.BooleanField(default=False)
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["conversation", "user"], name="conversation_participant_unique"),
        ]


class Message(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)


class MessageAttachment(models.Model):
    message = models.ForeignKey(Message, on_delete=models.CASCADE, related_name="attachment_links")
    attachment = models.ForeignKey(Attachment, on_delete=models.CASCADE, related_name="message_links")

    class Meta:
        unique_together = [("message", "attachment")]


class DeliverableSubmission(models.Model):
    KINDS = [("task_review", "Task review"), ("project_completion", "Project completion")]
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="deliverable_submissions")
    kind = models.CharField(max_length=32, choices=KINDS)
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="deliverable_submissions")
    task = models.ForeignKey(Task, null=True, blank=True, on_delete=models.CASCADE, related_name="deliverable_submissions")
    approval = models.ForeignKey(Approval, null=True, blank=True, on_delete=models.SET_NULL, related_name="deliverable_submissions")
    version_number = models.PositiveIntegerField(default=1)
    note = models.TextField(blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="deliverable_submissions")
    created_at = models.DateTimeField(auto_now_add=True)


class DeliverableSubmissionAttachment(models.Model):
    submission = models.ForeignKey(DeliverableSubmission, on_delete=models.CASCADE, related_name="attachment_links")
    attachment = models.ForeignKey(Attachment, on_delete=models.CASCADE, related_name="deliverable_links")

    class Meta:
        unique_together = [("submission", "attachment")]


class ReadCursor(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="cursors")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    last_read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = [("conversation", "user")]


class CalendarEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="events")
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.CASCADE, related_name="events")
    title = models.CharField(max_length=180)
    description = models.TextField(blank=True)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    organizer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    recurrence_rule_id = models.UUIDField(null=True, blank=True)
    recurrence_parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="recurrence_children"
    )
    recurrence_occurrence_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class Notification(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=40)
    message = models.CharField(max_length=300)
    url = models.CharField(max_length=240, blank=True)
    dedup_key = models.CharField(max_length=160, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class WrittenReport(models.Model):
    KINDS = [("work", "Work"), ("project_completion", "Project completion")]
    STATUSES = [
        ("draft", "Draft"),
        ("submitted", "Submitted"),
        ("revision", "Revisions required"),
        ("approved", "Approved"),
    ]
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="written_reports")
    kind = models.CharField(max_length=32, choices=KINDS, default="work")
    status = models.CharField(max_length=20, choices=STATUSES, default="draft")
    title = models.CharField(max_length=240, blank=True)
    body_html = models.TextField(blank=True)
    body_doc = models.JSONField(default=dict, blank=True)
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.SET_NULL, related_name="written_reports")
    task = models.ForeignKey(Task, null=True, blank=True, on_delete=models.SET_NULL, related_name="written_reports")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="written_reports")
    current_version = models.PositiveIntegerField(default=1)
    revision_reason = models.TextField(blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    published_to_management = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class WrittenReportVersion(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    report = models.ForeignKey(WrittenReport, on_delete=models.CASCADE, related_name="versions")
    version_number = models.PositiveIntegerField()
    title = models.CharField(max_length=240, blank=True)
    body_html = models.TextField(blank=True)
    body_doc = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=20)
    note = models.CharField(max_length=200, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = [("report", "version_number")]


class WrittenReportDecision(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    report = models.ForeignKey(WrittenReport, on_delete=models.CASCADE, related_name="decisions")
    action = models.CharField(max_length=32)
    reason = models.TextField(blank=True)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)


class WrittenReportAttachment(models.Model):
    report = models.ForeignKey(WrittenReport, on_delete=models.CASCADE, related_name="attachment_links")
    attachment = models.ForeignKey(Attachment, on_delete=models.CASCADE, related_name="written_report_links")

    class Meta:
        unique_together = [("report", "attachment")]


class ProjectFinance(models.Model):
    project = models.OneToOneField(Project, on_delete=models.CASCADE, related_name="finance")
    contract_amount = models.DecimalField(max_digits=14, decimal_places=0, default=Decimal("0"))


class LedgerEntry(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="ledger")
    kind = models.CharField(max_length=20)
    amount = models.DecimalField(max_digits=14, decimal_places=0)
    happened_on = models.DateField()
    category = models.CharField(max_length=80, blank=True)
    note = models.TextField(blank=True)
    reverses = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="reversals")
    idempotency_key = models.CharField(max_length=80, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["project", "idempotency_key"],
                condition=~models.Q(idempotency_key=""),
                name="ledger_idempotency_once",
            )
        ]


class ClientFeedback(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    attachment = models.ForeignKey(Attachment, on_delete=models.CASCADE, related_name="feedback")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    kind = models.CharField(max_length=20, default="feedback")
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)


class AuditLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="audit_logs")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=80)
    entity_type = models.CharField(max_length=40)
    entity_id = models.CharField(max_length=64, blank=True)
    message = models.CharField(max_length=300)
    created_at = models.DateTimeField(auto_now_add=True)


class Holiday(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="holidays")
    date = models.DateField()
    name = models.CharField(max_length=120)


class BackupRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uid, editable=False)
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    path = models.CharField(max_length=300)
    status = models.CharField(max_length=20, default="completed")
    created_at = models.DateTimeField(auto_now_add=True)
