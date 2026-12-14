/**
 * Supabase mutation adapters (Phase 4).
 * Call only when dataBackend() === "supabase". Never use service_role here.
 */
import { ApiError } from "../../api";
import { materialUploadStorage } from "./client";
import { mapSupabaseError } from "./errors";
import { callRpc } from "./rpc";
import { supabaseMe } from "./services";

async function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  return callRpc<T>(name, args);
}

export async function supabaseTaskStart(taskId: string): Promise<void> {
  await rpc("rpc_task_start", { p_task_id: taskId });
}

export async function supabaseTaskSubmitReview(
  taskId: string,
  comment = "",
  attachmentIds: string[] = [],
): Promise<void> {
  await rpc("rpc_task_submit_review", {
    p_task_id: taskId,
    p_comment: comment,
    p_attachment_ids: attachmentIds.length ? attachmentIds : null,
  });
}

export async function supabaseListDeliverableSubmissions(opts?: {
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
  const data = await rpc<unknown>("rpc_list_deliverable_submissions", {
    p_project_id: opts?.projectId || null,
    p_task_id: opts?.taskId || null,
  });
  return Array.isArray(data) ? (data as never) : [];
}

export async function supabaseRenameAttachment(attachmentId: string, name: string): Promise<void> {
  await rpc("rpc_rename_attachment", { p_attachment_id: attachmentId, p_name: name });
}

export async function supabaseDeleteAttachment(attachmentId: string): Promise<void> {
  await rpc("rpc_delete_attachment", { p_attachment_id: attachmentId });
}

export async function supabaseListMaterialFolders(brandId?: string | null) {
  return rpc<
    { id: string; name: string; brand_id: string; project_id: string | null; archived: boolean; file_count: number }[]
  >("rpc_list_material_folders", { p_brand_id: brandId || null });
}

export async function supabaseCreateMaterialFolder(
  brandId: string,
  name: string,
  projectId?: string | null,
): Promise<{ id: string; name: string }> {
  return rpc("rpc_create_material_folder", {
    p_brand_id: brandId,
    p_name: name,
    p_project_id: projectId || null,
  });
}

export async function supabaseRenameMaterialFolder(folderId: string, name: string): Promise<void> {
  await rpc("rpc_rename_material_folder", { p_folder_id: folderId, p_name: name });
}

export async function supabaseArchiveMaterialFolder(folderId: string, archived = true): Promise<void> {
  await rpc("rpc_archive_material_folder", { p_folder_id: folderId, p_archived: archived });
}

export async function supabaseMoveAttachment(
  attachmentId: string,
  folderId?: string | null,
  projectId?: string | null,
): Promise<void> {
  await rpc("rpc_move_attachment", {
    p_attachment_id: attachmentId,
    p_folder_id: folderId ?? null,
    p_project_id: projectId ?? null,
  });
}

export async function supabaseSendChatMessage(
  conversationId: string,
  body: string,
  attachmentIds: string[] = [],
  parentId?: string | null,
): Promise<void> {
  await rpc("rpc_send_chat_message", {
    p_conversation_id: conversationId,
    p_body: body,
    p_attachment_ids: attachmentIds.length ? attachmentIds : null,
    p_parent_id: parentId || null,
  });
}

export async function supabaseEditChatMessage(messageId: string, body: string): Promise<void> {
  await rpc("rpc_edit_chat_message", { p_message_id: messageId, p_body: body });
}

export async function supabaseDeleteChatMessage(messageId: string): Promise<void> {
  await rpc("rpc_delete_chat_message", { p_message_id: messageId });
}

export async function supabaseToggleChatReaction(messageId: string, emoji: string): Promise<void> {
  await rpc("rpc_toggle_chat_reaction", { p_message_id: messageId, p_emoji: emoji });
}

export async function supabaseToggleChatPin(messageId: string): Promise<void> {
  await rpc("rpc_toggle_chat_pin", { p_message_id: messageId });
}

export async function supabaseCreateChat(
  kind: "direct" | "group",
  brandId: string,
  participantIds: string[],
  title = "",
): Promise<string> {
  const id = await rpc<string>("rpc_create_chat", {
    p_kind: kind,
    p_brand_id: brandId,
    p_participant_ids: participantIds,
    p_title: title,
  });
  return String(id);
}

export async function supabaseCreateTask(input: {
  projectId: string;
  parentId?: string;
  title: string;
  dueDate: string;
  assigneeId: string;
  description?: string;
  priority?: string;
  startDate?: string | null;
  estimatedHours?: string | number;
  collaboratorIds?: string[];
  checklist?: { title: string; required: boolean }[];
  requiresDeliverable?: boolean;
  recurrence?: string;
}): Promise<{ id: string }> {
  // The hierarchy RPC is the Batch 06.5 superset; the flat rpc_create_task has
  // no collaborator/checklist/deliverable arguments.
  const created = await rpc<{ id: string }>("rpc_create_task_in_hierarchy", {
    p_project_id: input.projectId,
    p_parent_id: input.parentId || null,
    p_title: input.title,
    p_due_date: input.dueDate,
    p_assignee_id: input.assigneeId,
    p_description: input.description || "",
    p_priority: input.priority || "medium",
    p_start_date: input.startDate || null,
    p_estimated_hours: Number(input.estimatedHours || 0),
    p_collaborator_ids: input.collaboratorIds?.length ? input.collaboratorIds : null,
    p_checklist: input.checklist?.length ? input.checklist : null,
    p_requires_deliverable: Boolean(input.requiresDeliverable),
  });
  const frequency = (input.recurrence || "none").toLowerCase();
  if (frequency !== "none" && created?.id) {
    await rpc("rpc_set_task_recurrence", {
      p_task_id: created.id,
      p_frequency: frequency,
      p_interval: 1,
      p_ends_on: null,
    });
  }
  return created;
}

export async function supabaseArchiveTask(taskId: string): Promise<void> {
  await rpc("rpc_task_archive", { p_task_id: taskId });
}

export async function supabaseProposeTaskDeadline(
  taskId: string,
  dueDate: string,
  startDate?: string | null,
  note = "",
): Promise<void> {
  await rpc("rpc_propose_task_deadline", {
    p_task_id: taskId,
    p_due_date: dueDate,
    p_start_date: startDate || null,
    p_note: note,
  });
}

export async function supabaseDecideTaskDeadline(
  proposalId: string,
  action: "accept" | "reject",
  note = "",
): Promise<void> {
  await rpc("rpc_decide_task_deadline", {
    p_proposal_id: proposalId,
    p_action: action,
    p_note: note,
  });
}

export async function supabaseReassignTask(taskId: string, assigneeId: string): Promise<void> {
  await rpc("rpc_task_reassign", {
    p_task_id: taskId,
    p_assignee_id: assigneeId,
  });
}

export type ProjectAction =
  | "start"
  | "approve"
  | "request-completion"
  | "request-revisions"
  | "complete"
  | "archive"
  | "reopen"
  | "update-schedule";

export async function supabaseProjectAction(
  projectId: string,
  action: ProjectAction,
  payload: Record<string, unknown> = {},
): Promise<void> {
  if (action === "update-schedule") {
    await rpc("rpc_project_update_schedule", {
      p_project_id: projectId,
      p_start_date: payload.start_date,
      p_due_date: payload.due_date,
    });
    return;
  }
  const name =
    action === "start" || action === "approve"
      ? "rpc_project_approve"
      : action === "request-completion"
        ? "rpc_project_request_completion"
        : action === "request-revisions"
          ? "rpc_project_request_revisions"
          : action === "complete"
            ? "rpc_project_complete"
            : action === "reopen"
              ? "rpc_project_reopen"
              : "rpc_project_archive";
  const args: Record<string, unknown> = { p_project_id: projectId };
  if (action === "request-revisions") {
    args.p_reason = payload.reason || "";
    if (Array.isArray(payload.task_ids)) args.p_task_ids = payload.task_ids;
  }
  if (action === "reopen") args.p_reason = payload.reason || "";
  await rpc(name, args);
}

/** Persist within-column Kanban order. Does not change lifecycle status. */
export async function supabaseReorderProjects(orderedIds: string[]): Promise<void> {
  await rpc("rpc_reorder_projects", { p_ordered_ids: orderedIds });
}

export async function supabaseUpdateCalendarEvent(
  eventId: string,
  input: {
    title?: string;
    startsAt?: string;
    endsAt?: string;
    projectId?: string | null;
    description?: string;
  },
): Promise<void> {
  await rpc("rpc_update_calendar_event", {
    p_event_id: eventId,
    p_title: input.title ?? null,
    p_starts_at: input.startsAt ?? null,
    p_ends_at: input.endsAt ?? null,
    p_project_id: input.projectId === undefined ? null : input.projectId,
    p_description: input.description ?? null,
    p_clear_project: input.projectId === null,
  });
}

export async function supabaseDeleteCalendarEvent(eventId: string): Promise<void> {
  await rpc("rpc_delete_calendar_event", { p_event_id: eventId });
}

export async function supabaseSetProjectRecurrence(
  projectId: string,
  input: {
    frequency: string;
    interval?: number;
    byweekday?: number[] | null;
    endsOn?: string | null;
    countLimit?: number | null;
    timezone?: string;
  },
): Promise<void> {
  await rpc("rpc_set_project_recurrence", {
    p_project_id: projectId,
    p_frequency: input.frequency,
    p_interval: input.interval ?? 1,
    p_byweekday: input.byweekday ?? null,
    p_ends_on: input.endsOn ?? null,
    p_count_limit: input.countLimit ?? null,
    p_timezone: input.timezone || "Asia/Ulaanbaatar",
    p_materialize: true,
  });
}

export async function supabaseSetCalendarRecurrence(
  eventId: string,
  input: {
    frequency: string;
    interval?: number;
    byweekday?: number[] | null;
    endsOn?: string | null;
    countLimit?: number | null;
    timezone?: string;
  },
): Promise<void> {
  await rpc("rpc_set_calendar_recurrence", {
    p_event_id: eventId,
    p_frequency: input.frequency,
    p_interval: input.interval ?? 1,
    p_byweekday: input.byweekday ?? null,
    p_ends_on: input.endsOn ?? null,
    p_count_limit: input.countLimit ?? null,
    p_timezone: input.timezone || "Asia/Ulaanbaatar",
    p_materialize: true,
  });
}

export async function supabaseEditProjectOccurrence(
  projectId: string,
  scope: "this" | "future" | "all",
  input: { startDate?: string; dueDate?: string; name?: string } = {},
): Promise<void> {
  await rpc("rpc_edit_project_occurrence", {
    p_project_id: projectId,
    p_scope: scope,
    p_start_date: input.startDate ?? null,
    p_due_date: input.dueDate ?? null,
    p_name: input.name ?? null,
  });
}

export async function supabaseEditCalendarOccurrence(
  eventId: string,
  scope: "this" | "future" | "all",
  input: { title?: string; startsAt?: string; endsAt?: string } = {},
): Promise<void> {
  await rpc("rpc_edit_calendar_occurrence", {
    p_event_id: eventId,
    p_scope: scope,
    p_title: input.title ?? null,
    p_starts_at: input.startsAt ?? null,
    p_ends_at: input.endsAt ?? null,
  });
}

export async function supabaseCreateBrand(input: {
  name: string;
  description?: string;
  color?: string;
  clientName?: string;
  contactEmail?: string;
  contactPhone?: string;
  primaryManagerId?: string;
}): Promise<{ id: string; name: string }> {
  // Use SECURITY DEFINER RPC — PostgREST INSERT…RETURNING fails under
  // column-level SELECT grants on brands (contact PII locked).
  return rpc("rpc_create_brand", {
    p_name: input.name.trim(),
    p_description: input.description || "",
    p_color: input.color || "#7148D8",
    p_client_name: input.clientName || "",
    p_contact_email: input.contactEmail || "",
    p_contact_phone: input.contactPhone || "",
    p_primary_manager_id: input.primaryManagerId || null,
  });
}

export async function supabaseCreateExternalLink(input: {
  name: string;
  url: string;
  projectId?: string | null;
  brandId?: string | null;
  description?: string;
}): Promise<{ id: string }> {
  return rpc("rpc_create_external_link", {
    p_name: input.name,
    p_url: input.url,
    p_project_id: input.projectId || null,
    p_brand_id: input.brandId || null,
    p_description: input.description || "",
  });
}

export async function supabaseShareAttachment(attachmentId: string, userId: string): Promise<void> {
  await rpc("rpc_share_attachment", { p_attachment_id: attachmentId, p_user_id: userId });
}

export async function supabaseRegistrationDecide(
  requestId: string,
  action: "approve" | "reject",
  opts?: { role?: string; reason?: string; brandId?: string; brandIds?: string[] },
): Promise<void> {
  const brandIds = (opts?.brandIds || []).filter(Boolean);
  await rpc("rpc_registration_decide", {
    p_request_id: requestId,
    p_action: action,
    p_role: opts?.role || "employee",
    p_reason: opts?.reason || "",
    p_brand_id: opts?.brandId || null,
    p_brand_ids: brandIds.length ? brandIds : null,
  });
}

export async function supabaseAdminSetBrandMemberships(
  userId: string,
  brandIds: string[],
): Promise<{ user_id: string; brand_ids: string[]; inserted: number }> {
  return rpc("rpc_admin_set_brand_memberships", {
    p_user_id: userId,
    p_brand_ids: brandIds.filter(Boolean),
  });
}

export async function supabaseSearch(q: string): Promise<{
  brands: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  tasks: { id: string; name: string }[];
}> {
  const data = await rpc<{
    brands?: { id: string; name: string }[];
    projects?: { id: string; name: string }[];
    tasks?: { id: string; name: string }[];
  }>("rpc_search", { p_q: q });
  return {
    brands: data?.brands || [],
    projects: data?.projects || [],
    tasks: data?.tasks || [],
  };
}

export async function supabaseWorkload(opts?: {
  granularity?: string;
  anchor?: string;
  brand?: string | null;
}): Promise<Record<string, unknown>> {
  return rpc("rpc_workload", {
    p_granularity: opts?.granularity || "month",
    p_anchor: opts?.anchor || null,
    p_brand: opts?.brand || null,
  });
}

export type AttachmentCreateResult = {
  id: string;
  name: string;
  size?: number;
  mime?: string;
  kind?: string;
  storage_path: string;
  upload_required: boolean;
  deduped?: boolean;
};

export async function supabaseCreateAttachmentMeta(input: {
  name: string;
  contentSha256: string;
  size: number;
  mime?: string;
  projectId?: string | null;
  taskId?: string | null;
  ext?: string;
}): Promise<AttachmentCreateResult> {
  return rpc("rpc_create_attachment", {
    p_name: input.name,
    p_content_sha256: input.contentSha256,
    p_size: input.size,
    p_mime: input.mime || "",
    p_project_id: input.projectId || null,
    p_task_id: input.taskId || null,
    p_ext: input.ext || "",
  });
}

async function sha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fileExt(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

/** Hash → create metadata → upload to private materials bucket only if needed. */
export async function supabaseUploadAttachment(
  file: File,
  options: {
    name: string;
    projectId?: string | null;
    taskId?: string | null;
    signal?: AbortSignal;
    onProgress: (percent: number) => void;
  },
): Promise<AttachmentCreateResult> {
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  options.onProgress(5);
  const hash = await sha256Hex(file);
  if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  options.onProgress(15);
  const meta = await supabaseCreateAttachmentMeta({
    name: options.name,
    contentSha256: hash,
    size: file.size,
    mime: file.type || "",
    projectId: options.projectId,
    taskId: options.taskId,
    ext: fileExt(file.name),
  });
  options.onProgress(meta.upload_required ? 35 : 100);
  if (!meta.upload_required) return meta;
  if (options.signal?.aborted) {
    await rpc("rpc_abandon_material_upload", { p_attachment_id: meta.id }).catch(() => undefined);
    throw new DOMException("Aborted", "AbortError");
  }

  const signal = options.signal;
  const uploadPromise = materialUploadStorage(signal).upload(meta.storage_path, file, {
    upsert: false,
    contentType: file.type || undefined,
  });
  let result: Awaited<typeof uploadPromise>;
  try {
    result = await uploadPromise;
  } catch (error) {
    await rpc("rpc_abandon_material_upload", { p_attachment_id: meta.id }).catch(() => undefined);
    throw error;
  }
  if (signal?.aborted) {
    await rpc("rpc_abandon_material_upload", { p_attachment_id: meta.id }).catch(() => undefined);
    throw new DOMException("Aborted", "AbortError");
  }
  if (result.error) {
    // Best-effort soft delete so a failed upload does not orphan ACL rows forever.
    await rpc("rpc_abandon_material_upload", { p_attachment_id: meta.id }).catch(() => undefined);
    throw new ApiError(400, result.error.message || "Файл байршуулахад алдаа гарлаа.");
  }
  options.onProgress(100);
  return meta;
}
