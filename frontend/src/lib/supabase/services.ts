import { ApiError, type Me } from "../../api";
import { isPasswordPolicySatisfied, mapPasswordErrorMn } from "../passwordPolicy";
import { getSupabase, passwordVerificationClient } from "./client";
import { mapSupabaseError } from "./errors";

type Sb = ReturnType<typeof getSupabase>;
function from(table: string) {
  return (getSupabase() as Sb & { from: (name: string) => ReturnType<Sb["from"]> }).from(table);
}

export async function supabaseMe(): Promise<Me> {
  const { data, error } = await getSupabase().rpc("rpc_me");
  if (error) mapSupabaseError(error);
  return data as Me;
}

export type BrandListRow = {
  id: string;
  name: string;
  color?: string;
  status?: string;
  manager?: { id: string; name: string };
  project_count?: number;
};

export async function supabaseListBrands(): Promise<BrandListRow[]> {
  const client = getSupabase();
  const { data, error } = await client
    .from("brands")
    .select(
      "id, name, color, status, primary_manager_id, manager:profiles!brands_primary_manager_id_fkey(id, first_name, last_name)",
    )
    .order("name");
  if (error) mapSupabaseError(error);

  const { data: projectRows, error: projectError } = await client
    .from("projects")
    .select("id, brand_id")
    .eq("archived", false);
  if (projectError) mapSupabaseError(projectError);

  const counts = new Map<string, number>();
  for (const row of projectRows || []) {
    const brandId = String((row as { brand_id?: string }).brand_id || "");
    if (!brandId) continue;
    counts.set(brandId, (counts.get(brandId) || 0) + 1);
  }

  return ((data || []) as Record<string, unknown>[]).map((row) => {
    const manager = row.manager as { id?: string; first_name?: string; last_name?: string } | null;
    const first = manager?.first_name || "";
    const last = manager?.last_name || "";
    const managerName = `${first} ${last}`.trim();
    return {
      id: String(row.id),
      name: String(row.name || ""),
      color: String(row.color || "#7148D8"),
      status: String(row.status || "active"),
      manager: {
        id: String(manager?.id || row.primary_manager_id || ""),
        name: managerName || "—",
      },
      project_count: counts.get(String(row.id)) || 0,
    };
  });
}

async function registrationGateMessage(): Promise<string> {
  const { data, error } = await getSupabase().rpc("rpc_registration_status");
  if (error || !data) return "Идэвхтэй бүртгэл алга.";
  const status = (data as { status?: string; reason?: string }).status;
  const reason = (data as { reason?: string }).reason || "";
  if (status === "pending") return "Бүртгэл Super Admin-ийн зөвшөөрөл хүлээж байна.";
  if (status === "rejected") return reason || "Бүртгэлийг татгалзсан.";
  if (status === "suspended") return "Бүртгэл түдгэлзсэн.";
  return "Идэвхтэй бүртгэл алга.";
}

export async function supabaseRegistrationPending(): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("rpc_registration_status");
  return !error && (data as { status?: string } | null)?.status === "pending";
}

export async function supabaseSignupMfaGate() {
  const { data } = await getSupabase().auth.getSession();
  if (!data.session?.user.email_confirmed_at) return null;
  const { supabaseWorkspaceMfaStatus, supabaseMfaStatus, supabaseMfaStartEnroll } = await import("./mfa");
  if (await supabaseWorkspaceMfaStatus() || !(await supabaseRegistrationPending())) return null;
  const status = await supabaseMfaStatus();
  if (status.enrolled || status.aal === "aal2") return null;
  return { kind: "enroll" as const, status, enroll: await supabaseMfaStartEnroll() };
}

