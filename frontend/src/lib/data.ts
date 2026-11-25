import { api, type Me } from "../api";
import { dataBackend } from "./supabase/client";
import {
  supabaseDashboardSummary,
  supabaseListApprovals,
  supabaseListAttachments,
  supabaseListProjects,
  supabaseListTasks,
  type ApprovalListRow,
  type AttachmentListRow,
  type DashboardSummary,
  type ProjectListRow,
  type TaskListRow,
} from "./supabase/services";

export type { ApprovalListRow, AttachmentListRow, DashboardSummary, ProjectListRow, TaskListRow };

export async function getDashboardSummary(): Promise<DashboardSummary> {
  if (dataBackend() === "supabase") return supabaseDashboardSummary();
  return api<DashboardSummary>("/dashboard/summary/");
}

export async function listProjects(): Promise<ProjectListRow[]> {
  if (dataBackend() === "supabase") return supabaseListProjects();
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

export async function getFinanceSummary(): Promise<{
  projects: {
    project: { brand: { name: string } };
    contract_amount: string;
    received: string;
    receivable: string;
    expense: string;
    profit: string;
  }[];
}> {
  if (dataBackend() === "supabase") {
    // Ledger-backed finance rows land in a later cutover; empty is safer than guessing.
    return { projects: [] };
  }
  return api("/finance/summary/");
}

export async function listApprovals(): Promise<ApprovalListRow[]> {
  if (dataBackend() === "supabase") return supabaseListApprovals();
  const data = await api<{ results: ApprovalListRow[] }>("/approvals/");
  return data.results;
}

export async function listAttachments(): Promise<AttachmentListRow[]> {
  if (dataBackend() === "supabase") return supabaseListAttachments();
  const data = await api<{ results: AttachmentListRow[] }>("/attachments/");
  return data.results;
}
