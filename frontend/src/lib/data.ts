import { ApiError, api, apiUrl, download, type Me } from "../api";
import { dataBackend } from "./supabase/client";
import { callRpc } from "./supabase/rpc";
import {
  supabaseCalendarFeed,
  supabaseCreateCalendarEvent,
  supabaseCrmBrands,
  supabaseDecideApproval,
  supabaseDirectoryClients,
  supabaseFinanceSummary,
  supabaseGeneralExpenses,
  supabaseBroadcastTyping,
  supabaseChatCandidates,
  supabaseCreateConversation,
  supabaseDeleteMessage,
  supabaseEditMessage,
  supabaseListChats,
  supabaseListMessages,
  supabaseListNotifications,
  supabaseMarkChatRead,
  supabaseMarkNotificationsRead,
  supabaseAttachmentSignedUrl,
  supabaseDownloadAttachment,
  supabaseOrganizationSettings,
  supabasePinMessage,
  supabasePortalFeedback,
  supabasePortalSummary,
  supabasePostGeneralExpense,
  supabasePostLedger,
  supabaseReactMessage,
  supabaseReportTable,
  supabaseSearchChatMessages,
  supabaseSendMessage,
  supabaseSendPortalFeedback,
  supabaseSubscribeMessages,
  supabaseUpdateOrganizationSettings,
  type CalendarFeed,
  type ChatListRow,
  type ChatMessage,
  type CrmBrandRow,
  type DirectoryClient,
  type FinanceSummary,
  type GeneralExpenseRow,
  type NotificationRow,
  type PortalSummary,
} from "./supabase/modules";
import {
  supabaseAddChecklistItem,
  supabaseAddProjectMember,
  supabaseAddTaskComment,
  supabaseCreateProject,
  supabaseDirectoryPeople,
  supabaseGetBrandDetail,
  supabaseGetProjectDetail,
  supabaseGetTaskDetail,
  supabaseListPeople,
  supabasePatchTaskDates,
  supabasePatchTaskTitle,
  supabasePatchTaskField,
  supabaseRemoveProjectMember,
  supabaseToggleChecklist,
  type BrandDetail,
  type PersonRow,
  type ProjectDetail,
  type TaskDetail,
  type TeamRow,
} from "./supabase/details";
import {
  supabaseCreateAttachmentMeta,
  supabaseCreateBrand,
  supabaseCreateExternalLink,
  supabaseArchiveTask,
  supabaseCreateTask,
  supabaseDecideTaskDeadline,
  supabaseProposeTaskDeadline,
  supabaseReassignTask,
  supabaseDeleteCalendarEvent,
  supabaseEditProjectOccurrence,
  supabaseProjectAction,
  supabaseReorderProjects,
  supabaseSetCalendarRecurrence,
  supabaseSetProjectRecurrence,
  supabaseUpdateCalendarEvent,
  supabaseRegistrationDecide,
  supabaseSearch,
  supabaseArchiveMaterialFolder,
  supabaseCreateMaterialFolder,
  supabaseDeleteAttachment,
  supabaseListDeliverableSubmissions,
  supabaseListMaterialFolders,
  supabaseMoveAttachment,
  supabaseRenameAttachment,
  supabaseRenameMaterialFolder,
  supabaseShareAttachment,
  supabaseTaskStart,
  supabaseTaskSubmitReview,
  supabaseUploadAttachment,
  supabaseWorkload,
} from "./supabase/mutations";
import {
  supabaseDecideWrittenReport,
  supabaseGetWrittenReport,
  supabaseLinkReportAttachment,
  supabaseListWrittenReports,
  supabaseSaveWrittenReport,
  supabaseSubmitWrittenReport,
  supabaseUnlinkReportAttachment,
  type WrittenReportDetail,
  type WrittenReportKind,
  type WrittenReportListItem,
  type WrittenReportStatus,
} from "./supabase/reports";
import {
  supabaseDashboardSummary,
  supabaseListApprovals,
  supabaseListAttachments,
  supabaseListBrands,
  supabaseListProjects,
  supabaseListTasks,
  type ApprovalListRow,
  type AttachmentListRow,
  type DashboardSummary,
  type ProjectListRow,
  type TaskListRow,
} from "./supabase/services";

export type {
  ApprovalListRow,
  AttachmentListRow,
  BrandDetail,
  ChatListRow,
  ChatMessage,
  CrmBrandRow,
  DashboardSummary,
  DirectoryClient,
  FinanceSummary,
  GeneralExpenseRow,
  NotificationRow,
  PersonRow,
  PortalSummary,
  ProjectDetail,
  ProjectListRow,
  TaskDetail,
  TaskListRow,
  TeamRow,
};