function mapAuthSignInError(error: { message?: string; code?: string; status?: number }): ApiError {
  const code = (error.code || "").toLowerCase();
  const message = error.message || "";
  if (code === "validation_failed" || /missing email or phone/i.test(message)) {
    return new ApiError(400, "Имэйл болон нууц үгээ оруулна уу.");
  }
  if (code === "email_not_confirmed" || /email not confirmed/i.test(message)) {
    return new ApiError(403, "Имэйлээ баталгаажуулсны дараа нэвтэрнэ үү.");
  }
  if (code === "invalid_credentials" || /invalid login credentials/i.test(message)) {
    return new ApiError(401, "Имэйл эсвэл нууц үг буруу.");
  }
  if (/too many requests|rate limit/i.test(message)) {
    return new ApiError(429, "Хэт олон оролдлого. Түр хүлээнэ үү.");
  }
  // Auth service internals are not user copy: never surface raw unknown GoTrue text.
  if (error.status && error.status >= 500) {
    return new ApiError(500, "Серверт алдаа гарлаа. Дахин оролдоно уу.");
  }
  return new ApiError(error.status && error.status >= 400 ? error.status : 400, "Нэвтэрч чадсангүй.");
}

/** Trim + normalize before Auth API — empty email triggers validation_failed. */
export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function recordLoginAttempt(email: string, success: boolean): Promise<void> {
  try {
    await getSupabase().rpc("rpc_record_login_attempt", {
      p_email: email,
      p_success: success,
    });
  } catch {
    // Never block auth UX on analytics / admin notify side-effects.
  }
}

export async function supabaseSignIn(email: string, password: string): Promise<Me> {
  const normalizedEmail = normalizeAuthEmail(email);
  if (!normalizedEmail || !password) {
    throw new ApiError(400, "Имэйл болон нууц үгээ оруулна уу.");
  }
  const { error } = await getSupabase().auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });
  if (error) {
    await recordLoginAttempt(normalizedEmail, false);
    throw mapAuthSignInError(error);
  }
  const { ensureSessionMfa, MfaSessionPendingError, supabaseWorkspaceMfaStatus } = await import("./mfa");
  const workspace = await supabaseWorkspaceMfaStatus();
  if (workspace?.active && !workspace.verified) await ensureSessionMfa();
  try {
    const me = await supabaseMe();
    if (me.permissions.client) {
      throw new ApiError(403, "Workspace access is restricted to staff.", "workspace_client_excluded");
    }
    // Session MFA for all roles: enroll once / challenge to aal2 before workspace.
    if (!workspace) await ensureSessionMfa(me);
    await recordLoginAttempt(normalizedEmail, true);
    return me;
  } catch (error) {
    if (error instanceof MfaSessionPendingError) {
      // Keep the password session so Login can complete enroll/challenge.
      throw error;
    }
    if (error instanceof ApiError && error.code === "workspace_client_excluded") {
      await getSupabase().auth.signOut({ scope: "local" }).catch(() => undefined);
      throw error;
    }
    if (error instanceof ApiError && error.code === "mfa_required") throw error;
    const signupGate = workspace ? null : await supabaseSignupMfaGate().catch(() => null);
    if (signupGate) throw new MfaSessionPendingError(signupGate, undefined, true);
    const message = await registrationGateMessage();
    await recordLoginAttempt(normalizedEmail, false);
    await getSupabase().auth.signOut({ scope: "local" }).catch(() => undefined);
    throw new ApiError(403, message);
  }
}

