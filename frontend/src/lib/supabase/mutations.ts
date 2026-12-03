/**
 * Supabase mutation adapters (Phase 4).
 * Call only when dataBackend() === "supabase". Never use service_role here.
 */
import { ApiError } from "../../api";
import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";
import { supabaseMe } from "./services";

async function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(name as never, args as never);
  if (error) mapSupabaseError(error);
  return data as T;
}

export async function supabaseTaskStart(taskId: string): Promise<void> {
  await rpc("rpc_task_start", { p_task_id: taskId });
}

export async function supabaseTaskSubmitReview(taskId: string, comment = ""): Promise<void> {
  await rpc("rpc_task_submit_review", { p_task_id: taskId, p_comment: comment });
}

export async function supabaseCreateTask(input: {
  projectId: string;
  title: string;
  dueDate: string;
  assigneeId: string;
  description?: string;
  priority?: string;
  startDate?: string | null;
  estimatedHours?: string | number;
}): Promise<{ id: string }> {
  return rpc("rpc_create_task", {
    p_project_id: input.projectId,
    p_title: input.title,
    p_due_date: input.dueDate,
    p_assignee_id: input.assigneeId,
    p_description: input.description || "",
    p_priority: input.priority || "medium",
    p_start_date: input.startDate || null,
    p_estimated_hours: Number(input.estimatedHours || 0),
  });
}

export async function supabaseProjectAction(
  projectId: string,
  action: "start" | "complete" | "archive",
): Promise<void> {
  const name =
    action === "start"
      ? "rpc_project_start"
      : action === "complete"
        ? "rpc_project_complete"
        : "rpc_project_archive";
  await rpc(name, { p_project_id: projectId });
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
    onProgress: (percent: number) => void;
  },
): Promise<AttachmentCreateResult> {
  options.onProgress(5);
  const hash = await sha256Hex(file);
  options.onProgress(15);
  const meta = await supabaseCreateAttachmentMeta({
    name: options.name,
    contentSha256: hash,
    size: file.size,
    mime: file.type || "",
    projectId: options.projectId,
    ext: fileExt(file.name),
  });
  options.onProgress(meta.upload_required ? 35 : 100);
  if (!meta.upload_required) return meta;

  const client = getSupabase();
  const { error } = await client.storage.from("materials").upload(meta.storage_path, file, {
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) {
    // Best-effort soft delete so a failed upload does not orphan ACL rows forever.
    await rpc("rpc_delete_attachment", { p_attachment_id: meta.id }).catch(() => undefined);
    throw new ApiError(400, error.message || "Файл байршуулахад алдаа гарлаа.");
  }
  options.onProgress(100);
  return meta;
}