export async function getDashboardSummary(): Promise<DashboardSummary> {
  if (dataBackend() === "supabase") return supabaseDashboardSummary();
  return api<DashboardSummary>("/dashboard/summary/");
}

export async function listProjects(opts?: { includeArchived?: boolean }): Promise<ProjectListRow[]> {
  if (dataBackend() === "supabase") return supabaseListProjects(opts);
  const data = await api<{ results: ProjectListRow[] }>("/projects/");
  return data.results;
}

export async function listTasks(opts?: { mine?: boolean; me?: Me | null }): Promise<TaskListRow[]> {
  if (dataBackend() === "supabase") {
    return supabaseListTasks({ mine: opts?.mine, userId: opts?.me?.id });
  }
  const path = opts?.mine ? "/tasks/?mine=1" : "/tasks/";
  const data = await api<{ results: TaskListRow[] }>(path);
  return data.results;
}

export async function getOrganizationSettings(): Promise<Record<string, string>> {
  if (dataBackend() === "supabase") return supabaseOrganizationSettings();
  return api("/settings/organization/");
}

export async function updateOrganizationSettings(
  patch: Record<string, string>,
): Promise<Record<string, string>> {
  if (dataBackend() === "supabase") return supabaseUpdateOrganizationSettings(patch);
  return api("/settings/organization/", { method: "PATCH", body: patch });
}

export async function getFinanceSummary(): Promise<FinanceSummary> {
  if (dataBackend() === "supabase") return supabaseFinanceSummary();
  return api("/finance/summary/");
}

export async function postLedgerEntry(input: {
  projectId: string;
  kind: "payments" | "expenses";
  amount: FormDataEntryValue | null;
  date: FormDataEntryValue | null;
  note?: FormDataEntryValue | null;
  category?: FormDataEntryValue | null;
  idempotencyKey?: string;
}): Promise<void> {
  const ledgerKind = input.kind === "payments" ? "payment" : "expense";
  if (dataBackend() === "supabase") {
    await supabasePostLedger({
      projectId: input.projectId,
      kind: ledgerKind,
      amount: String(input.amount ?? ""),
      happenedOn: String(input.date ?? ""),
      note: String(input.note ?? ""),
      category: String(input.category ?? ""),
      idempotencyKey: input.idempotencyKey,
    });
    return;
  }
  await api(`/finance/projects/${input.projectId}/${input.kind}/`, {
    method: "POST",
    idempotencyKey: input.idempotencyKey,
    body: {
      amount: input.amount,
      date: input.date,
      note: input.note,
      category: input.category,
    },
  });
}

// Organization-level expenses are a Supabase-only policy in this batch; the Django backend has no
// equivalent endpoint, so the Finance page only offers the section when this returns true.
export function supportsGeneralExpenses(): boolean {
  return dataBackend() === "supabase";
}

export async function listGeneralExpenses(months = 12): Promise<GeneralExpenseRow[]> {
  if (dataBackend() === "supabase") return supabaseGeneralExpenses(months);
  return [];
}

export async function postGeneralExpense(input: {
  amount: FormDataEntryValue | null;
  date: FormDataEntryValue | null;
  category?: FormDataEntryValue | null;
  note?: FormDataEntryValue | null;
  idempotencyKey?: string;
}): Promise<void> {
  if (dataBackend() !== "supabase") throw new Error("Ерөнхий зардал нь Supabase горимд л бүртгэгдэнэ.");
  await supabasePostGeneralExpense({
    amount: String(input.amount ?? ""),
    happenedOn: String(input.date ?? ""),
    category: String(input.category ?? ""),
    note: String(input.note ?? ""),
    idempotencyKey: input.idempotencyKey,
  });
}

export async function listNotifications(): Promise<{ unread: number; results: NotificationRow[] }> {
  if (dataBackend() === "supabase") return supabaseListNotifications();
  return api("/notifications/");
}

export async function markNotificationsRead(notificationId?: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseMarkNotificationsRead(notificationId);
    return;
  }
  const path = notificationId
    ? `/notifications/${notificationId}/read/`
    : "/notifications/read-all/";
  await api(path, { method: "POST", body: {} });
}

export async function listApprovals(): Promise<ApprovalListRow[]> {
  if (dataBackend() === "supabase") return supabaseListApprovals();
  const data = await api<{ results: ApprovalListRow[] }>("/approvals/");
  return data.results;
}