export async function supabaseRequestPasswordReset(email: string): Promise<{ message: string }> {
  const normalizedEmail = normalizeAuthEmail(email);
  if (!normalizedEmail) {
    throw new ApiError(400, "Имэйлээ оруулна уу.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new ApiError(400, "Имэйл хаяг буруу байна.");
  }
  // Official hosts only: mementos-app / mementosadmin. Never hardcode unowned mementos.vercel.app.
  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}/login` : undefined;
  const { error } = await getSupabase().auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo,
  });
  if (error) throw mapAuthSignInError(error);
  return {
    message: "Нууц үг сэргээх холбоосыг имэйл рүү илгээлээ. Шалгана уу.",
  };
}

export async function supabaseUpdatePassword(newPassword: string): Promise<void> {
  if (!isPasswordPolicySatisfied(newPassword)) {
    throw new ApiError(400, mapPasswordErrorMn({ code: "weak_password", message: "weak_password" }));
  }
  const { error } = await getSupabase().auth.updateUser({ password: newPassword });
  if (error) throw new ApiError(400, mapPasswordErrorMn(error));
}

export async function supabaseSignOut() {
  const { error } = await getSupabase().auth.signOut({ scope: "global" });
  if (!error) return;
  // Global revoke can fail on network/5xx; still drop the local recovery JWT.
  const local = await getSupabase().auth.signOut({ scope: "local" });
  if (local.error) mapSupabaseError(local.error);
}

export async function supabaseRegister(payload: {
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  password: string;
  password_confirm: string;
}): Promise<{ message: string }> {
  if (payload.password !== payload.password_confirm) {
    throw new ApiError(400, "Нууц үг таарахгүй байна.");
  }
  if (!isPasswordPolicySatisfied(payload.password)) {
    throw new ApiError(400, mapPasswordErrorMn({ code: "weak_password", message: "weak_password" }));
  }
  const { data, error } = await getSupabase().auth.signUp({
    email: payload.email.trim().toLowerCase(),
    password: payload.password,
    options: {
      emailRedirectTo: typeof window !== "undefined" ? window.location.origin + "/login?mode=signup-mfa" : undefined,
      data: {
        first_name: payload.first_name.trim(),
        last_name: payload.last_name.trim(),
        phone: (payload.phone || "").trim(),
      },
    },
  });
  if (error) {
    if (/already registered|already been registered/i.test(error.message)) {
      throw new ApiError(409, "Энэ имэйл бүртгэлтэй байна.");
    }
    throw new ApiError(400, mapPasswordErrorMn(error));
  }
  if (!data.session && !data.user) {
    throw new ApiError(400, "Бүртгэж чадсангүй.");
  }
  // handle_new_user trigger writes registration_requests even without a session.
  // When a session exists, also call the RPC (idempotent) so phone is stored.
  if (data.session) {
    const { data: reg, error: regError } = await getSupabase().rpc("rpc_submit_registration", {
      p_phone: (payload.phone || "").trim(),
    });
    if (regError) mapSupabaseError(regError);
    const message =
      (reg as { message?: string } | null)?.message ||
      "Хүсэлт илгээгдлээ. Super Admin зөвшөөрсний дараа нэвтэрнэ.";
    return { message };
  }
  return {
    message:
      "Бүртгэл үүслээ. Имэйлээ баталгаажуулсны дараа Super Admin зөвшөөрлийг хүлээнэ үү.",
  };
}

export async function supabaseChangePassword(currentPassword: string, newPassword: string) {
  if (!isPasswordPolicySatisfied(newPassword)) {
    throw new ApiError(400, mapPasswordErrorMn({ code: "weak_password", message: "weak_password" }));
  }
  const client = getSupabase();
  const { data: userData } = await client.auth.getUser();
  const email = userData.user?.email;
  if (!email) throw new ApiError(401, "Нэвтрээгүй байна.");
  const verifier = passwordVerificationClient();
  const { error: reauthError } = await verifier.auth.signInWithPassword({
    email,
    password: currentPassword,
  });
  if (reauthError) {
    if (reauthError.code === "invalid_credentials") throw new ApiError(400, "Одоогийн нууц үг буруу.");
    mapSupabaseError(reauthError);
  }
  const { error: closeError } = await verifier.auth.signOut({ scope: "local" });
  if (closeError) mapSupabaseError(closeError);
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw new ApiError(400, mapPasswordErrorMn(error));
}

export type ProjectListRow = {
  id: string;
  name: string;
  status: string;
  priority?: string;
  archived?: boolean;
  start_date?: string | null;
  due_date?: string | null;
  progress?: number;
  board_order?: number;
  brand: { id: string; name: string; color?: string };
  manager?: { name: string; id?: string };
};

export type TaskListRow = {
  id: string;
  title: string;
  due_date: string;
  start_date?: string | null;
  priority?: string;
  status: string;
  overdue: boolean;
  requires_deliverable?: boolean;
  assignee: { name: string; id?: string };
  collaborators?: { id: string; name: string }[];
  project: { brand: string; id?: string; name?: string; status?: string; archived?: boolean };
};

export type DashboardSummary = {
  projects: { total: number; active: number; planned: number; done: number };
  tasks: Record<string, number>;
  approvals_pending: number;
  finance: null | {
    contract_amount: string;
    received: string;
    receivable: string;
    expense: string;
    profit: string;
  };
  upcoming: { id: string; title: string; due_date: string; status: string; assignee: { name: string } }[];
  workload: { hours: string; capacity: number; percent: number | null };
  refreshed_at: string;
};

/** Calendar day in Asia/Ulaanbaatar (product display timezone). */
function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ulaanbaatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isOverdue(due: string | null | undefined, status: string): boolean {
  if (!due || status === "done") return false;
  return due < todayIso();
}

function personName(profile: { first_name?: string; last_name?: string } | null | undefined): string {
  if (!profile) return "—";
  return `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "—";
}

