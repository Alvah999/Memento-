import { api } from "../api";
import { dataBackend } from "./supabase/client";
import { callRpc } from "./supabase/rpc";
import type { RecurrenceInput } from "./data";

export type IntakeTask = {
  key: string;
  title: string;
  assignee_id: string;
  due_date: string;
  parent_key: string | null;
};

export type ProjectIntake = {
  request_id: string;
  brand_id: string;
  name: string;
  primary_manager_id: string;
  member_ids: string[];
  start_date: string;
  due_date: string;
  contract_amount: string;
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