export async function decideApproval(
  approvalId: string,
  action: "approve" | "request-revision",
  opts?: { reason?: string; comment?: string },
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseDecideApproval(approvalId, action, opts);
    return;
  }
  if (action === "approve") {
    await api(`/approvals/${approvalId}/approve/`, { method: "POST", body: {} });
    return;
  }
  await api(`/approvals/${approvalId}/request-revision/`, {
    method: "POST",
    body: { reason: opts?.reason || "" },
  });
}

export async function getCalendarFeed(): Promise<CalendarFeed> {
  if (dataBackend() === "supabase") return supabaseCalendarFeed();
  return api("/calendar/");
}

export async function createCalendarEvent(input: {
  title: string;
  startsAt: string;
  endsAt: string;
  projectId?: string | null;
  description?: string;
  recurrence?: RecurrenceInput | null;
}): Promise<{ id?: string }> {
  if (dataBackend() === "supabase") {
    return supabaseCreateCalendarEvent(input);
  }
  const created = await api<{ id: string }>("/calendar/events/", {
    method: "POST",
    body: {
      title: input.title,
      project_id: input.projectId || null,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      description: input.description || "",
    },
  });
  return created;
}

export async function updateCalendarEvent(
  eventId: string,
  input: {
    title?: string;
    startsAt?: string;
    endsAt?: string;
    projectId?: string | null;
    description?: string;
  },
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseUpdateCalendarEvent(eventId, input);
    return;
  }
  await api(`/calendar/events/${eventId}/`, {
    method: "PATCH",
    body: {
      title: input.title,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      project_id: input.projectId,
      description: input.description,
    },
  });
}

export async function deleteCalendarEvent(eventId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseDeleteCalendarEvent(eventId);
    return;
  }
  await api(`/calendar/events/${eventId}/`, { method: "DELETE" });
}

export type RecurrenceInput = {
  frequency: "none" | "daily" | "weekly" | "monthly" | "yearly";
  interval?: number;
  byweekday?: number[] | null;
  endsOn?: string | null;
  countLimit?: number | null;
};

export async function setProjectRecurrence(projectId: string, input: RecurrenceInput): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSetProjectRecurrence(projectId, input);
  }
}

export async function setCalendarRecurrence(eventId: string, input: RecurrenceInput): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSetCalendarRecurrence(eventId, input);
  }
}

export async function updateProjectSchedule(
  projectId: string,
  startDate: string,
  dueDate: string,
  scope: "this" | "future" | "all" = "this",
  previous?: { start: string | null; due: string | null },
): Promise<void> {
  if (dataBackend() === "supabase") {
    if (scope === "this" && previous) {
      await callRpc("rpc_move_project_dates", {
        p_project_id: projectId, p_start: startDate, p_due: dueDate,
        p_previous_start: previous.start, p_previous_due: previous.due,
      });
    } else if (scope === "this") {
      await supabaseProjectAction(projectId, "update-schedule", {
        start_date: startDate,
        due_date: dueDate,
      });
    } else {
      await supabaseEditProjectOccurrence(projectId, scope, { startDate, dueDate });
    }
    return;
  }
  await api(`/projects/${projectId}/update-schedule/`, {
    method: "POST",
    body: { start_date: startDate, due_date: dueDate, previous_schedule: previous },
  });
}

export async function editProjectField(id: string, field: "name" | "description", value: string, previous: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await callRpc("rpc_edit_project_field", { p_project_id: id, p_field: field, p_value: value, p_previous: previous });
  } else {
    await api(`/projects/${id}/`, { method: "PATCH", body: { field, value, previous } });
  }
}

export async function getReportTable(kind: string): Promise<{ header: string[]; rows: string[][] }> {
  // employees: Django ReportView + rpc_report_employees_directory enforce Super Admin.
  if (dataBackend() === "supabase") return supabaseReportTable(kind);
  return api(`/reports/${kind}/`);
}

export type { WrittenReportDetail, WrittenReportKind, WrittenReportListItem, WrittenReportStatus };

export async function listWrittenReports(
  scope: "mine" | "inbox" | "management" | "all" = "mine",
): Promise<WrittenReportListItem[]> {
  if (dataBackend() === "supabase") return supabaseListWrittenReports(scope);
  const data = await api<{ results: WrittenReportListItem[] }>(`/written-reports/?scope=${scope}`);
  return data.results;
}

export async function getWrittenReport(reportId: string): Promise<WrittenReportDetail> {
  if (dataBackend() === "supabase") return supabaseGetWrittenReport(reportId);
  return api(`/written-reports/${reportId}/`);
}

