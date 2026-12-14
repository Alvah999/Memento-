import { ApiError } from "../../api";
import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";
import { isMfaRequiredError } from "./mfaAssurance";
import { callRpc } from "./rpc";
import {
  supabaseCreateChat,
  supabaseDeleteChatMessage,
  supabaseEditChatMessage,
  supabaseSendChatMessage,
  supabaseToggleChatPin,
  supabaseToggleChatReaction,
} from "./mutations";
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

export type ChatKind = "project" | "direct" | "group";

export type ChatListRow = {
  id: string;
  kind: ChatKind;
  title: string;
  brand_id?: string;
  project: { id?: string; name: string; brand: string };
  read_only: boolean;
  last_message: string;
  unread: number;
};

export type ChatReaction = { emoji: string; count: number; mine: boolean };

export type ChatMessage = {
  id: string;
  body: string;
  sender: { id: string; name: string };
  created_at: string;
  edited_at?: string | null;
  deleted_at?: string | null;
  parent_id?: string | null;
  parent_preview?: string | null;
  mine: boolean;
  pinned?: boolean;
  reactions?: ChatReaction[];
  mentions?: string[];
  attachments?: { id: string; name: string; mime?: string; size?: number; kind?: string }[];
};

export type ChatCandidate = { id: string; name: string };
export type ChatReadReceipt = { user_id: string; name: string; last_read_at: string };

