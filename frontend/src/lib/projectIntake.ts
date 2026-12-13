import { api } from "../api";
import { dataBackend } from "./supabase/client";
import { callRpc } from "./supabase/rpc";
import type { RecurrenceInput } from "./data";

export type IntakeChecklistItem = { title: string; required: boolean };

export type IntakeTask = {
  key: string;
  title: string;
  assignee_id: string;
  due_date: string;
  parent_key: string | null;
  /** Optional for drafts saved before Batch 06.5. */
  description?: string;
  priority?: string;
  start_date?: string | null;
  estimated_hours?: number;
  collaborator_ids?: string[];
  checklist?: IntakeChecklistItem[];
  requires_deliverable?: boolean;
};

/** Fill Batch 06.5 task fields on drafts saved by the earlier intake form. */
export function normalizeIntakeTask(row: IntakeTask): IntakeTask {
  return {
    ...row,
    description: row.description ?? "",
    priority: row.priority || "medium",
    start_date: row.start_date ?? null,
    estimated_hours: Number(row.estimated_hours ?? 0) || 0,
    collaborator_ids: Array.isArray(row.collaborator_ids) ? row.collaborator_ids : [],
    checklist: Array.isArray(row.checklist) ? row.checklist : [],
    requires_deliverable: Boolean(row.requires_deliverable),
  };
}

export function normalizeProjectIntake(draft: ProjectIntake): ProjectIntake {
  return {
    ...draft,
    expense_budget: draft.expense_budget ?? "",
    tasks: (draft.tasks || []).map(normalizeIntakeTask),
  };
}

export type ProjectIntake = {
  request_id: string;
  brand_id: string;
  name: string;
  primary_manager_id: string;
  member_ids: string[];
  start_date: string;
  due_date: string;
  contract_amount: string;
  /** Proposed project expense in MNT. Not contract revenue. */
  expense_budget: string;
  description: string;
  recurrence: RecurrenceInput;
  tasks: IntakeTask[];
};

export type SavedProjectDraft = { version: number; payload: ProjectIntake };

export async function readProjectDraft(): Promise<SavedProjectDraft | null> {
  if (dataBackend() === "supabase") return callRpc("rpc_read_project_draft");
  const response = await api<{ draft: SavedProjectDraft | null }>("/projects/draft/");
  return response.draft;
}

export async function saveProjectDraft(payload: ProjectIntake, version: number): Promise<number> {
  if (dataBackend() === "supabase") return callRpc("rpc_save_project_draft", { p_payload: payload, p_version: version });
  const response = await api<{ version: number }>("/projects/draft/", { method: "POST", body: { payload, version } });
  return response.version;
}

/** Replace a dirty autosaved intake with a clean empty draft (same owner row / next version). */
export async function resetProjectDraft(brandId: string, version: number): Promise<{ version: number; payload: ProjectIntake }> {
  const payload: ProjectIntake = {
    request_id: crypto.randomUUID(),
    brand_id: brandId,
    name: "",
    primary_manager_id: "",
    member_ids: [],
    start_date: "",
    due_date: "",
    contract_amount: "",
    expense_budget: "",
    description: "",
    recurrence: { frequency: "none", interval: 1 },
    tasks: [],
  };
  const next = await saveProjectDraft(payload, version);
  return { version: next, payload };
}

export async function submitProjectIntake(draft: ProjectIntake, version: number): Promise<string> {
  const { request_id, tasks, recurrence, ...project } = draft;
  if (dataBackend() === "supabase") {
    const created = await callRpc<{ id: string }>("rpc_submit_project_intake", {
      p_request_id: request_id,
      p_draft_version: version,
      p_project: { ...project, recurrence },
      p_tasks: tasks,
    });
    return created.id;
  }
  const created = await api<{ id: string }>("/projects/", {
    method: "POST",
    body: { ...project, request_id, tasks, draft_version: version },
  });
  return created.id;
}