export async function saveWrittenReport(input: {
  reportId?: string | null;
  title: string;
  bodyHtml: string;
  bodyDoc?: unknown;
  kind?: WrittenReportKind;
  projectId?: string | null;
  taskId?: string | null;
}): Promise<{ id: string; status: WrittenReportStatus; current_version: number; updated_at: string }> {
  if (dataBackend() === "supabase") return supabaseSaveWrittenReport(input);
  return api("/written-reports/", {
    method: input.reportId ? "PATCH" : "POST",
    body: {
      id: input.reportId,
      title: input.title,
      body_html: input.bodyHtml,
      body_doc: input.bodyDoc || {},
      kind: input.kind || "work",
      project_id: input.projectId || null,
      task_id: input.taskId || null,
    },
  });
}

export async function submitWrittenReport(reportId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSubmitWrittenReport(reportId);
    return;
  }
  await api(`/written-reports/${reportId}/submit/`, { method: "POST", body: {} });
}

export async function decideWrittenReport(
  reportId: string,
  action: "approve" | "request_revision",
  reason = "",
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseDecideWrittenReport(reportId, action, reason);
    return;
  }
  await api(`/written-reports/${reportId}/decide/`, {
    method: "POST",
    body: { action, reason },
  });
}

export async function linkWrittenReportAttachment(
  reportId: string,
  attachmentId: string,
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseLinkReportAttachment(reportId, attachmentId);
    return;
  }
  await api(`/written-reports/${reportId}/attachments/`, {
    method: "POST",
    body: { attachment_id: attachmentId },
  });
}

export async function unlinkWrittenReportAttachment(
  reportId: string,
  attachmentId: string,
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseUnlinkReportAttachment(reportId, attachmentId);
    return;
  }
  await api(`/written-reports/${reportId}/attachments/${attachmentId}/`, { method: "DELETE" });
}

export async function listAttachments(): Promise<AttachmentListRow[]> {
  if (dataBackend() === "supabase") return supabaseListAttachments();
  const data = await api<{ results: AttachmentListRow[] }>("/attachments/");
  return data.results;
}

export async function listChats(): Promise<ChatListRow[]> {
  if (dataBackend() === "supabase") return supabaseListChats();
  const data = await api<{ results: ChatListRow[] }>("/chats/");
  return data.results;
}

export async function listChatMessages(conversationId: string): Promise<{
  messages: ChatMessage[];
  read_only: boolean;
  receipts?: { user_id: string; name: string; last_read_at: string }[];
  pinned_ids?: string[];
}> {
  if (dataBackend() === "supabase") return supabaseListMessages(conversationId);
  return api(`/chats/${conversationId}/messages/`);
}

export async function sendChatMessage(
  conversationId: string,
  body: string,
  attachmentIds: string[] = [],
  parentId?: string | null,
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSendMessage(conversationId, body, attachmentIds, parentId);
    return;
  }
  await api(`/chats/${conversationId}/messages/`, {
    method: "POST",
    body: { body, attachment_ids: attachmentIds, parent_id: parentId || null },
  });
}

export async function markChatRead(conversationId: string, messageId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseMarkChatRead(conversationId, messageId);
    return;
  }
  await api(`/chats/${conversationId}/read/`, { method: "POST", body: {} });
}

export async function listChatCandidates(brandId: string) {
  if (dataBackend() === "supabase") return supabaseChatCandidates(brandId);
  const data = await api<{ results: { id: string; name: string }[] }>(`/chats/candidates/?brand=${brandId}`);
  return data.results;
}

export async function createChat(
  kind: "direct" | "group",
  brandId: string,
  participantIds: string[],
  title = "",
): Promise<string> {
  if (dataBackend() === "supabase") {
    return supabaseCreateConversation(kind, brandId, participantIds, title);
  }
  const data = await api<{ id: string }>("/chats/", {
    method: "POST",
    body: { kind, brand_id: brandId, participant_ids: participantIds, title },
  });
  return data.id;
}

export async function editChatMessage(messageId: string, body: string): Promise<void> {
  if (dataBackend() === "supabase") return supabaseEditMessage(messageId, body);
  await api(`/chats/messages/${messageId}/`, { method: "PATCH", body: { body } });
}

export async function deleteChatMessage(messageId: string): Promise<void> {
  if (dataBackend() === "supabase") return supabaseDeleteMessage(messageId);
  await api(`/chats/messages/${messageId}/`, { method: "DELETE", body: {} });
}

export async function reactChatMessage(messageId: string, emoji: string): Promise<void> {
  if (dataBackend() === "supabase") return supabaseReactMessage(messageId, emoji);
  await api(`/chats/messages/${messageId}/reactions/`, { method: "POST", body: { emoji } });
}