export async function supabaseListProjects(opts?: { includeArchived?: boolean }): Promise<ProjectListRow[]> {
  const client = getSupabase();
  let query = client
    .from("projects")
    .select(
      "id, name, status, priority, archived, start_date, due_date, board_order, brand_id, brands(id, name, color), primary_manager_id, manager:profiles!projects_primary_manager_id_fkey(id, first_name, last_name)",
    )
    .order("board_order", { ascending: true })
    .order("due_date", { ascending: true })
    .order("name", { ascending: true });
  if (!opts?.includeArchived) query = query.eq("archived", false);
  const { data, error } = await query;
  if (error) mapSupabaseError(error);

  const { data: taskRows, error: taskError } = await client
    .from("tasks")
    .select("project_id, status")
    .is("parent_id", null)
    .eq("archived", false);
  if (taskError) mapSupabaseError(taskError);

  const progressByProject = new Map<string, { total: number; done: number }>();
  for (const row of (taskRows || []) as { project_id: string; status: string }[]) {
    const bucket = progressByProject.get(row.project_id) || { total: 0, done: 0 };
    bucket.total += 1;
    if (row.status === "done") bucket.done += 1;
    progressByProject.set(row.project_id, bucket);
  }

  return ((data || []) as Record<string, unknown>[]).map((row) => {
    const brand = (row.brands as { id: string; name: string; color?: string } | null) || {
      id: String(row.brand_id || ""),
      name: "",
      color: "#7148D8",
    };
    const manager = row.manager as { id?: string; first_name?: string; last_name?: string } | null;
    const progress = progressByProject.get(String(row.id));
    return {
      id: String(row.id),
      name: String(row.name),
      status: String(row.status),
      priority: String(row.priority || "medium"),
      archived: Boolean(row.archived),
      start_date: (row.start_date as string | null) || null,
      due_date: (row.due_date as string | null) || null,
      board_order: Number(row.board_order ?? 0),
      progress: progress && progress.total > 0 ? Math.round((progress.done * 100) / progress.total) : 0,
      brand,
      manager: {
        name: personName(manager),
        id: manager?.id || (row.primary_manager_id ? String(row.primary_manager_id) : undefined),
      },
    };
  });
}

