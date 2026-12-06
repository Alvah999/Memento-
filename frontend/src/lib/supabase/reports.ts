import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";

export type WrittenReportKind = "work" | "project_completion";
export type WrittenReportStatus = "draft" | "submitted" | "revision" | "approved";

export type WrittenReportListItem = {
  id: string;
  kind: WrittenReportKind;
  status: WrittenReportStatus;
  title: string;
  project_id: string | null;
  author_id: string;
  current_version: number;
  submitted_at: string | null;
  approved_at: string | null;
  published_to_management: boolean;
  updated_at: string;
  created_at: string;
  revision_reason?: string;
  body_html?: string;
  body_doc?: unknown;
};

export type WrittenReportDetail = WrittenReportListItem & {
  body_html: string;
  body_doc: unknown;
  task_id: string | null;
  revision_reason: string;
  approved_by_id: string | null;
  versions: {
    id: string;
    version_number: number;
    title: string;
    body_html: string;
    body_doc: unknown;
    status: WrittenReportStatus;
    note: string;
    created_by_id: string;
    created_at: string;
  }[];
  attachments: { attachment_id: string; name?: string; kind?: string; size?: number }[];
  decisions: {
    id: string;
    action: string;
    reason: string;
    actor_id: string;
    created_at: string;
  }[];
};

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(name as never, args as never);
  if (error) mapSupabaseError(error);
  return data as T;
}

export async function supabaseListWrittenReports(
  scope: "mine" | "inbox" | "management" | "all" = "mine",
): Promise<WrittenReportListItem[]> {
  const data = await rpc<WrittenReportListItem[] | null>("rpc_report_list", { p_scope: scope });
  return Array.isArray(data) ? data : [];
}

export async function supabaseGetWrittenReport(reportId: string): Promise<WrittenReportDetail> {
  return rpc("rpc_report_get", { p_report_id: reportId });
}

export async function supabaseSaveWrittenReport(input: {
  reportId?: string | null;
  title: string;
  bodyHtml: string;
  bodyDoc?: unknown;
  kind?: WrittenReportKind;
  projectId?: string | null;
  taskId?: string | null;
}): Promise<{ id: string; status: WrittenReportStatus; current_version: number; updated_at: string }> {
  return rpc("rpc_report_save", {
    p_title: input.title,
    p_body_html: input.bodyHtml,
    p_body_doc: input.bodyDoc ?? {},
    p_kind: input.kind || "work",
    p_project_id: input.projectId || null,
    p_task_id: input.taskId || null,
    p_report_id: input.reportId || null,
  });
}

export async function supabaseSubmitWrittenReport(reportId: string): Promise<void> {
  await rpc("rpc_report_submit", { p_report_id: reportId });
}

export async function supabaseDecideWrittenReport(
  reportId: string,
  action: "approve" | "request_revision",
  reason = "",
): Promise<void> {
  await rpc("rpc_report_decide", {
    p_report_id: reportId,
    p_action: action,
    p_reason: reason,
  });
}

export async function supabaseLinkReportAttachment(
  reportId: string,
  attachmentId: string,
): Promise<{ report_id: string; attachment_id: string; name: string }> {
  return rpc("rpc_report_link_attachment", {
    p_report_id: reportId,
    p_attachment_id: attachmentId,
  });
}

export async function supabaseUnlinkReportAttachment(
  reportId: string,
  attachmentId: string,
): Promise<void> {
  await rpc("rpc_report_unlink_attachment", {
    p_report_id: reportId,
    p_attachment_id: attachmentId,
  });
}