export async function pinChatMessage(messageId: string): Promise<void> {
  if (dataBackend() === "supabase") return supabasePinMessage(messageId);
  await api(`/chats/messages/${messageId}/pin/`, { method: "POST", body: {} });
}

export async function searchChatMessages(conversationId: string, query: string) {
  if (dataBackend() === "supabase") return supabaseSearchChatMessages(conversationId, query);
  return api(`/chats/${conversationId}/search/?q=${encodeURIComponent(query)}`);
}

export async function broadcastChatTyping(
  conversationId: string,
  payload: { user_id: string; name: string; typing: boolean },
): Promise<void> {
  if (dataBackend() === "supabase") return supabaseBroadcastTyping(conversationId, payload);
}

export async function setTaskDependency(taskId: string, prerequisiteId: string, remove = false): Promise<void> {
  await callRpc("rpc_set_task_dependency", { p_task_id: taskId, p_prerequisite_id: prerequisiteId, p_remove: remove });
}

export function subscribeChatMessages(
  conversationId: string,
  onChange: () => void,
  onTyping?: (payload: { user_id: string; name: string; typing: boolean }) => void,
): () => void {
  if (dataBackend() === "supabase") return supabaseSubscribeMessages(conversationId, onChange, onTyping);
  return () => undefined;
}

export async function listCrmBrands(): Promise<CrmBrandRow[]> {
  if (dataBackend() === "supabase") return supabaseCrmBrands();
  const brandData = await api<{ results: CrmBrandRow[] }>("/brands/");
  return Promise.all(brandData.results.map((row) => api<CrmBrandRow>(`/brands/${row.id}/`)));
}

export async function listDirectoryClients(): Promise<DirectoryClient[]> {
  if (dataBackend() === "supabase") return supabaseDirectoryClients();
  const data = await api<{ clients: DirectoryClient[] }>("/directory/");
  return data.clients || [];
}

export async function getPortalSummary(): Promise<PortalSummary> {
  if (dataBackend() === "supabase") return supabasePortalSummary();
  return api("/client-portal/summary/");
}

export async function listPortalFeedback(): Promise<
  { id: string; kind: string; body: string; material: string }[]
> {
  if (dataBackend() === "supabase") return supabasePortalFeedback();
  const data = await api<{ results: { id: string; kind: string; body: string; material: string }[] }>(
    "/client-portal/feedback/",
  );
  return data.results;
}

export async function sendPortalFeedback(attachmentId: string, body: string, type: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseSendPortalFeedback(attachmentId, body, type);
    return;
  }
  await api(`/client-portal/materials/${attachmentId}/feedback/`, {
    method: "POST",
    body: { body, type },
  });
}

export async function downloadAttachment(attachmentId: string, filename: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseDownloadAttachment(attachmentId, filename);
    return;
  }
  await download(`/attachments/${attachmentId}/download/`, filename);
}

/** Signed/object URL for in-app preview (images/PDF). Caller must revoke blob URLs. */
export async function previewAttachment(attachmentId: string): Promise<{
  url: string;
  name: string;
  kind: string;
  mime?: string;
  revoke?: () => void;
}> {
  if (dataBackend() === "supabase") return supabaseAttachmentSignedUrl(attachmentId);
  const response = await fetch(apiUrl(`/attachments/${attachmentId}/download/`), { credentials: "include" });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      (data as { error?: { message?: string } }).error?.message || "Preview failed",
    );
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  return {
    url,
    name: attachmentId,
    kind: "file",
    mime: blob.type || undefined,
    revoke: () => URL.revokeObjectURL(url),
  };
}

export async function listBrands(): Promise<{
  id: string;
  name: string;
  color?: string;
  status?: string;
  manager?: { id: string; name: string };
  project_count?: number;
}[]> {
  if (dataBackend() === "supabase") return supabaseListBrands();
  const data = await api<{ results: { id: string; name: string; color?: string; status?: string }[] }>("/brands/");
  return data.results;
}

export async function createBrand(input: {
  name: string;
  description?: string;
  color?: string;
  client_name?: string;
  email?: string;
  phone?: string;
  primary_manager_id?: string;
}): Promise<{ id: string; name: string }> {
  if (dataBackend() === "supabase") {
    return supabaseCreateBrand({
      name: input.name,
      description: input.description,
      color: input.color,
      clientName: input.client_name,
      contactEmail: input.email,
      contactPhone: input.phone,
      primaryManagerId: input.primary_manager_id,
    });
  }
  const created = await api<{ id: string; name: string }>("/brands/", { method: "POST", body: input });
  return { id: String(created.id), name: String(created.name || input.name) };
}