// ---------------------------------------------------------------------------
// Assignment roster, summary, collaborator and reassignment wrappers
// (Batch 06.5 RPC surface). Supabase only; the Django fallback returns empty.
// ---------------------------------------------------------------------------

export type AssignmentPerson = {
  id: string;
  name: string;
  avatar: string;
  role: string;
  position: string;
  is_member: boolean;
  open_tasks: number;
  workload_percent: number;
};

export type AssignmentTask = {
  id: string;
  title: string;
  status: string;
  priority: string;
  start_date: string | null;
  due_date: string | null;
  estimated_hours: number | string;
  overdue: boolean;
  parent_id: string | null;
  requires_deliverable: boolean;
  remaining_days?: number | null;
  checklist_total?: number;
  checklist_done?: number;
  collaborators: { id: string; name: string; avatar: string }[];
  assignee_name?: string | null;
};

export type AssignmentPersonSummary = {
  id: string;
  name: string;
  avatar: string;
  role: string;
  position: string;
  project_role: string;
  task_count: number;
  collaborating_tasks: number;
  open_tasks: number;
  completed_tasks: number;
  overdue_tasks: number;
  in_progress_tasks: number;
  in_review_tasks: number;
  open_hours: number | string;
  workload_percent: number;
  tasks: AssignmentTask[];
};

export type AssignmentHistoryEntry = {
  id: string;
  kind: string;
  task_id: string;
  task_title: string;
  previous_assignee: string | null;
  assignee: string | null;
  contributor: string | null;
  actor: string | null;
  note: string | null;
  created_at: string;
};

export type AssignmentSummary = {
  project: {
    id: string;
    name: string;
    status: string;
    brand: string;
    description: string;
    start_date: string | null;
    due_date: string | null;
    approved_at: string | null;
    primary_manager: { id: string; name: string } | null;
    proposed_budget: number | string | null;
  };
  people: AssignmentPersonSummary[];
  unassigned: AssignmentTask[];
  totals: {
    people: number;
    tasks: number;
    assigned: number;
    unassigned: number;
    completed: number;
    outstanding: number;
    overdue: number;
    in_progress: number;
    in_review: number;
    estimated_hours: number | string;
    open_hours: number | string;
    workload_percent: number;
  };
  history: AssignmentHistoryEntry[];
};

export async function listAssignmentPeople(opts: {
  projectId?: string | null;
  brandId?: string | null;
  query?: string | null;
} = {}): Promise<AssignmentPerson[]> {
  if (dataBackend() !== "supabase") return [];
  const data = await callRpc<unknown>("rpc_project_assignment_people", {
    p_project_id: opts.projectId || null,
    p_brand_id: opts.brandId || null,
    p_query: opts.query?.trim() || null,
  });
  return (Array.isArray(data) ? data : []).map((raw) => {
    const row = raw as Partial<AssignmentPerson>;
    return {
      id: String(row.id || ""),
      name: String(row.name || "").trim() || "—",
      avatar: String(row.avatar || "?"),
      role: String(row.role || "employee"),
      position: String(row.position || ""),
      is_member: Boolean(row.is_member),
      open_tasks: Number(row.open_tasks || 0),
      workload_percent: Number(row.workload_percent || 0),
    };
  }).filter((row) => row.id);
}

export async function getAssignmentSummary(projectId: string): Promise<AssignmentSummary | null> {
  if (dataBackend() !== "supabase") return null;
  return callRpc<AssignmentSummary>("rpc_project_assignment_summary", { p_project_id: projectId });
}

export async function setTaskContributors(taskId: string, userIds: string[]): Promise<void> {
  if (dataBackend() !== "supabase") return;
  await callRpc("rpc_task_set_contributors", { p_task_id: taskId, p_user_ids: userIds });
}

export async function reassignTask(taskId: string, assigneeId: string): Promise<void> {
  if (dataBackend() !== "supabase") return;
  await callRpc("rpc_task_reassign", { p_task_id: taskId, p_assignee_id: assigneeId });
}
