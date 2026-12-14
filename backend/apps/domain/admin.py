from django.contrib import admin

from . import models


class BrandMemberInline(admin.TabularInline):
    model = models.BrandMember
    extra = 0


class ProjectMemberInline(admin.TabularInline):
    model = models.ProjectMember
    extra = 0


class ChecklistInline(admin.TabularInline):
    model = models.ChecklistItem
    extra = 0


@admin.register(models.Organization)
class OrganizationAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "timezone", "currency", "created_at")
    search_fields = ("name", "slug", "email")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(models.Membership)
class MembershipAdmin(admin.ModelAdmin):
    list_display = ("user", "organization", "role", "status", "created_at")
    list_filter = ("role", "status")
    search_fields = ("user__email", "organization__name")
    autocomplete_fields = ("user", "organization")


@admin.register(models.RegistrationRequest)
class RegistrationRequestAdmin(admin.ModelAdmin):
    list_display = ("user", "organization", "status", "assigned_role", "created_at", "decided_at")
    list_filter = ("status", "assigned_role")
    search_fields = ("user__email",)
    autocomplete_fields = ("user", "organization", "decided_by")


@admin.register(models.Department)
class DepartmentAdmin(admin.ModelAdmin):
    list_display = ("name", "organization", "archived")
    list_filter = ("archived",)
    search_fields = ("name",)
    autocomplete_fields = ("organization",)


@admin.register(models.EmployeeProfile)
class EmployeeProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "organization", "position", "department", "employment_status", "weekly_hours")
    list_filter = ("employment_status", "employment_type")
    search_fields = ("user__email", "position")
    autocomplete_fields = ("user", "organization", "department")


@admin.register(models.Team)
class TeamAdmin(admin.ModelAdmin):
    list_display = ("name", "organization", "department", "lead", "archived")
    list_filter = ("archived",)
    search_fields = ("name",)
    filter_horizontal = ("members",)
    autocomplete_fields = ("organization", "department", "lead")


@admin.register(models.Brand)
class BrandAdmin(admin.ModelAdmin):
    list_display = ("name", "organization", "client_name", "status", "primary_manager", "created_at")
    list_filter = ("status",)
    search_fields = ("name", "client_name", "contact_email")
    autocomplete_fields = ("organization", "primary_manager", "created_by")
    inlines = [BrandMemberInline]


@admin.register(models.BrandMember)
class BrandMemberAdmin(admin.ModelAdmin):
    list_display = ("brand", "user", "responsibility")
    search_fields = ("brand__name", "user__email")
    autocomplete_fields = ("brand", "user")


@admin.register(models.ClientBrand)
class ClientBrandAdmin(admin.ModelAdmin):
    list_display = ("brand", "user")
    search_fields = ("brand__name", "user__email")
    autocomplete_fields = ("brand", "user")