export async function createTask(input: Record<string, unknown>): Promise<void> {
  if (dataBackend() === "supabase") {
    const collaboratorIds = Array.isArray(input.collaborator_ids)
      ? input.collaborator_ids.map(String)
      : [];
    const checklist = Array.isArray(input.checklist)
      ? (input.checklist as { title: string; required: boolean }[])
      : [];
    await supabaseCreateTask({
      projectId: String(input.project_id || ""),
      parentId: input.parent_id ? String(input.parent_id) : undefined,
      title: String(input.title || ""),
      dueDate: String(input.due_date || ""),
      assigneeId: String(input.primary_assignee_id || ""),
      description: String(input.description || ""),
      priority: String(input.priority || "medium"),
      startDate: input.start_date ? String(input.start_date) : null,
      estimatedHours: String(input.estimated_hours || "0"),
      collaboratorIds,
      checklist,
      requiresDeliverable: Boolean(input.requires_deliverable),
      recurrence: String(input.recurrence || "none"),
    });
    return;
  }
  await api("/tasks/", { method: "POST", body: input });
}

export async function archiveTask(taskId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseArchiveTask(taskId);
    return;
  }
  await api(`/tasks/${taskId}/archive/`, { method: "POST", body: {} });
}

export async function proposeTaskDeadline(
  taskId: string,
  dueDate: string,
  startDate?: string | null,
  note = "",
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseProposeTaskDeadline(taskId, dueDate, startDate, note);
    return;
  }
  await api(`/tasks/${taskId}/propose-deadline/`, {
    method: "POST",
    body: { due_date: dueDate, start_date: startDate, note },
  });
}

export async function decideTaskDeadline(
  proposalId: string,
  action: "accept" | "reject",
  note = "",
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseDecideTaskDeadline(proposalId, action, note);
    return;
  }
  await api(`/task-deadline-proposals/${proposalId}/${action}/`, { method: "POST", body: { note } });
}

export async function patchTaskTitle(taskId: string, title: string): Promise<void> {
  if (dataBackend() === "supabase") return supabasePatchTaskTitle(taskId, title);
  await api(`/tasks/${taskId}/`, { method: "PATCH", body: { title } });
}

export async function patchTaskField(
  taskId: string, field: "title" | "description" | "priority", value: string, previous: string,
): Promise<void> {
  if (dataBackend() === "supabase") return supabasePatchTaskField(taskId, field, value, previous);
  await api(`/tasks/${taskId}/`, { method: "PATCH", body: { [field]: value, previous_field: { field, value: previous } } });
}

export async function moveTaskTree(taskId: string, parent: string | null, before: string | null,
  previous: { parent: string | null; order: number }): Promise<void> {
  if (dataBackend() === "supabase") {
    await callRpc("rpc_move_task_tree", {
      p_task_id: taskId, p_parent_id: parent, p_before_id: before,
      p_previous_parent: previous.parent, p_previous_order: previous.order,
    });
  } else {
    await api(`/tasks/${taskId}/tree/`, { method: "POST", body: {
      parent_id: parent, before_id: before, previous_parent: previous.parent, previous_order: previous.order,
    } });
  }
}

export async function startTask(taskId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseTaskStart(taskId);
    return;
  }
  await api(`/tasks/${taskId}/start/`, { method: "POST", body: {} });
}

export async function submitTaskReview(
  taskId: string,
  comment = "",
  attachmentIds: string[] = [],
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseTaskSubmitReview(taskId, comment, attachmentIds);
    return;
  }
  await api(`/tasks/${taskId}/submit-review/`, {
    method: "POST",
    body: { comment, attachment_ids: attachmentIds },
  });
}

export async function submitProjectCompletion(projectId: string, attachmentIds: string[]): Promise<void> {
  if (dataBackend() === "supabase") {
    await callRpc("rpc_submit_project_completion", {
      p_project_id: projectId, p_attachment_ids: attachmentIds,
    });
    return;
  }
  if (attachmentIds.length) {
    await api(`/projects/${projectId}/completion-files/`, {
      method: "POST",
      body: { attachment_ids: attachmentIds, note: "" },
    });
  }
  await runProjectAction(projectId, "request-completion");
}

export async function listDeliverableSubmissions(opts?: {
  projectId?: string | null;
  taskId?: string | null;
}): Promise<
  {
    id: string;
    kind: string;
    project_id: string;
    task_id: string | null;
    approval_id: string | null;
    version_number: number;
    note: string;
    created_at: string;
    attachments: {
      attachment_id: string;
      name: string;
      kind: string;
      mime: string;
      size: number;
      version: number;
    }[];
  }[]
