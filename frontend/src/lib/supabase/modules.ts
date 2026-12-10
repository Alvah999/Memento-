import { ApiError } from "../../api";
import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";
import { isMfaRequiredError } from "./mfaAssurance";
import { callRpc } from "./rpc";
import { supabaseSendChatMessage } from "./mutations";
import {
  supabaseListBrands,
  supabaseListProjects,
  supabaseListTasks,
  supabaseMe,
  type ProjectListRow,
  type TaskListRow,
} from "./services";

type Sb = ReturnType<typeof getSupabase>;
/** Untyped table access until generated types cover all dual-run tables. */
function from(table: string) {
  return (getSupabase() as Sb & { from: (name: string) => ReturnType<Sb["from"]> }).from(table);
}

export type ChatListRow = {
  id: string;
  project: { id?: string; name: string; brand: string };
  read_only: boolean;
  last_message: string;
  unread: number;
};

export type ChatMessage = {
  id: string;
  body: string;
  sender: { name: string };
  created_at: string;
  mine: boolean;
  attachments?: { id: string; name: string; mime?: string; size?: number; kind?: string }[];
};

export type FinanceProjectRow = {
  project: { id: string; name: string; brand: { name: string } };
  contract_amount: string;
  received: string;
  receivable: string;
  expense: string;
  profit: string;
  payment_status: string;
};

export type FinanceSummary = {
  totals: {
    contract_amount: string;
    received: string;
    receivable: string;
    expense: string;
    profit: string;
  };
  projects: FinanceProjectRow[];
};

export type CrmBrandRow = {
  id: string;
  name: string;
  client_name?: string;
  contact_email?: string;
  contact_phone?: string;
  status: string;
  contacts_hidden?: boolean;
};

export type DirectoryClient = { id: string; name: string; email?: string; brand_ids: string[] };

export type PortalSummary = {
  brands: { id: string; name: string; color: string }[];
  materials: {
    id: string;
    name: string;
    description: string;
    kind: string;
    url: string;
    brand: string;
    project: string;
    version: number;
    storage_path?: string | null;
  }[];
  feedback_count: number;
};