export async function supabaseListTasks(opts?: { mine?: boolean; userId?: string; includeSubtasks?: boolean }): Promise<TaskListRow[]> {
  const client = getSupabase();
  let contributorIds: string[] = [];
  if (opts?.mine && opts.userId) {
    const { data: contrib, error: contribError } = await client
      .from("task_contributors")
      .select("task_id")
      .eq("user_id", opts.userId);
    if (contribError) mapSupabaseError(contribError);
    contributorIds = ((contrib || []) as { task_id: string }[]).map((row) => row.task_id);
  }

  let query = client
    .from("tasks")
    .select(
      "id, title, status, priority, start_date, due_date, primary_assignee_id, parent_id, archived, requires_deliverable, projects(id, name, status, archived, brand_id, brands(name)), profiles:primary_assignee_id(id, first_name, last_name), task_contributors(user_id, profiles:user_id(id, first_name, last_name))",
    )
    .eq("archived", false)
    .order("due_date", { ascending: true });
  if (!opts?.includeSubtasks) query = query.is("parent_id", null);

  if (opts?.mine && opts.userId) {
    const parts = [`primary_assignee_id.eq.${opts.userId}`];
    if (contributorIds.length) parts.push(`id.in.(${contributorIds.join(",")})`);
    query = query.or(parts.join(","));
  }

  const { data, error } = await query;
  if (error) mapSupabaseError(error);
  return ((data || []) as Record<string, unknown>[]).map((row) => {
    const project = row.projects as
      | { id?: string; name?: string; status?: string; archived?: boolean; brands?: { name?: string } | null }
      | null;
    const profile = row.profiles as { id?: string; first_name?: string; last_name?: string } | null;
    const contributors = (row.task_contributors as
      | { user_id?: string; profiles?: { id?: string; first_name?: string; last_name?: string } | null }[]
      | null) || [];
    const due = (row.due_date as string | null) || "";
    const start = (row.start_date as string | null) || null;
    const status = String(row.status);
    return {
      id: String(row.id),
      title: String(row.title),
      due_date: due,
      start_date: start,
      priority: String(row.priority || "medium"),
      status,
      overdue: isOverdue(due || null, status),
      requires_deliverable: Boolean(row.requires_deliverable),
      assignee: {
        name: personName(profile),
        id: profile?.id || (row.primary_assignee_id ? String(row.primary_assignee_id) : undefined),
      },
      collaborators: contributors.map((entry) => ({
        id: entry.profiles?.id || String(entry.user_id || ""),
        name: personName(entry.profiles),
      })).filter((entry) => entry.id),
      project: {
        id: project?.id,
        name: project?.name,
        brand: project?.brands?.name || "",
        status: project?.status,
        archived: project?.archived,
      },
    };
  });
}

export type AttachmentListRow = {
  id: string;
  name: string;
  kind: string;
  url: string;
  mime?: string;
  size?: number;
  version?: number;
  task_id?: string | null;
  brand_id: string | null;
  brand_name: string | null;
  project_id: string | null;
  project_name: string | null;
  uploader: { id?: string; name: string };
  created_at: string;
  shared: { id: string; name: string }[];
};

export type ApprovalListRow = {
  id: string;
  comment: string;
  requested_by: { name: string };
  task: {
    id: string;
    title: string;
    status: string;
    project: { name: string; brand: string };
  };
  deliverables?: {
    version_number: number;
    attachments: { attachment_id: string; name: string; mime?: string; size?: number }[];
  }[];
};