> {
  if (dataBackend() === "supabase") return supabaseListDeliverableSubmissions(opts);
  const query = new URLSearchParams();
  if (opts?.projectId) query.set("project_id", opts.projectId);
  if (opts?.taskId) query.set("task_id", opts.taskId);
  const data = await api<{ results: Awaited<ReturnType<typeof listDeliverableSubmissions>> }>(
    `/deliverable-submissions/?${query.toString()}`,
  );
  return data.results || [];
}

export async function renameAttachment(attachmentId: string, name: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseRenameAttachment(attachmentId, name);
    return;
  }
  await api(`/attachments/${attachmentId}/`, { method: "PATCH", body: { name } });
}

export async function deleteAttachment(attachmentId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseDeleteAttachment(attachmentId);
    return;
  }
  await api(`/attachments/${attachmentId}/`, { method: "DELETE" });
}

export async function runProjectAction(
  projectId: string,
  action:
    | "start"
    | "approve"
    | "request-completion"
    | "request-revisions"
    | "complete"
    | "archive"
    | "reopen"
    | "update-schedule",
  payload: Record<string, unknown> = {},
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseProjectAction(projectId, action, payload);
    return;
  }
  await api(`/projects/${projectId}/${action}/`, { method: "POST", body: payload });
}

export async function reorderProjects(orderedIds: string[]): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseReorderProjects(orderedIds);
    return;
  }
  await api("/projects/reorder/", { method: "POST", body: { ordered_ids: orderedIds } });
}

export async function createExternalLink(input: {
  name: string;
  url: string;
  projectId?: string | null;
  brandId?: string | null;
  description?: string;
}): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseCreateExternalLink(input);
    return;
  }
  await api("/attachments/external-link/", {
    method: "POST",
    body: {
      name: input.name,
      url: input.url,
      project_id: input.projectId || null,
      brand_id: input.brandId || null,
      description: input.description || "",
    },
  });
}

export async function shareAttachment(attachmentId: string, userId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseShareAttachment(attachmentId, userId);
    return;
  }
  await api(`/attachments/${attachmentId}/share/`, { method: "POST", body: { user_id: userId } });
}

export async function listMaterialFolders(brandId?: string | null) {
  if (dataBackend() === "supabase") return (await supabaseListMaterialFolders(brandId)) || [];
  return [];
}

export async function createMaterialFolder(brandId: string, name: string, projectId?: string | null) {
  if (dataBackend() === "supabase") return supabaseCreateMaterialFolder(brandId, name, projectId);
  throw new ApiError(501, "not_supported", "Folders require Supabase mode.");
}

export async function renameMaterialFolder(folderId: string, name: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseRenameMaterialFolder(folderId, name);
    return;
  }
  throw new ApiError(501, "not_supported", "Folders require Supabase mode.");
}

export async function archiveMaterialFolder(folderId: string, archived = true): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseArchiveMaterialFolder(folderId, archived);
    return;
  }
  throw new ApiError(501, "not_supported", "Folders require Supabase mode.");
}

export async function moveAttachment(
  attachmentId: string,
  folderId?: string | null,
  projectId?: string | null,
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseMoveAttachment(attachmentId, folderId, projectId);
    return;
  }
  throw new ApiError(501, "not_supported", "Move requires Supabase mode.");
}

export async function decideRegistration(
  requestId: string,
  action: "approve" | "reject",
  opts?: { role?: string; reason?: string; brandId?: string; brandIds?: string[] },
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseRegistrationDecide(requestId, action, opts);
    return;
  }
  if (action === "approve") {
    await api(`/settings/registration-requests/${requestId}/approve/`, {
      method: "POST",
      body: { role: opts?.role || "employee" },
    });
    return;
  }
  await api(`/settings/registration-requests/${requestId}/reject/`, {
    method: "POST",
    body: { reason: opts?.reason || "" },
  });
}

export async function globalSearch(q: string): Promise<{
  brands: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  tasks: { id: string; name: string }[];
}> {
  if (dataBackend() === "supabase") return supabaseSearch(q);
  return api(`/search/?q=${encodeURIComponent(q)}`);
}

export async function getWorkload(opts: {
  granularity: string;
  anchor: string;
  brand?: string | null;
}): Promise<Record<string, unknown>> {
  if (dataBackend() === "supabase") {
    return supabaseWorkload({
      granularity: opts.granularity,
      anchor: opts.anchor,
      brand: opts.brand,
    });
  }
  const query = new URLSearchParams({ granularity: opts.granularity, anchor: opts.anchor });
  if (opts.brand) query.set("brand", opts.brand);
  return api(`/workload/?${query}`);
}