@admin.register(models.Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ("name", "brand", "status", "priority", "start_date", "due_date", "primary_manager", "archived")
    list_filter = ("status", "priority", "archived")
    search_fields = ("name", "brand__name")
    autocomplete_fields = ("organization", "brand", "primary_manager", "created_by")
    inlines = [ProjectMemberInline]
    date_hierarchy = "start_date"


@admin.register(models.ProjectMember)
class ProjectMemberAdmin(admin.ModelAdmin):
    list_display = ("project", "user", "project_role", "responsibility")
    search_fields = ("project__name", "user__email")
    autocomplete_fields = ("project", "user")


@admin.register(models.Task)
class TaskAdmin(admin.ModelAdmin):
    list_display = ("title", "project", "status", "priority", "due_date", "primary_assignee", "archived")
    list_filter = ("status", "priority", "archived")
    search_fields = ("title", "project__name", "primary_assignee__email")
    autocomplete_fields = ("project", "parent", "primary_assignee", "created_by")
    inlines = [ChecklistInline]
    date_hierarchy = "due_date"


@admin.register(models.TaskContributor)
class TaskContributorAdmin(admin.ModelAdmin):
    list_display = ("task", "user")
    search_fields = ("task__title", "user__email")
    autocomplete_fields = ("task", "user")


@admin.register(models.ChecklistItem)
class ChecklistItemAdmin(admin.ModelAdmin):
    list_display = ("title", "task", "is_done", "required")
    list_filter = ("is_done", "required")
    search_fields = ("title", "task__title")
    autocomplete_fields = ("task",)


@admin.register(models.Comment)
class CommentAdmin(admin.ModelAdmin):
    list_display = ("task", "author", "created_at")
    search_fields = ("task__title", "author__email", "body")
    autocomplete_fields = ("task", "author")


@admin.register(models.Approval)
class ApprovalAdmin(admin.ModelAdmin):
    list_display = ("task", "status", "requested_by", "decided_by", "requested_at", "decided_at")
    list_filter = ("status",)
    search_fields = ("task__title",)
    autocomplete_fields = ("task", "requested_by", "decided_by")


@admin.register(models.FileBlob)
class FileBlobAdmin(admin.ModelAdmin):
    list_display = ("content_sha256", "organization", "size", "created_at")
    search_fields = ("content_sha256",)
    autocomplete_fields = ("organization",)
    readonly_fields = ("created_at",)


@admin.register(models.Attachment)
class AttachmentAdmin(admin.ModelAdmin):
    list_display = ("name", "kind", "project", "task", "uploaded_by", "archived", "created_at")
    list_filter = ("kind", "archived")
    search_fields = ("name",)
    autocomplete_fields = ("organization", "blob", "brand", "project", "task", "uploaded_by")
    filter_horizontal = ("shared_with",)


@admin.register(models.Conversation)
class ConversationAdmin(admin.ModelAdmin):
    list_display = ("id", "project")
    search_fields = ("project__name",)
    autocomplete_fields = ("project",)
    fields = ("project",)

    def get_queryset(self, request):
        return super().get_queryset(request).filter(kind="project")


@admin.register(models.Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ("conversation", "sender", "created_at")
    search_fields = ("body", "sender__email")
    autocomplete_fields = ("conversation", "sender")

    def get_queryset(self, request):
        return super().get_queryset(request).filter(conversation__kind="project")

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "conversation":
            kwargs["queryset"] = models.Conversation.objects.filter(kind="project")
        return super().formfield_for_foreignkey(db_field, request, **kwargs)


@admin.register(models.ReadCursor)
class ReadCursorAdmin(admin.ModelAdmin):
    list_display = ("conversation", "user", "last_read_at")
    autocomplete_fields = ("conversation", "user")

    def get_queryset(self, request):
        return super().get_queryset(request).filter(conversation__kind="project")

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        if db_field.name == "conversation":
            kwargs["queryset"] = models.Conversation.objects.filter(kind="project")
        return super().formfield_for_foreignkey(db_field, request, **kwargs)


@admin.register(models.CalendarEvent)
class CalendarEventAdmin(admin.ModelAdmin):
    list_display = ("title", "organization", "project", "starts_at", "ends_at", "organizer")
    search_fields = ("title",)
    autocomplete_fields = ("organization", "project", "organizer")
    date_hierarchy = "starts_at"


@admin.register(models.Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ("recipient", "kind", "message", "read_at", "created_at")
    list_filter = ("kind",)
    search_fields = ("recipient__email", "message")
    autocomplete_fields = ("recipient",)


@admin.register(models.ProjectFinance)
class ProjectFinanceAdmin(admin.ModelAdmin):
    list_display = ("project", "contract_amount")
    search_fields = ("project__name",)
    autocomplete_fields = ("project",)


@admin.register(models.LedgerEntry)
class LedgerEntryAdmin(admin.ModelAdmin):
    list_display = ("project", "kind", "amount", "happened_on", "category", "created_by")
    list_filter = ("kind",)
    search_fields = ("project__name", "note", "category")
    autocomplete_fields = ("project", "reverses", "created_by")
    date_hierarchy = "happened_on"


@admin.register(models.ClientFeedback)
class ClientFeedbackAdmin(admin.ModelAdmin):
    list_display = ("attachment", "author", "kind", "created_at")
    list_filter = ("kind",)
    search_fields = ("body", "author__email")
    autocomplete_fields = ("attachment", "author")


@admin.register(models.AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("organization", "actor", "action", "entity_type", "entity_id", "created_at")
    list_filter = ("action", "entity_type")
    search_fields = ("message", "entity_id")
    autocomplete_fields = ("organization", "actor")
    readonly_fields = ("created_at",)


@admin.register(models.Holiday)
class HolidayAdmin(admin.ModelAdmin):
    list_display = ("date", "name", "organization")
    search_fields = ("name",)
    autocomplete_fields = ("organization",)
    date_hierarchy = "date"


@admin.register(models.BackupRecord)
class BackupRecordAdmin(admin.ModelAdmin):
    list_display = ("organization", "status", "path", "created_by", "created_at")
    list_filter = ("status",)
    autocomplete_fields = ("organization", "created_by")
