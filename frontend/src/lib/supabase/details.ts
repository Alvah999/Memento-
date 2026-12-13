/**
 * Supabase detail/read-write adapters for modules still calling Django api() in pages.
 * Call only when dataBackend() === "supabase". Never use service_role here.
 */
import { ApiError } from "../../api";
import { canAssignTasks, canCreateProject, canUpdateSchedule } from "../authz";
import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";
import { supabaseFinanceProjects } from "./modules";
import { callRpc } from "./rpc";
import { supabaseMe } from "./services";

/** Untyped table access — generated Database types lag migrations 18/19. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function from(table: string): any {
  return getSupabase().from(table as never);
}

function personName(profile: { first_name?: string; last_name?: string } | null | undefined): string {
  if (!profile) return "—";
  return `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "—";
}

export type TaskDetail = {
  id: string;
  parent_id: string | null;
  sort_order: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  start_date: string | null;
  due_date: string;
  estimated_hours: string;
  overdue: boolean;
  project: { id: string; name: string; brand: string; status?: string; archived?: boolean };
  assignee: { id: string; name: string };
  collaborators: { id: string; name: string }[];
  requires_deliverable: boolean;
  assignmentHistory: {
    id: string;
    kind: string;
    actor: string;
    previousAssignee: string | null;
    assignee: string | null;
    contributor: string | null;
    note: string;
    created_at: string;
  }[];
  checklist: { id: string; title: string; is_done: boolean; required: boolean }[];
  comments: { id: string; body: string; author: { name: string }; created_at: string }[];
  subtasks: { id: string; title: string; status: string; sort_order: number }[];
  dependencies?: { id: string; title: string; status: string }[];
  dependencyOptions?: { id: string; title: string }[];
  revisionReason?: string | null;
  can_edit: boolean;
};

export async function supabaseGetTaskDetail(taskId: string): Promise<TaskDetail> {
  const me = await supabaseMe();
  const { data, error } = await from("tasks")
    .select(
      "id, parent_id, sort_order, title, description, status, priority, start_date, due_date, estimated_hours, requires_deliverable, primary_assignee_id, project_id, projects(id, name, status, archived, brands(name)), assignee:profiles!tasks_primary_assignee_id_fkey(id, first_name, last_name)",
    )
    .eq("id", taskId)
    .maybeSingle();
  if (error) mapSupabaseError(error);
  if (!data) throw new ApiError(404, "Даалгавар олдсонгүй.");

  const row = data as Record<string, unknown>;
  const project = row.projects as { id?: string; name?: string; status?: string; archived?: boolean; brands?: { name?: string } | null } | null;
  const assignee = row.assignee as { id?: string; first_name?: string; last_name?: string } | null;

  const [{ data: checklist, error: cErr }, { data: comments, error: mErr }, { data: subtasks, error: sErr },
    { data: dependencies, error: dErr }, { data: options, error: oErr }, revisionReason,
    collaboratorsResult, historyResult] =
    await Promise.all([
      from("checklist_items").select("id, title, is_done, required").eq("task_id", taskId).order("title"),
      from("comments")
        .select("id, body, created_at, profiles:author_id(first_name, last_name)")
        .eq("task_id", taskId)
        .order("created_at"),
      from("tasks")
        .select("id, title, status, sort_order")
        .eq("parent_id", taskId)
        .eq("archived", false)
        .order("sort_order")
        .order("created_at")
        .order("id"),
      from("task_dependencies").select("prerequisite:tasks!task_dependencies_prerequisite_id_fkey(id,title,status)")
        .eq("task_id", taskId),
      canAssignTasks(me) || canUpdateSchedule(me)
        ? from("tasks").select("id,title").eq("project_id", row.project_id).eq("archived", false)
          .neq("id", taskId).order("title")
        : { data: [], error: null },
      row.status === "revision" || row.status === "in_progress"
        ? callRpc<string | null>("rpc_task_latest_revision_reason", { p_task_id: taskId })
        : null,
      // Assignment history is additive; a read failure must not blank the drawer.
      from("task_contributors")
        .select("user_id, profiles:user_id(first_name, last_name)")
        .eq("task_id", taskId)
        .then((result: { data: unknown; error: unknown }) => result, () => ({ data: [], error: null })),
      from("task_assignment_events")
        .select("id, kind, note, created_at, previous_assignee:profiles!task_assignment_events_previous_assignee_id_fkey(first_name, last_name), assignee:profiles!task_assignment_events_assignee_id_fkey(first_name, last_name), contributor:profiles!task_assignment_events_contributor_id_fkey(first_name, last_name), actor:profiles!task_assignment_events_actor_id_fkey(first_name, last_name)")
        .eq("task_id", taskId)
        .order("created_at")
        .then((result: { data: unknown; error: unknown }) => result, () => ({ data: [], error: null })),
    ]);
  if (cErr) mapSupabaseError(cErr);
  if (mErr) mapSupabaseError(mErr);
  if (sErr) mapSupabaseError(sErr);
  if (dErr) mapSupabaseError(dErr);
  if (oErr) mapSupabaseError(oErr);

  const due = (row.due_date as string | null) || "";
  const status = String(row.status);
  const overdue =
    Boolean(due) && status !== "done" && new Date(`${due}T23:59:59`) < new Date();

  const canEdit =
    me.permissions.manage ||
    String(row.primary_assignee_id || "") === me.id ||
    me.role === "ceo" ||
    me.role === "super_admin";

  return {
    id: String(row.id),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    sort_order: Number(row.sort_order || 0),
    title: String(row.title || ""),
    description: String(row.description || ""),
    status,
    priority: String(row.priority || "medium"),
    start_date: (row.start_date as string | null) || null,
    due_date: due,
    estimated_hours: String(row.estimated_hours ?? "0"),
    overdue,
    project: {
      id: String(project?.id || row.project_id || ""),
      name: project?.name || "",
      brand: project?.brands?.name || "",
      status: project?.status,
      archived: project?.archived,
    },
    assignee: {
      id: String(assignee?.id || row.primary_assignee_id || ""),
      name: personName(assignee),
    },
    collaborators: (((collaboratorsResult?.data as unknown) || []) as Record<string, unknown>[])
      .map((item) => {
        const profile = item.profiles as { first_name?: string; last_name?: string } | null;
        return { id: String(item.user_id || ""), name: personName(profile) };
      })
      .filter((person) => person.id),
    requires_deliverable: Boolean(row.requires_deliverable),
    assignmentHistory: (((historyResult?.data as unknown) || []) as Record<string, unknown>[]).map((item) => {
      const previous = item.previous_assignee as { first_name?: string; last_name?: string } | null;
      const next = item.assignee as { first_name?: string; last_name?: string } | null;
      const contributor = item.contributor as { first_name?: string; last_name?: string } | null;
      const actor = item.actor as { first_name?: string; last_name?: string } | null;
      return {
        id: String(item.id || ""),
        kind: String(item.kind || ""),
        actor: personName(actor),
        previousAssignee: previous ? personName(previous) : null,
        assignee: next ? personName(next) : null,
        contributor: contributor ? personName(contributor) : null,
        note: String(item.note || ""),
        created_at: String(item.created_at || ""),
      };
    }),
    checklist: ((checklist || []) as Record<string, unknown>[]).map((item) => ({
      id: String(item.id),
      title: String(item.title || ""),
      is_done: Boolean(item.is_done),
      required: Boolean(item.required),
    })),
    comments: ((comments || []) as Record<string, unknown>[]).map((item) => {
      const author = item.profiles as { first_name?: string; last_name?: string } | null;
      return {
        id: String(item.id),
        body: String(item.body || ""),
        author: { name: personName(author) },
        created_at: String(item.created_at || ""),
      };
    }),
    subtasks: ((subtasks || []) as Record<string, unknown>[]).map((item) => ({
      id: String(item.id),
      title: String(item.title || ""),
      status: String(item.status || ""),
      sort_order: Number(item.sort_order || 0),
    })),
    dependencies: ((dependencies || []) as { prerequisite: { id: string; title: string; status: string } | null }[])
      .flatMap(({ prerequisite }) => prerequisite ? [prerequisite] : []),
    dependencyOptions: options || [],
    revisionReason,
    can_edit: canEdit,
  };
}

export async function supabasePatchTaskDates(
  taskId: string,
  start: string | null,
  due: string,
  previous?: { start: string | null; due: string | null },
): Promise<void> {
  let query = from("tasks").update({ start_date: start || null, due_date: due }).eq("id", taskId);
  if (previous) {
    query = previous.start ? query.eq("start_date", previous.start) : query.is("start_date", null);
    query = previous.due ? query.eq("due_date", previous.due) : query.is("due_date", null);
  }
  const { data, error } = await query.select("id").maybeSingle();
  if (error) mapSupabaseError(error);
  if (!data) throw new ApiError(409, "Хуваарь өөрчлөгдсөн эсвэл засах эрхгүй.", "edit_conflict");
}

export async function supabasePatchTaskTitle(taskId: string, title: string): Promise<void> {
  const { data, error } = await from("tasks").update({ title }).eq("id", taskId).select("id").maybeSingle();
  if (error) mapSupabaseError(error);
  if (!data) throw new ApiError(403, "Даалгавар засах эрхгүй.");
}

export async function supabasePatchTaskField(
  taskId: string, field: "title" | "description" | "priority", value: string, previous: string,
): Promise<void> {
  const { data, error } = await from("tasks").update({ [field]: value }).eq("id", taskId)
    .eq(field, previous).select("id").maybeSingle();
  if (error) mapSupabaseError(error);
  if (!data) throw new ApiError(409, "Даалгавар өөрчлөгдсөн эсвэл засах эрхгүй.", "edit_conflict");
}

export async function supabaseToggleChecklist(itemId: string, isDone: boolean): Promise<void> {
  const { error } = await from("checklist_items").update({ is_done: isDone }).eq("id", itemId);
  if (error) mapSupabaseError(error);
}

export async function supabaseAddChecklistItem(taskId: string, title: string): Promise<void> {
  const { error } = await from("checklist_items").insert({
    task_id: taskId,
    title: title.trim(),
    required: false,
    is_done: false,
  });
  if (error) mapSupabaseError(error);
}

export async function supabaseAddTaskComment(taskId: string, body: string): Promise<void> {
  const me = await supabaseMe();
  const { error } = await from("comments").insert({
    task_id: taskId,
    author_id: me.id,
    body: body.trim(),
  });
  if (error) mapSupabaseError(error);
}

export type ProjectDetail = {
  id: string;
  name: string;
  status: string;
  priority: string;
  archived: boolean;
  start_date: string;
  due_date: string;
  progress: number;
  description?: string;
  approval_feedback?: string;
  limited?: boolean;
  brand: { id: string; name: string; color: string };
  manager: { name: string; id: string };
  finance: null | {
    contract_amount: string;
    received: string;
    receivable: string;
    expense: string;
    profit: string;
    payment_status: string;
  };
  members?: { id: string; name: string; project_role: string }[];
  tasks?: { id: string; title: string; status: string; due_date: string; assignee: { name: string } }[];
};

export async function supabaseGetProjectDetail(projectId: string): Promise<ProjectDetail> {
  const me = await supabaseMe();
  const { data, error } = await from("projects")
    .select(
      "id, name, status, priority, archived, start_date, due_date, description, brand_id, primary_manager_id, brands(id, name, color), manager:profiles!projects_primary_manager_id_fkey(id, first_name, last_name), project_review_feedback(note)",
    )
    .eq("id", projectId)
    .maybeSingle();
  if (error) mapSupabaseError(error);
  if (!data) throw new ApiError(404, "Төсөл олдсонгүй.");

  const row = data as Record<string, unknown>;
  const brand = (row.brands as { id?: string; name?: string; color?: string } | null) || {
    id: String(row.brand_id || ""),
    name: "",
    color: "#7148D8",
  };
  const manager = row.manager as { id?: string; first_name?: string; last_name?: string } | null;

  const [{ data: members, error: mErr }, { data: tasks, error: tErr }, financeRows] =
    await Promise.all([
      from("project_members")
        .select("project_role, user_id, profiles:user_id(id, first_name, last_name)")
        .eq("project_id", projectId),
      from("tasks")
        .select(
          "id, title, status, due_date, primary_assignee_id, assignee:profiles!tasks_primary_assignee_id_fkey(first_name, last_name)",
        )
        .eq("project_id", projectId)
        .is("parent_id", null)
        .eq("archived", false)
        .order("due_date"),
      me.permissions.finance ? supabaseFinanceProjects(projectId) : [],
    ]);
  if (mErr) mapSupabaseError(mErr);
  if (tErr) mapSupabaseError(tErr);

  const memberRows = ((members || []) as Record<string, unknown>[]).map((item) => {
    const profile = item.profiles as { id?: string; first_name?: string; last_name?: string } | null;
    return {
      id: String(profile?.id || item.user_id || ""),
      name: personName(profile),
      project_role: String(item.project_role || "member"),
    };
  });

  const isMember = memberRows.some((m) => m.id === me.id) || me.permissions.manage;
  const taskList = ((tasks || []) as Record<string, unknown>[]).map((item) => {
    const assignee = item.assignee as { first_name?: string; last_name?: string } | null;
    return {
      id: String(item.id),
      title: String(item.title || ""),
      status: String(item.status || ""),
      due_date: String(item.due_date || ""),
      assignee: { name: personName(assignee) },
    };
  });
  const done = taskList.filter((t) => t.status === "done").length;
  const progress = taskList.length ? Math.round((done * 100) / taskList.length) : 0;

  const balance = financeRows[0];
  const finance: ProjectDetail["finance"] = balance ? {
    contract_amount: balance.contract_amount, received: balance.received, receivable: balance.receivable,
    expense: balance.expense, profit: balance.profit, payment_status: balance.payment_status,
  } : null;

  return {
    id: String(row.id),
    name: String(row.name),
    status: String(row.status),
    priority: String(row.priority || "medium"),
    archived: Boolean(row.archived),
    start_date: String(row.start_date || ""),
    due_date: String(row.due_date || ""),
    progress,
    description: String(row.description || ""),
    approval_feedback: (row.project_review_feedback as { note?: string } | null)?.note || "",
    limited: !isMember && me.role === "employee",
    brand: {
      id: String(brand.id || ""),
      name: String(brand.name || ""),
      color: String(brand.color || "#7148D8"),
    },
    manager: {
      id: String(manager?.id || row.primary_manager_id || ""),
      name: personName(manager),
    },
    finance,
    members: memberRows,
    tasks: taskList,
  };
}

export async function supabaseCreateProject(input: {
  brandId: string;
  name: string;
  primaryManagerId: string;
  memberIds?: string[];
  startDate: string;
  dueDate: string;
  contractAmount?: string | number | null;
  description?: string;
}): Promise<{ id: string }> {
  const me = await supabaseMe();
  if (!canCreateProject(me)) {
    throw new ApiError(403, "Энэ үйлдэлд эрхгүй.");
  }
  // SECURITY DEFINER rpc_create_project: permission + brand scope + finance + CEO notify.
  // Direct PostgREST project_finances INSERT is SELECT-only (ledger RPCs own writes).
  const data = await callRpc<{ id?: string } | null>("rpc_create_project", {
    p_brand_id: input.brandId,
    p_name: input.name.trim(),
    p_primary_manager_id: input.primaryManagerId,
    p_start_date: input.startDate,
    p_due_date: input.dueDate,
    p_member_ids: input.memberIds?.length ? input.memberIds : [],
    p_contract_amount: Number(input.contractAmount || 0) || 0,
    p_description: input.description || "",
  });
  const payload = data;
  const projectId = String(payload?.id || "");
  if (!projectId) throw new ApiError(500, "Төсөл үүсгэж чадсангүй.");
  return { id: projectId };
}

export async function supabaseAddProjectMember(projectId: string, userId: string): Promise<void> {
  await callRpc("rpc_project_add_member", { p_project_id: projectId, p_user_id: userId });
}

export async function supabaseRemoveProjectMember(projectId: string, userId: string): Promise<void> {
  await callRpc("rpc_project_remove_member", { p_project_id: projectId, p_user_id: userId });
}

export async function supabaseProjectEligiblePeople(opts: {
  projectId?: string | null;
  brandId?: string | null;
}): Promise<{ id: string; name: string; role?: string }[]> {
  const data = await callRpc<unknown>("rpc_project_eligible_people", {
    p_project_id: opts.projectId || null,
    p_brand_id: opts.brandId || null,
  });
  return (Array.isArray(data) ? data : []).map((row) => {
    const item = row as { id?: string; name?: string; role?: string };
    return {
      id: String(item.id || ""),
      name: String(item.name || "").trim() || "—",
      role: item.role,
    };
  }).filter((row) => row.id);
}

export type BrandDetail = {
  id: string;
  name: string;
  status: string;
  color: string;
  description?: string;
  manager: { name: string; id: string };
  project_count: number;
  client_name?: string;
  contact_email?: string;
  contact_phone?: string;
  contacts_hidden?: boolean;
  projects?: {
    id: string;
    name: string;
    status: string;
    progress: number;
    finance: { receivable: string; profit: string } | null;
  }[];
};

export async function supabaseGetBrandDetail(brandId: string): Promise<BrandDetail> {
  const me = await supabaseMe();
  const { data, error } = await from("brands")
    .select(
      "id, name, status, color, description, client_name, contact_email, contact_phone, primary_manager_id, manager:profiles!brands_primary_manager_id_fkey(id, first_name, last_name)",
    )
    .eq("id", brandId)
    .maybeSingle();
  if (error) mapSupabaseError(error);
  if (!data) throw new ApiError(404, "Брэнд олдсонгүй.");

  const row = data as Record<string, unknown>;
  const manager = row.manager as { id?: string; first_name?: string; last_name?: string } | null;

  let contactsHidden = false;
  let clientName = String(row.client_name || "");
  let contactEmail = String(row.contact_email || "");
  let contactPhone = String(row.contact_phone || "");
  if (!me.permissions.manage && me.role !== "ceo" && me.role !== "super_admin") {
    const { data: contacts, error: cErr } = await getSupabase().rpc("rpc_brand_contacts", {
      p_brand_id: brandId,
    });
    if (cErr) {
      contactsHidden = true;
      clientName = "";
      contactEmail = "";
      contactPhone = "";
    } else {
      const payload = contacts as {
        client_name?: string;
        contact_email?: string;
        contact_phone?: string;
      } | null;
      clientName = payload?.client_name || "";
      contactEmail = payload?.contact_email || "";
      contactPhone = payload?.contact_phone || "";
    }
  }

  const projects = await from("projects")
    .select("id, name, status, project_finances(contract_amount)")
    .eq("brand_id", brandId)
    .eq("archived", false);
  if (projects.error) mapSupabaseError(projects.error);

  const projectRows = ((projects.data || []) as Record<string, unknown>[]).map((item) => ({
    id: String(item.id),
    name: String(item.name || ""),
    status: String(item.status || ""),
    progress: 0,
    finance: null as { receivable: string; profit: string } | null,
  }));

  return {
    id: String(row.id),
    name: String(row.name),
    status: String(row.status || "active"),
    color: String(row.color || "#7148D8"),
    description: String(row.description || ""),
    manager: {
      id: String(manager?.id || row.primary_manager_id || ""),
      name: personName(manager),
    },
    project_count: projectRows.length,
    client_name: clientName,
    contact_email: contactEmail,
    contact_phone: contactPhone,
    contacts_hidden: contactsHidden,
    projects: projectRows,
  };
}

export type PersonRow = {
  id: string;
  name: string;
  email: string;
  position: string;
  department: string;
  employment_status: string;
  skills: string;
  open_tasks: number;
  done_tasks: number;
  workload_percent: number | null;
  role: string;
};

export type TeamRow = { id: string; name: string; members: { name: string }[] };

export async function supabaseListPeople(): Promise<{ results: PersonRow[]; teams: TeamRow[] }> {
  const [{ data: memberships, error: mErr }, { data: profiles, error: pErr }, { data: tasks, error: tErr }, { data: teams, error: teamErr }] =
    await Promise.all([
      from("memberships").select("user_id, role, status").eq("status", "active"),
      from("employee_profiles").select(
        "user_id, position, employment_status, skills, weekly_hours, departments(name), profiles:user_id(id, first_name, last_name, email)",
      ),
      from("tasks").select("id, status, primary_assignee_id, estimated_hours").is("parent_id", null).eq("archived", false),
      from("teams").select("id, name, team_members(user_id, profiles:user_id(first_name, last_name))").eq("archived", false),
    ]);
  if (mErr) mapSupabaseError(mErr);
  if (pErr) mapSupabaseError(pErr);
  if (tErr) mapSupabaseError(tErr);
  if (teamErr) mapSupabaseError(teamErr);

  const roleByUser = new Map<string, string>();
  for (const row of (memberships || []) as { user_id?: string; role?: string }[]) {
    if (row.user_id) roleByUser.set(String(row.user_id), String(row.role || "employee"));
  }

  const taskStats = new Map<string, { open: number; done: number; hours: number }>();
  for (const row of (tasks || []) as {
    primary_assignee_id?: string | null;
    status?: string;
    estimated_hours?: number | string | null;
  }[]) {
    const uid = row.primary_assignee_id ? String(row.primary_assignee_id) : "";
    if (!uid) continue;
    const bucket = taskStats.get(uid) || { open: 0, done: 0, hours: 0 };
    if (row.status === "done") bucket.done += 1;
    else bucket.open += 1;
    if (row.status !== "done") bucket.hours += Number(row.estimated_hours || 0);
    taskStats.set(uid, bucket);
  }

  const results: PersonRow[] = ((profiles || []) as Record<string, unknown>[])
    .map((row) => {
      const profile = row.profiles as {
        id?: string;
        first_name?: string;
        last_name?: string;
        email?: string;
      } | null;
      const dept = row.departments as { name?: string } | null;
      const id = String(profile?.id || row.user_id || "");
      if (!id || !roleByUser.has(id)) return null;
      const stats = taskStats.get(id) || { open: 0, done: 0, hours: 0 };
      const capacity = Number(row.weekly_hours || 0);
      const workload =
        capacity > 0 ? Math.round((stats.hours / capacity) * 100) : null;
      return {
        id,
        name: personName(profile),
        email: profile?.email || "",
        position: String(row.position || ""),
        department: dept?.name || "",
        employment_status: String(row.employment_status || "active"),
        skills: String(row.skills || ""),
        open_tasks: stats.open,
        done_tasks: stats.done,
        workload_percent: workload,
        role: roleByUser.get(id) || "employee",
      } satisfies PersonRow;
    })
    .filter((row): row is PersonRow => Boolean(row));

  const teamRows: TeamRow[] = ((teams || []) as Record<string, unknown>[]).map((row) => {
    const members = (row.team_members as Record<string, unknown>[] | null) || [];
    return {
      id: String(row.id),
      name: String(row.name || ""),
      members: members.map((member) => {
        const profile = member.profiles as { first_name?: string; last_name?: string } | null;
        return { name: personName(profile) };
      }),
    };
  });

  return { results, teams: teamRows };
}

export async function supabaseDirectoryPeople(opts?: {
  projectId?: string | null;
  brandId?: string | null;
}): Promise<{ id: string; name: string; role?: string }[]> {
  if (opts?.projectId || opts?.brandId) {
    return supabaseProjectEligiblePeople(opts);
  }
  const { data, error } = await from("memberships")
    .select("user_id, role, status, profiles:user_id(id, first_name, last_name)")
    .eq("status", "active")
    .neq("role", "client");
  if (error) mapSupabaseError(error);
  return ((data || []) as Record<string, unknown>[])
    .map((row) => {
      const profile = row.profiles as { id?: string; first_name?: string; last_name?: string } | null;
      const id = String(profile?.id || row.user_id || "");
      if (!id) return null;
      return { id, name: personName(profile) };
    })
    .filter((row): row is { id: string; name: string } => Boolean(row));
}