export async function getTaskDetail(taskId: string): Promise<TaskDetail> {
  if (dataBackend() === "supabase") return supabaseGetTaskDetail(taskId);
  return api(`/tasks/${taskId}/`);
}

export async function patchTaskDates(
  taskId: string, start: string | null, due: string, previous?: { start: string | null; due: string | null },
): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabasePatchTaskDates(taskId, start, due, previous);
    return;
  }
  await api(`/tasks/${taskId}/`, { method: "PATCH", body: { start_date: start, due_date: due, previous_schedule: previous } });
}

export async function toggleChecklistItem(taskId: string, itemId: string, isDone: boolean): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseToggleChecklist(itemId, isDone);
    return;
  }
  await api(`/tasks/${taskId}/checklists/${itemId}/`, { method: "PATCH", body: { is_done: isDone } });
}

export async function addChecklistItem(taskId: string, title: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseAddChecklistItem(taskId, title);
    return;
  }
  await api(`/tasks/${taskId}/checklists/`, { method: "POST", body: { title } });
}

export async function addTaskComment(taskId: string, body: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseAddTaskComment(taskId, body);
    return;
  }
  await api(`/tasks/${taskId}/comments/`, { method: "POST", body: { body } });
}

export async function getProjectDetail(projectId: string): Promise<ProjectDetail> {
  if (dataBackend() === "supabase") return supabaseGetProjectDetail(projectId);
  return api(`/projects/${projectId}/`);
}

export async function createProject(input: {
  brand_id: string;
  name: string;
  primary_manager_id: string;
  member_ids?: string[];
  start_date: string;
  due_date: string;
  contract_amount?: string | number | null;
  description?: string;
  recurrence?: RecurrenceInput | null;
}): Promise<void> {
  if (dataBackend() === "supabase") {
    const created = await supabaseCreateProject({
      brandId: input.brand_id,
      name: input.name,
      primaryManagerId: input.primary_manager_id,
      memberIds: input.member_ids,
      startDate: input.start_date,
      dueDate: input.due_date,
      contractAmount: input.contract_amount,
      description: input.description,
    });
    if (created?.id && input.recurrence && input.recurrence.frequency !== "none") {
      try {
        await supabaseSetProjectRecurrence(created.id, input.recurrence);
      } catch (error) {
        // Retry once; project rows are kept (history) but surface the failure so the user can re-open settings.
        try {
          await supabaseSetProjectRecurrence(created.id, input.recurrence);
        } catch {
          throw error;
        }
      }
    }
    return;
  }
  await api("/projects/", { method: "POST", body: input });
}

export async function addProjectMember(projectId: string, userId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseAddProjectMember(projectId, userId);
    return;
  }
  await api(`/projects/${projectId}/members/`, { method: "POST", body: { user_id: userId } });
}

export async function removeProjectMember(projectId: string, userId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseRemoveProjectMember(projectId, userId);
    return;
  }
  await api(`/projects/${projectId}/members/${userId}/`, { method: "DELETE" });
}

export async function reassignTask(taskId: string, assigneeId: string): Promise<void> {
  if (dataBackend() === "supabase") {
    await supabaseReassignTask(taskId, assigneeId);
    return;
  }
  await api(`/tasks/${taskId}/`, { method: "PATCH", body: { primary_assignee_id: assigneeId } });
}

export async function getBrandDetail(brandId: string): Promise<BrandDetail> {
  if (dataBackend() === "supabase") return supabaseGetBrandDetail(brandId);
  return api(`/brands/${brandId}/`);
}

export async function listPeople(): Promise<{ results: PersonRow[]; teams: TeamRow[] }> {
  if (dataBackend() === "supabase") return supabaseListPeople();
  return api("/people/");
}

export async function listDirectoryPeople(opts?: {
  projectId?: string | null;
  brandId?: string | null;
}): Promise<{ id: string; name: string; role?: string }[]> {
  if (dataBackend() === "supabase") return supabaseDirectoryPeople(opts);
  if (opts?.projectId) {
    const data = await api<{ people: { id: string; name: string }[] }>(
      `/projects/${opts.projectId}/eligible-members/`,
    );
    return data.people || [];
  }
  if (opts?.brandId) {
    const data = await api<{ people: { id: string; name: string }[] }>(
      `/directory/?brand_id=${encodeURIComponent(opts.brandId)}`,
    );
    return data.people || [];
  }
  const data = await api<{ people: { id: string; name: string }[] }>("/directory/");
  return data.people || [];
}

export { supabaseUploadAttachment, supabaseCreateAttachmentMeta };