export async function supabaseListApprovals(): Promise<ApprovalListRow[]> {
  const { data, error } = await from("approvals")
    .select(
      "id, comment, status, requested_by_id, tasks(id, title, status, projects(name, brands(name))), profiles:requested_by_id(first_name, last_name), deliverable_submissions(id, version_number, deliverable_submission_attachments(attachment_id, attachments(id, name, mime, size)))",
    )
    .eq("status", "pending")
    .order("requested_at", { ascending: true });
  if (error) mapSupabaseError(error);
  return ((data || []) as Record<string, unknown>[]).map((row) => {
    const task = row.tasks as
      | { id?: string; title?: string; status?: string; projects?: { name?: string; brands?: { name?: string } | null } | null }
      | null;
    const profile = row.profiles as { first_name?: string; last_name?: string } | null;
    const submissions = (row.deliverable_submissions as
      | {
          version_number?: number;
          deliverable_submission_attachments?: {
            attachment_id?: string;
            attachments?: { id?: string; name?: string; mime?: string; size?: number } | null;
          }[];
        }[]
      | null) || [];
    return {
      id: String(row.id),
      comment: String(row.comment || ""),
      requested_by: {
        name: profile ? `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "—" : "—",
      },
      task: {
        id: String(task?.id || ""),
        title: String(task?.title || ""),
        status: String(task?.status || ""),
        project: {
          name: task?.projects?.name || "",
          brand: task?.projects?.brands?.name || "",
        },
      },
      deliverables: submissions.map((submission) => ({
        version_number: Number(submission.version_number || 1),
        attachments: (submission.deliverable_submission_attachments || [])
          .map((link) => ({
            attachment_id: String(link.attachments?.id || link.attachment_id || ""),
            name: String(link.attachments?.name || "файл"),
            mime: link.attachments?.mime ? String(link.attachments.mime) : undefined,
            size: typeof link.attachments?.size === "number" ? link.attachments.size : undefined,
          }))
          .filter((file) => file.attachment_id),
      })),
    };
  });
}

export async function supabaseListAttachments(): Promise<AttachmentListRow[]> {
  const { data, error } = await from("attachments")
    .select(
      "id, name, kind, mime, size, version, external_url, storage_path, brand_id, project_id, task_id, created_at, uploaded_by_id, archived, brands(name), projects(name), profiles:uploaded_by_id(first_name, last_name)",
    )
    .eq("archived", false)
    .order("created_at", { ascending: false });
  if (error) mapSupabaseError(error);
  return ((data || []) as Record<string, unknown>[]).map((row) => {
    const brand = row.brands as { name?: string } | null;
    const project = row.projects as { name?: string } | null;
    const profile = row.profiles as { first_name?: string; last_name?: string } | null;
    const kind = String(row.kind || "file");
    const name = String(row.name);
    return {
      id: String(row.id),
      name,
      kind,
      url: String(row.external_url || ""),
      mime: row.mime ? String(row.mime) : guessAttachmentMime(name),
      size: typeof row.size === "number" ? row.size : undefined,
      version: typeof row.version === "number" ? row.version : undefined,
      task_id: row.task_id ? String(row.task_id) : null,
      brand_id: row.brand_id ? String(row.brand_id) : null,
      brand_name: brand?.name || null,
      project_id: row.project_id ? String(row.project_id) : null,
      project_name: project?.name || null,
      uploader: {
        id: row.uploaded_by_id ? String(row.uploaded_by_id) : undefined,
        name: profile ? `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "—" : "—",
      },
      created_at: String(row.created_at || ""),
      shared: [],
    };
  });
}

function guessAttachmentMime(name: string): string | undefined {
  const lower = name.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|svg|bmp)$/.test(lower)) {
    if (lower.endsWith(".svg")) return "image/svg+xml";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".gif")) return "image/gif";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".bmp")) return "image/bmp";
    return "image/png";
  }
  if (lower.endsWith(".pdf")) return "application/pdf";
  return undefined;
}

export async function supabaseDashboardSummary(): Promise<DashboardSummary> {
  const me = await supabaseMe();
  const mine = me.role === "employee";
  const [projects, tasks] = await Promise.all([
    supabaseListProjects(),
    supabaseListTasks({ mine, userId: me.id }),
  ]);
  const { count: approvalsPending } = await getSupabase()
    .from("approvals")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  const plannedAwaitingCeo = me.permissions.matrix?.["project.approve"]
    ? projects.filter((row) => row.status === "planned" && !row.archived).length
    : 0;

  const taskCounts: Record<string, number> = {
    todo: 0,
    in_progress: 0,
    in_review: 0,
    revision: 0,
    done: 0,
    overdue: 0,
  };
  for (const row of tasks) {
    taskCounts[row.status] = (taskCounts[row.status] || 0) + 1;
    if (row.overdue) taskCounts.overdue += 1;
  }

  const upcoming = tasks
    .filter((row) => row.status !== "done" && row.due_date)
    .slice(0, 6)
    .map((row) => ({
      id: row.id,
      title: row.title,
      due_date: row.due_date,
      status: row.status,
      assignee: row.assignee,
    }));

  return {
    projects: {
      total: projects.length,
      active: projects.filter((row) => row.status === "in_progress").length,
      planned: projects.filter((row) => row.status === "planned").length,
      done: projects.filter((row) => row.status === "done").length,
    },
    tasks: taskCounts,
    approvals_pending: me.permissions.approve
      ? (approvalsPending || 0) + plannedAwaitingCeo
      : 0,
    finance: null,
    upcoming,
    workload: { hours: "0", capacity: 40, percent: null },
    refreshed_at: new Date().toISOString(),
  };
}