export type FinanceProjectRow = {
  project: { id: string; name: string; archived?: boolean; brand: { id?: string; name: string } };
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

async function loadConversationMeta(conversationId: string): Promise<{
  kind: ChatKind;
  status?: string;
  archived?: boolean;
  name?: string;
  title?: string;
  brand_id?: string;
} | null> {
  const { data, error } = await from("conversations")
    .select("id, kind, title, brand_id, projects(name, status, archived)")
    .eq("id", conversationId)
    .maybeSingle();
  if (error) mapSupabaseError(error);
  const row = data as {
    kind?: string;
    title?: string;
    brand_id?: string;
    projects?: { name?: string; status?: string; archived?: boolean } | null;
  } | null;
  if (!row) return null;
  return {
    kind: (row.kind as ChatKind) || "project",
    title: row.title || "",
    brand_id: row.brand_id ? String(row.brand_id) : undefined,
    name: row.projects?.name,
    status: row.projects?.status,
    archived: row.projects?.archived,
  };
}

function chatTitle(
  kind: ChatKind,
  projectName: string,
  title: string,
  fallback: string,
): string {
  if (kind === "project") return projectName || fallback;
  if (kind === "group") return title || fallback;
  return title || fallback;
}

export async function supabaseListChats(): Promise<ChatListRow[]> {
  const me = await supabaseMe();
  const { data, error } = await from("conversations").select(
    "id, kind, title, brand_id, project_id, projects(id, name, status, archived, brands(name)), brands:brand_id(name)",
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

  const stats = await Promise.all(
    rows.map(async (row) => {
      const id = String(row.id);
      const { data: lastRows, error: lastError } = await from("messages")
        .select("body, created_at, sender_id, deleted_at, message_attachments(attachments(name))")
        .eq("conversation_id", id)
        .order("created_at", { ascending: false })
        .limit(1);
      if (lastError) mapSupabaseError(lastError);
      const last = ((lastRows || []) as {
        body: string;
        created_at: string;
        sender_id: string;
        deleted_at?: string | null;
        message_attachments?: { attachments?: { name?: string } | null }[] | null;
      }[])[0];
      let lastPreview = last?.deleted_at ? "" : (last?.body || "").trim();
      if (!lastPreview && last && !last.deleted_at) {
        const names = (last.message_attachments || [])
          .map((link) => link.attachments?.name || "")
          .filter(Boolean);
        lastPreview = names.length === 1 ? names[0]! : names.length ? "файл илгээлээ" : "";
      }

      let unreadQuery = from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", id)
        .is("deleted_at", null)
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
    const kind = (String(row.kind || "project") as ChatKind) || "project";
    const project = row.projects as {
      id?: string;
      name?: string;
      status?: string;
      archived?: boolean;
      brands?: { name?: string } | null;
    } | null;
    const brand = row.brands as { name?: string } | null;
    const stat = statsById.get(String(row.id));
    const projectName = project?.name || "";
    const title = chatTitle(kind, projectName, String(row.title || ""), "Chat");
    return {
      id: String(row.id),
      kind,
      title,
      brand_id: row.brand_id ? String(row.brand_id) : undefined,
      project: {
        id: project?.id ? String(project.id) : row.project_id ? String(row.project_id) : undefined,
        name: title,
        brand: project?.brands?.name || brand?.name || "",
      },
      read_only: kind === "project" ? chatReadOnly(project, me.permissions.client) : Boolean(me.permissions.client),
      last_message: stat?.last || "",
      unread: stat?.unread || 0,
    };
  });
}

export async function supabaseListMessages(conversationId: string): Promise<{
  messages: ChatMessage[];
  read_only: boolean;
  receipts?: ChatReadReceipt[];
  pinned_ids?: string[];
}> {
  const me = await supabaseMe();
  const meta = await loadConversationMeta(conversationId);
  const rows: Record<string, unknown>[] = [];
  const pageSize = 500;
  for (let first = 0; ; first += pageSize) {
    const { data, error } = await from("messages")
      .select(
        "id, body, created_at, edited_at, deleted_at, parent_id, sender_id, profiles:sender_id(first_name, last_name), message_attachments(attachment_id, attachments(id, name, mime, size, kind))",
      )
      .eq("conversation_id", conversationId)
      .order("created_at")
      .order("id")
      .range(first, first + pageSize - 1);
    if (error) mapSupabaseError(error);
    const page = (data || []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }

  const messageIds = rows.map((row) => String(row.id));
  const bodyById = new Map(rows.map((row) => [String(row.id), String(row.body || "")]));

  const [{ data: reactionRows }, { data: pinRows }, { data: mentionRows }, receiptRows] =
    await Promise.all([
      messageIds.length
        ? from("message_reactions").select("message_id, user_id, emoji").in("message_id", messageIds)
        : Promise.resolve({ data: [] as { message_id: string; user_id: string; emoji: string }[] }),
      from("message_pins").select("message_id").eq("conversation_id", conversationId),
      messageIds.length
        ? from("message_mentions").select("message_id, user_id").in("message_id", messageIds)
        : Promise.resolve({ data: [] as { message_id: string; user_id: string }[] }),
      callRpc<ChatReadReceipt[]>("rpc_chat_read_receipts", { p_conversation_id: conversationId }).catch(
        () => [] as ChatReadReceipt[],
      ),
    ]);

  const reactionMap = new Map<string, ChatReaction[]>();
  for (const row of (reactionRows || []) as { message_id: string; user_id: string; emoji: string }[]) {
    const list = reactionMap.get(row.message_id) || [];
    const existing = list.find((item) => item.emoji === row.emoji);
    if (existing) {
      existing.count += 1;
      existing.mine = existing.mine || row.user_id === me.id;
    } else {
      list.push({ emoji: row.emoji, count: 1, mine: row.user_id === me.id });
    }
    reactionMap.set(row.message_id, list);
  }
  const pinned = new Set(((pinRows || []) as { message_id: string }[]).map((row) => String(row.message_id)));
  const mentionMap = new Map<string, string[]>();
  for (const row of (mentionRows || []) as { message_id: string; user_id: string }[]) {
    const list = mentionMap.get(row.message_id) || [];
    list.push(row.user_id);
    mentionMap.set(row.message_id, list);
  }

  const receipts: ChatReadReceipt[] = (receiptRows || []).map((row) => ({
    user_id: String(row.user_id),
    name: String(row.name || "—"),
    last_read_at: String(row.last_read_at),
  }));

  return {
    read_only:
      meta?.kind === "project"
        ? chatReadOnly(meta, me.permissions.client)
        : Boolean(me.permissions.client),
    pinned_ids: [...pinned],
    receipts,
    messages: rows.map((row) => {
      const profile = row.profiles as { first_name?: string; last_name?: string } | null;
      const links = (row.message_attachments as
        | {
            attachment_id?: string;
            attachments?: { id?: string; name?: string; mime?: string; size?: number; kind?: string } | null;
          }[]
        | null) || [];
      const parentId = row.parent_id ? String(row.parent_id) : null;
      const deleted = Boolean(row.deleted_at);
      return {
        id: String(row.id),
        body: deleted ? "" : String(row.body || ""),
        created_at: String(row.created_at),
        edited_at: row.edited_at ? String(row.edited_at) : null,
        deleted_at: row.deleted_at ? String(row.deleted_at) : null,
        parent_id: parentId,
        parent_preview: parentId ? (bodyById.get(parentId) || "").slice(0, 120) : null,
        sender: { id: String(row.sender_id), name: personName(profile) },
        mine: String(row.sender_id) === me.id,
        pinned: pinned.has(String(row.id)),
        reactions: reactionMap.get(String(row.id)) || [],
        mentions: mentionMap.get(String(row.id)) || [],
        attachments: deleted
          ? []
          : (links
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
              .filter(Boolean) as ChatMessage["attachments"]),
      };
    }),
  };
}

export async function supabaseSendMessage(
  conversationId: string,
  body: string,
  attachmentIds: string[] = [],
  parentId?: string | null,
): Promise<void> {
  try {
    await supabaseSendChatMessage(conversationId, body, attachmentIds, parentId);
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

export async function supabaseChatCandidates(brandId: string): Promise<ChatCandidate[]> {
  const rows = await callRpc<ChatCandidate[] | { id: string; name: string }[]>("rpc_chat_candidates", {
    p_brand_id: brandId,
  });
  return (rows || []).map((row) => ({ id: String(row.id), name: String(row.name || "—") }));
}

export async function supabaseCreateConversation(
  kind: "direct" | "group",
  brandId: string,
  participantIds: string[],
  title = "",
): Promise<string> {
  return supabaseCreateChat(kind, brandId, participantIds, title);
}

export async function supabaseEditMessage(messageId: string, body: string): Promise<void> {
  await supabaseEditChatMessage(messageId, body);
}

export async function supabaseDeleteMessage(messageId: string): Promise<void> {
  await supabaseDeleteChatMessage(messageId);
}

export async function supabaseReactMessage(messageId: string, emoji: string): Promise<void> {
  await supabaseToggleChatReaction(messageId, emoji);
}

export async function supabasePinMessage(messageId: string): Promise<void> {
  await supabaseToggleChatPin(messageId);
}

export async function supabaseSearchChatMessages(
  conversationId: string,
  query: string,
): Promise<{ id: string; body: string; created_at: string; sender_name: string }[]> {
  const rows = await callRpc<
    { id: string; body: string; created_at: string; sender_name: string }[]
  >("rpc_search_chat_messages", {
    p_conversation_id: conversationId,
    p_query: query,
    p_limit: 40,
  });
  return rows || [];
}

/** Subscribe to messages/reactions/pins/receipts + typing broadcast. */
export function supabaseSubscribeMessages(
  conversationId: string,
  onChange: () => void,
  onTyping?: (payload: { user_id: string; name: string; typing: boolean }) => void,
): () => void {
  const channel = getSupabase()
    .channel(`conversation:${conversationId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
      () => onChange(),
    )
    .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, () => onChange())
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "message_pins", filter: `conversation_id=eq.${conversationId}` },
      () => onChange(),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "read_cursors", filter: `conversation_id=eq.${conversationId}` },
      () => onChange(),
    )
    .subscribe();

  const typingChannel = getSupabase()
    .channel(`typing:${conversationId}`)
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      if (!onTyping || !payload) return;
      onTyping(payload as { user_id: string; name: string; typing: boolean });
    })
    .subscribe();

  return () => {
    void getSupabase().removeChannel(channel);
    void getSupabase().removeChannel(typingChannel);
  };
}

export async function supabaseBroadcastTyping(
  conversationId: string,
  payload: { user_id: string; name: string; typing: boolean },
): Promise<void> {
  const existing = getSupabase()
    .getChannels()
    .find((channel) => channel.topic === `realtime:typing:${conversationId}`);
  const channel = existing || getSupabase().channel(`typing:${conversationId}`);
  if (!existing) await channel.subscribe();
  await channel.send({ type: "broadcast", event: "typing", payload });
}

export function supabaseFinanceProjects(projectId?: string): Promise<FinanceProjectRow[]> {
  return callRpc("rpc_finance_project_balances", { p_project_id: projectId ?? null });
}

export async function supabaseFinanceSummary(): Promise<FinanceSummary> {
  const rows = await supabaseFinanceProjects();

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
  return callRpc<Record<string, string>>("rpc_update_workspace_organization", {
    p_name: patch.name,
    p_email: patch.email,
    p_phone: patch.phone,
    p_address: patch.address,
  });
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

export type GeneralExpenseRow = {
  id: string;
  amount: number;
  happened_on: string;
  category: string;
  note: string;
  created_at: string;
  created_by: string;
};

export function supabaseGeneralExpenses(months = 12): Promise<GeneralExpenseRow[]> {
  return callRpc<GeneralExpenseRow[]>("rpc_general_expenses", { p_months: months });
}

export async function supabasePostGeneralExpense(input: {
  amount: number | string;
  happenedOn: string;
  category?: string;
  note?: string;
  idempotencyKey?: string;
}): Promise<string> {
  return callRpc<string>("rpc_post_general_expense", {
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