function money(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function payStatus(contract: number, received: number): string {
  if (contract <= 0 || received <= 0) return "unpaid";
  if (received >= contract) return "paid";
  return "partial";
}

function personName(profile: { first_name?: string; last_name?: string } | null | undefined): string {
  if (!profile) return "—";
  return `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "—";
}

function chatReadOnly(
  project: { status?: string; archived?: boolean } | null | undefined,
  client: boolean,
): boolean {
  if (client) return true;
  return Boolean(project?.archived || project?.status === "done");
}

async function loadConversationProject(conversationId: string): Promise<{
  status?: string;
  archived?: boolean;
  name?: string;
} | null> {
  const { data, error } = await from("conversations")
    .select("id, projects(name, status, archived)")
    .eq("id", conversationId)
    .maybeSingle();
  if (error) mapSupabaseError(error);
  const project = (data as { projects?: { name?: string; status?: string; archived?: boolean } | null } | null)
    ?.projects;
  return project || null;
}

export async function supabaseListChats(): Promise<ChatListRow[]> {
  const me = await supabaseMe();
  const { data, error } = await from("conversations").select(
    "id, project_id, projects(id, name, status, archived, brands(name))",
  );
  if (error) mapSupabaseError(error);

  const rows = (data || []) as Record<string, unknown>[];
  const { data: cursors, error: cursorError } = await from("read_cursors")
    .select("conversation_id, last_read_at")
    .eq("user_id", me.id);
  if (cursorError) mapSupabaseError(cursorError);
  const cursorMap = new Map(
    ((cursors || []) as { conversation_id: string; last_read_at: string }[]).map((row) => [
      row.conversation_id,
      row.last_read_at,
    ]),
  );

  // Per-conversation last message + unread (avoids PostgREST 1000-row cap truncating older threads).
  const stats = await Promise.all(
    rows.map(async (row) => {
      const id = String(row.id);
      const { data: lastRows, error: lastError } = await from("messages")
        .select("body, created_at, sender_id, message_attachments(attachments(name))")
        .eq("conversation_id", id)
        .order("created_at", { ascending: false })
        .limit(1);
      if (lastError) mapSupabaseError(lastError);
      const last = ((lastRows || []) as {
        body: string;
        created_at: string;
        sender_id: string;
        message_attachments?: { attachments?: { name?: string } | null }[] | null;
      }[])[0];
      const body = (last?.body || "").trim();
      let lastPreview = body;
      if (!lastPreview && last) {
        const names = (last.message_attachments || [])
          .map((link) => link.attachments?.name || "")
          .filter(Boolean);
        lastPreview = names.length === 1 ? names[0]! : names.length ? "файл илгээлээ" : "";
      }

      let unreadQuery = from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", id)
        .neq("sender_id", me.id);
      const lastRead = cursorMap.get(id);
      if (lastRead) unreadQuery = unreadQuery.gt("created_at", lastRead);
      const { count, error: unreadError } = await unreadQuery;
      if (unreadError) mapSupabaseError(unreadError);

      return { id, last: lastPreview, unread: count || 0 };
    }),
  );
  const statsById = new Map(stats.map((row) => [row.id, row]));

  return rows.map((row) => {
    const project = row.projects as {
      id?: string;
      name?: string;
      status?: string;
      archived?: boolean;
      brands?: { name?: string } | null;
    } | null;
    const stat = statsById.get(String(row.id));
    return {
      id: String(row.id),
      project: {
        id: project?.id ? String(project.id) : row.project_id ? String(row.project_id) : undefined,
        name: project?.name || "",
        brand: project?.brands?.name || "",
      },
      read_only: chatReadOnly(project, me.permissions.client),
      last_message: stat?.last || "",
      unread: stat?.unread || 0,
    };
  });
}

export async function supabaseListMessages(conversationId: string): Promise<{
  messages: ChatMessage[];
  read_only: boolean;
}> {
  const me = await supabaseMe();
  const project = await loadConversationProject(conversationId);
  const rows: Record<string, unknown>[] = [];
  const pageSize = 500;
  for (let first = 0; ; first += pageSize) {
    const { data, error } = await from("messages")
      .select("id, body, created_at, sender_id, profiles:sender_id(first_name, last_name), message_attachments(attachment_id, attachments(id, name, mime, size, kind))")
      .eq("conversation_id", conversationId)
      .order("created_at")
      .order("id")
      .range(first, first + pageSize - 1);
    if (error) mapSupabaseError(error);
    const page = (data || []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return {
    read_only: chatReadOnly(project, me.permissions.client),
    messages: rows.map((row) => {
      const profile = row.profiles as { first_name?: string; last_name?: string } | null;
      const links = (row.message_attachments as
        | {
            attachment_id?: string;
            attachments?: { id?: string; name?: string; mime?: string; size?: number; kind?: string } | null;
          }[]
        | null) || [];
      return {
        id: String(row.id),
        body: String(row.body),
        created_at: String(row.created_at),
        sender: { name: personName(profile) },
        mine: String(row.sender_id) === me.id,
        attachments: links
          .map((link) => {
            const att = link.attachments;
            if (!att?.id && !link.attachment_id) return null;
            return {
              id: String(att?.id || link.attachment_id),
              name: String(att?.name || "файл"),
              mime: att?.mime ? String(att.mime) : undefined,
              size: typeof att?.size === "number" ? att.size : undefined,
              kind: att?.kind ? String(att.kind) : undefined,
            };
          })
          .filter(Boolean) as ChatMessage["attachments"],
      };
    }),
  };
}

export async function supabaseSendMessage(
  conversationId: string,
  body: string,
  attachmentIds: string[] = [],
): Promise<void> {
  try {
    await supabaseSendChatMessage(conversationId, body, attachmentIds);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/read_only|42501|forbidden/i.test(message)) {
      mapSupabaseError({ message: "read_only" });
    }
    throw error;
  }
}

export async function supabaseMarkChatRead(conversationId: string, messageId: string): Promise<void> {
  await callRpc("rpc_mark_chat_read", { p_conversation_id: conversationId, p_message_id: messageId });
}

/** Subscribe to new messages; returns unsubscribe. */
export function supabaseSubscribeMessages(conversationId: string, onChange: () => void): () => void {
  const channel = getSupabase()
    .channel(`conversation:${conversationId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
      () => onChange(),
    )
    .subscribe();
  return () => {
    void getSupabase().removeChannel(channel);
  };
}

export async function supabaseFinanceSummary(): Promise<FinanceSummary> {
  // Include archived projects to match Django project_detail_qs finance totals.
  const { data: projects, error } = await from("projects").select(
    "id, name, brand_id, brands(name), project_finances(contract_amount)",
  );
  if (error) mapSupabaseError(error);

  const projectIds = ((projects || []) as { id: string }[]).map((row) => row.id);
  const { data: ledger, error: ledgerError } = projectIds.length
    ? await from("ledger_entries").select("id, project_id, kind, amount, reverses_id").in("project_id", projectIds)
    : { data: [], error: null };
  if (ledgerError) mapSupabaseError(ledgerError);

  const reversed = new Set(
    ((ledger || []) as { reverses_id?: string | null }[])
      .map((row) => row.reverses_id)
      .filter(Boolean) as string[],
  );

  const byProject = new Map<string, { received: number; expense: number }>();
  for (const row of (ledger || []) as {
    id: string;
    project_id: string;
    kind: string;
    amount: number | string;
    reverses_id?: string | null;
  }[]) {
    if (row.reverses_id || reversed.has(row.id)) continue;
    const bucket = byProject.get(row.project_id) || { received: 0, expense: 0 };
    const amount = Number(row.amount || 0);
    if (row.kind === "payment") bucket.received += amount;
    if (row.kind === "expense") bucket.expense += amount;
    byProject.set(row.project_id, bucket);
  }

  const rows: FinanceProjectRow[] = ((projects || []) as Record<string, unknown>[]).map((row) => {
    const brand = row.brands as { name?: string } | null;
    const finance = row.project_finances as { contract_amount?: number | string } | null;
    const contract = Number(finance?.contract_amount || 0);
    const bucket = byProject.get(String(row.id)) || { received: 0, expense: 0 };
    return {
      project: {
        id: String(row.id),
        name: String(row.name),
        brand: { name: brand?.name || "" },
      },
      contract_amount: money(contract),
      received: money(bucket.received),
      receivable: money(contract - bucket.received),
      expense: money(bucket.expense),
      profit: money(contract - bucket.expense),
      payment_status: payStatus(contract, bucket.received),
    };
  });

  const totals = rows.reduce(
    (sum, row) => ({
      contract_amount: sum.contract_amount + Number(row.contract_amount),
      received: sum.received + Number(row.received),
      receivable: sum.receivable + Number(row.receivable),
      expense: sum.expense + Number(row.expense),
      profit: sum.profit + Number(row.profit),
    }),
    { contract_amount: 0, received: 0, receivable: 0, expense: 0, profit: 0 },
  );

  return {
    totals: {
      contract_amount: money(totals.contract_amount),
      received: money(totals.received),
      receivable: money(totals.receivable),
      expense: money(totals.expense),
      profit: money(totals.profit),
    },
    projects: rows,
  };
}

export async function supabaseCrmBrands(): Promise<CrmBrandRow[]> {
  const brands = await supabaseListBrands();
  const details = await Promise.all(
    brands.map(async (brand) => {
      const status = brand.status || "active";
      const { data, error } = await getSupabase().rpc("rpc_brand_contacts", { p_brand_id: brand.id });
      if (error) {
        return {
          id: brand.id,
          name: brand.name,
          status,
          contacts_hidden: true,
        } satisfies CrmBrandRow;
      }
      const payload = data as {
        client_name?: string;
        contact_email?: string;
        contact_phone?: string;
      } | null;
      return {
        id: brand.id,
        name: brand.name,
        client_name: payload?.client_name || "",
        contact_email: payload?.contact_email || "",
        contact_phone: payload?.contact_phone || "",
        status,
        contacts_hidden: false,
      } satisfies CrmBrandRow;
    }),
  );
  return details;
}

export async function supabaseDirectoryClients(): Promise<DirectoryClient[]> {
  const { data, error } = await from("client_brands").select(
    "brand_id, user_id, profiles:user_id(id, first_name, last_name, email)",
  );
  if (error) mapSupabaseError(error);
  const byUser = new Map<string, DirectoryClient>();
  for (const row of (data || []) as Record<string, unknown>[]) {
    const profile = row.profiles as {
      id?: string;
      first_name?: string;
      last_name?: string;
      email?: string;
    } | null;
    const id = String(profile?.id || row.user_id || "");
    if (!id) continue;
    const existing = byUser.get(id) || {
      id,
      name: personName(profile),
      email: profile?.email || "",
      brand_ids: [] as string[],
    };
    existing.brand_ids.push(String(row.brand_id));
    byUser.set(id, existing);
  }
  return [...byUser.values()];
}

export async function supabasePortalSummary(): Promise<PortalSummary> {
  const me = await supabaseMe();
  const { data: links, error } = await from("client_brands")
    .select("brand_id, brands(id, name, color)")
    .eq("user_id", me.id);
  if (error) mapSupabaseError(error);

  const brands = ((links || []) as Record<string, unknown>[])
    .map((row) => row.brands as { id?: string; name?: string; color?: string } | null)
    .filter(Boolean)
    .map((brand) => ({
      id: String(brand!.id),
      name: String(brand!.name || ""),
      color: String(brand!.color || "#7148D8"),
    }));

  // Only unarchived attachments explicitly shared with this client.
  const { data: shares, error: shareError } = await from("attachment_shares")
    .select(
      "attachment_id, attachments(id, name, description, kind, external_url, storage_path, version, archived, brands(name), projects(name))",
    )
    .eq("user_id", me.id);
  if (shareError) mapSupabaseError(shareError);

  const materials = ((shares || []) as Record<string, unknown>[])
    .map((row) => row.attachments as Record<string, unknown> | null)
    .filter((attachment): attachment is Record<string, unknown> => Boolean(attachment) && !attachment!.archived)
    .map((attachment) => {
      const brand = attachment.brands as { name?: string } | null;
      const project = attachment.projects as { name?: string } | null;
      return {
        id: String(attachment.id),
        name: String(attachment.name || ""),
        description: String(attachment.description || ""),
        kind: String(attachment.kind || "file"),
        url: String(attachment.external_url || ""),
        brand: brand?.name || "",
        project: project?.name || "",
        version: Number(attachment.version || 1),
        storage_path: attachment.storage_path ? String(attachment.storage_path) : null,
      };
    });

  const { count } = await from("client_feedback")
    .select("id", { count: "exact", head: true })
    .eq("author_id", me.id);

  return { brands, materials, feedback_count: count || 0 };
}

export async function supabaseAttachmentSignedUrl(attachmentId: string): Promise<{
  url: string;
  name: string;
  kind: string;
  mime?: string;
}> {
  const { data, error } = await from("attachments")
    .select("id, name, kind, mime, external_url, storage_path")
    .eq("id", attachmentId)
    .maybeSingle();
  if (error) mapSupabaseError(error);
  const row = data as {
    name?: string;
    kind?: string;
    mime?: string | null;
    external_url?: string | null;
    storage_path?: string | null;
  } | null;
  if (!row) throw mapSupabaseError({ message: "not_found", code: "P0002" });
  const mime = row.mime || guessMimeFromName(row.name || "") || undefined;
  if (row.kind === "link" && row.external_url) {
    return { url: row.external_url, name: row.name || "link", kind: "link", mime };
  }
  if (!row.storage_path) mapSupabaseError({ message: "file_missing", code: "P0002" });
  const { data: signed, error: signError } = await getSupabase()
    .storage.from("materials")
    .createSignedUrl(row.storage_path!, 120);
  if (signError || !signed?.signedUrl) mapSupabaseError(signError || { message: "signed_url_failed" });
  return {
    url: signed!.signedUrl,
    name: row.name || "file",
    kind: row.kind || "file",
    mime,
  };
}

function guessMimeFromName(name: string): string | undefined {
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

export async function supabaseDownloadAttachment(attachmentId: string, filename: string): Promise<void> {
  const signed = await supabaseAttachmentSignedUrl(attachmentId);
  if (signed.kind === "link") {
    window.open(signed.url, "_blank", "noopener,noreferrer");
    return;
  }
  const response = await fetch(signed.url);
  if (!response.ok) mapSupabaseError({ message: "download_failed" });
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename || signed.name || "file";
  link.click();
  URL.revokeObjectURL(link.href);
}

export async function supabasePortalFeedback(): Promise<
  { id: string; kind: string; body: string; material: string }[]
> {
  const me = await supabaseMe();
  const { data, error } = await from("client_feedback")
    .select("id, kind, body, attachments(name)")
    .eq("author_id", me.id)
    .order("created_at", { ascending: false });
  if (error) mapSupabaseError(error);
  return ((data || []) as Record<string, unknown>[]).map((row) => {
    const attachment = row.attachments as { name?: string } | null;
    return {
      id: String(row.id),
      kind: String(row.kind || "comment"),
      body: String(row.body || ""),
      material: attachment?.name || "",
    };
  });
}

export async function supabaseSendPortalFeedback(
  attachmentId: string,
  body: string,
  kind: string,
): Promise<void> {
  const me = await supabaseMe();
  const { error } = await from("client_feedback").insert({
    attachment_id: attachmentId,
    author_id: me.id,
    kind: kind || "comment",
    body: body.trim(),
  } as never);
  if (error) mapSupabaseError(error);
}

export async function supabaseOrganizationSettings(): Promise<Record<string, string>> {
  const { data, error } = await from("organizations")
    .select("id, name, email, phone, address, timezone, currency")
    .limit(1)
    .maybeSingle();
  if (error) mapSupabaseError(error);
  if (!data) mapSupabaseError({ message: "no_organization" });
  const row = data as {
    id: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    timezone: string;
    currency: string;
  };
  return {
    id: row.id,
    name: row.name || "",
    email: row.email || "",
    phone: row.phone || "",
    address: row.address || "",
    timezone: row.timezone || "Asia/Ulaanbaatar",
    currency: row.currency || "MNT",
  };
}

export async function supabaseUpdateOrganizationSettings(
  patch: Record<string, string>,
): Promise<Record<string, string>> {
  const current = await supabaseOrganizationSettings();
  const { data, error } = await from("organizations")
    .update({
      name: patch.name ?? current.name,
      email: patch.email ?? current.email,
      phone: patch.phone ?? current.phone,
      address: patch.address ?? current.address,
    } as never)
    .eq("id", current.id)
    .select("id, name, email, phone, address, timezone, currency")
    .single();
  if (error) mapSupabaseError(error);
  const row = data as {
    id: string;
    name: string;
    email: string;
    phone: string;
    address: string;
    timezone: string;
    currency: string;
  };
  return {
    id: row.id,
    name: row.name || "",
    email: row.email || "",
    phone: row.phone || "",
    address: row.address || "",
    timezone: row.timezone || "Asia/Ulaanbaatar",
    currency: row.currency || "MNT",
  };
}

export async function supabaseDecideApproval(
  approvalId: string,
  action: "approve" | "request-revision",
  opts?: { reason?: string; comment?: string },
): Promise<void> {
  await callRpc("rpc_decide_approval", {
    p_approval_id: approvalId,
    p_action: action,
    p_reason: opts?.reason || "",
    p_comment: opts?.comment || "",
  });
}

export type CalendarFeed = {
  projects?: ProjectListRow[];
  tasks?: TaskListRow[];
  items: {
    kind: string;
    id: string;
    title: string;
    start: string;
    end: string;
    status?: string;
    project_id?: string | null;
  }[];
  holidays: { date: string; name: string }[];
};

export async function supabaseCalendarFeed(): Promise<CalendarFeed> {
  const [{ data: events, error: eventError }, { data: holidays, error: holidayError }, projects, tasks] =
    await Promise.all([
      from("calendar_events").select("id, title, starts_at, ends_at, project_id").order("starts_at"),
      from("holidays").select("date, name").order("date"),
      supabaseListProjects(),
      supabaseListTasks({ includeSubtasks: true }),
    ]);
  if (eventError) mapSupabaseError(eventError);
  if (holidayError) mapSupabaseError(holidayError);

  const items: CalendarFeed["items"] = [];
  for (const project of projects) {
    if (!project.start_date && !project.due_date) continue;
    items.push({
      kind: "project",
      id: project.id,
      title: project.name,
      start: project.start_date || project.due_date || "",
      end: project.due_date || project.start_date || "",
      status: project.status,
      project_id: project.id,
    });
  }
  for (const task of tasks) {
    if (!task.start_date && !task.due_date) continue;
    items.push({
      kind: "task",
      id: task.id,
      title: task.title,
      start: task.start_date || task.due_date || "",
      end: task.due_date || task.start_date || "",
      status: task.status,
      project_id: task.project.id || null,
    });
  }
  for (const row of (events || []) as {
    id: string;
    title: string;
    starts_at: string;
    ends_at: string;
    project_id: string | null;
  }[]) {
    items.push({
      kind: "event",
      id: row.id,
      title: row.title,
      start: row.starts_at,
      end: row.ends_at,
      project_id: row.project_id,
    });
  }

  return {
    items,
    projects,
    tasks,
    holidays: ((holidays || []) as { date: string; name: string }[]).map((row) => ({
      date: row.date,
      name: row.name,
    })),
  };
}

export async function supabaseCreateCalendarEvent(input: {
  title: string;
  startsAt: string;
  endsAt: string;
  projectId?: string | null;
  description?: string;
  recurrence?: { frequency: string } | null;
}): Promise<{ id: string }> {
  const recurrence = input.recurrence?.frequency !== "none" ? input.recurrence : null;
  const data = await callRpc<{ id?: string } | null>(
    recurrence ? "rpc_create_recurring_calendar_event" : "rpc_create_calendar_event", {
    p_title: input.title,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_project_id: input.projectId || null,
    p_description: input.description || "",
    ...(recurrence ? { p_recurrence: recurrence } : {}),
  });
  return { id: String(data?.id || "") };
}

export type ReportTable = { header: string[]; rows: string[][] };

export async function supabaseReportTable(kind: string): Promise<ReportTable> {
  if (kind === "projects") {
    const projects = await supabaseListProjects();
    return {
      header: ["Төсөл", "Брэнд", "Төлөв", "Эхлэх", "Дуусах"],
      rows: projects.map((row) => [
        row.name,
        row.brand.name,
        row.status,
        row.start_date || "",
        row.due_date || "",
      ]),
    };
  }
  if (kind === "personal") {
    const me = await supabaseMe();
    const tasks = await supabaseListTasks({ mine: true, userId: me.id });
    return {
      header: ["Даалгавар", "Төсөл", "Төлөв", "Дуусах"],
      rows: tasks.map((row) => [row.title, row.project.name || "", row.status, row.due_date || ""]),
    };
  }
  if (kind === "tasks") {
    const tasks = await supabaseListTasks();
    return {
      header: ["Даалгавар", "Төсөл", "Брэнд", "Төлөв", "Хугацаа"],
      rows: tasks.map((row) => [
        row.title,
        row.project.name || "",
        row.project.brand,
        row.status,
        row.due_date || "",
      ]),
    };
  }
  if (kind === "brands") {
    const brands = await supabaseListBrands();
    return {
      header: ["Брэнд", "Төлөв"],
      rows: brands.map((row) => [row.name, row.status || "active"]),
    };
  }
  if (kind === "finance") {
    const finance = await supabaseFinanceSummary();
    return {
      header: ["Төсөл", "Брэнд", "Гэрээ", "Төлсөн", "Авлага", "Зардал", "Ашиг"],
      rows: finance.projects.map((row) => [
        row.project.name,
        row.project.brand.name,
        row.contract_amount,
        row.received,
        row.receivable,
        row.expense,
        row.profit,
      ]),
    };
  }
  if (kind === "combined") {
    const [projects, tasks] = await Promise.all([supabaseListProjects(), supabaseListTasks()]);
    return {
      header: ["Төрөл", "Нэр", "Төсөл", "Брэнд", "Төлөв"],
      rows: [
        ...projects.map((row) => ["project", row.name, row.name, row.brand.name, row.status]),
        ...tasks.map((row) => [
          "task",
          row.title,
          row.project.name || "",
          row.project.brand,
          row.status,
        ]),
      ],
    };
  }
  if (kind === "employees") {
    const me = await supabaseMe();
    if (me.role !== "super_admin") {
      throw new ApiError(403, "Энэ тайланд зөвхөн Super Admin хандана.");
    }
    // Server-enforced: rpc_report_employees_directory (super_admin + AAL2).
    // callRpc elevates session MFA when assurance is required (security step-up preserved).
    const data = await callRpc<unknown>("rpc_report_employees_directory");
    const rows = (Array.isArray(data) ? data : []) as {
      name?: string | null;
      email?: string;
      role?: string;
      status?: string;
    }[];
    return {
      header: ["Нэр", "Имэйл", "Эрх", "Төлөв"],
      rows: rows.map((row) => [
        (row.name || "").trim() || "—",
        row.email || "",
        String(row.role || ""),
        String(row.status || ""),
      ]),
    };
  }
  if (kind === "workload") {
    const now = new Date();
    const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const payload = await callRpc<{
      rows?: {
        person?: { name?: string };
        totals?: {
          projects?: number;
          tasks?: number;
          effort_hours?: string | number;
          workload_percent?: number | null;
        };
      }[];
    } | null>("rpc_workload", {
      p_granularity: "month",
      p_anchor: anchor,
      p_brand: null,
    });
    return {
      header: ["Хүн", "Төсөл", "Даалгавар", "Цаг", "%"],
      rows: (payload?.rows || []).map((row) => [
        row.person?.name || "—",
        String(row.totals?.projects ?? 0),
        String(row.totals?.tasks ?? 0),
        String(row.totals?.effort_hours ?? "0"),
        row.totals?.workload_percent == null ? "—" : String(row.totals.workload_percent),
      ]),
    };
  }
  return { header: ["Info"], rows: [["Supabase тайлан бэлэн биш: " + kind]] };
}

export async function supabasePostLedger(input: {
  projectId: string;
  kind: "payment" | "expense";
  amount: number | string;
  happenedOn: string;
  category?: string;
  note?: string;
  idempotencyKey?: string;
}): Promise<void> {
  await callRpc("rpc_post_ledger", {
    p_project_id: input.projectId,
    p_kind: input.kind,
    p_amount: Number(input.amount),
    p_happened_on: input.happenedOn,
    p_category: input.category || "",
    p_note: input.note || "",
    p_idempotency_key: input.idempotencyKey || undefined,
  });
}

export type NotificationRow = {
  id: string;
  kind: string;
  message: string;
  url: string;
  read: boolean;
  created_at: string;
};

export async function supabaseListNotifications(): Promise<{
  unread: number;
  results: NotificationRow[];
}> {
  let data: unknown;
  try {
    data = await callRpc<unknown>("rpc_notification_summary");
  } catch (error) {
    if (isMfaRequiredError(error)) throw error;
    // Fallback for DBs that have not applied migration 19 yet.
    const me = await supabaseMe();
    const { data: rows, error: listError } = await from("notifications")
      .select("id, kind, message, url, read_at, created_at")
      .eq("recipient_id", me.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (listError) mapSupabaseError(listError);
    const { count, error: countError } = await from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", me.id)
      .is("read_at", null);
    if (countError) mapSupabaseError(countError);
    const results = ((rows || []) as {
      id: string;
      kind: string;
      message: string;
      url: string;
      read_at: string | null;
      created_at: string;
    }[]).map((row) => ({
      id: row.id,
      kind: row.kind,
      message: row.message,
      url: row.url || "",
      read: Boolean(row.read_at),
      created_at: row.created_at,
    }));
    return { unread: count ?? results.filter((row) => !row.read).length, results };
  }
  const payload = data as {
    unread?: number;
    results?: {
      id: string;
      kind: string;
      message: string;
      url: string;
      read_at: string | null;
      created_at: string;
    }[];
  };
  const results = (payload.results || []).map((row) => ({
    id: row.id,
    kind: row.kind,
    message: row.message,
    url: row.url || "",
    read: Boolean(row.read_at),
    created_at: row.created_at,
  }));
  return { unread: Number(payload.unread || 0), results };
}

export async function supabaseMarkNotificationsRead(notificationId?: string): Promise<void> {
  const me = await supabaseMe();
  let query = from("notifications")
    .update({ read_at: new Date().toISOString() } as never)
    .eq("recipient_id", me.id)
    .is("read_at", null);
  if (notificationId) query = query.eq("id", notificationId);
  const { error } = await query;
  if (error) mapSupabaseError(error);
}
