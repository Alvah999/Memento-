import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";
import { supabaseListAttachments, supabaseListBrands, supabaseMe } from "./services";

type Sb = ReturnType<typeof getSupabase>;
/** Untyped table access until generated types cover all dual-run tables. */
function from(table: string) {
  return (getSupabase() as Sb & { from: (name: string) => ReturnType<Sb["from"]> }).from(table);
}

export type ChatListRow = {
  id: string;
  project: { name: string; brand: string };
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

export async function supabaseListChats(): Promise<ChatListRow[]> {
  const me = await supabaseMe();
  const { data, error } = await from("conversations").select(
    "id, project_id, projects(name, brands(name))",
  );
  if (error) mapSupabaseError(error);

  const conversationIds = ((data || []) as { id: string }[]).map((row) => row.id);
  const lastByConversation = new Map<string, { body: string; created_at: string }>();
  const unreadByConversation = new Map<string, number>();

  if (conversationIds.length) {
    const { data: messages, error: msgError } = await from("messages")
      .select("id, conversation_id, body, created_at")
      .in("conversation_id", conversationIds)
      .order("created_at", { ascending: false });
    if (msgError) mapSupabaseError(msgError);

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

    for (const row of (messages || []) as {
      id: string;
      conversation_id: string;
      body: string;
      created_at: string;
    }[]) {
      if (!lastByConversation.has(row.conversation_id)) {
        lastByConversation.set(row.conversation_id, { body: row.body, created_at: row.created_at });
      }
      const lastRead = cursorMap.get(row.conversation_id);
      if (!lastRead || row.created_at > lastRead) {
        unreadByConversation.set(row.conversation_id, (unreadByConversation.get(row.conversation_id) || 0) + 1);
      }
    }
  }

  return ((data || []) as Record<string, unknown>[]).map((row) => {
    const project = row.projects as { name?: string; brands?: { name?: string } | null } | null;
    const last = lastByConversation.get(String(row.id));
    return {
      id: String(row.id),
      project: { name: project?.name || "", brand: project?.brands?.name || "" },
      read_only: me.permissions.client,
      last_message: last?.body || "",
      unread: unreadByConversation.get(String(row.id)) || 0,
    };
  });
}

export async function supabaseListMessages(conversationId: string): Promise<{
  messages: ChatMessage[];
  read_only: boolean;
}> {
  const me = await supabaseMe();
  const { data, error } = await from("messages")
    .select("id, body, created_at, sender_id, profiles:sender_id(first_name, last_name)")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (error) mapSupabaseError(error);
  return {
    read_only: me.permissions.client,
    messages: ((data || []) as Record<string, unknown>[]).map((row) => {
      const profile = row.profiles as { first_name?: string; last_name?: string } | null;
      return {
        id: String(row.id),
        body: String(row.body),
        created_at: String(row.created_at),
        sender: { name: personName(profile) },
        mine: String(row.sender_id) === me.id,
      };
    }),
  };
}

export async function supabaseSendMessage(conversationId: string, body: string): Promise<void> {
  const me = await supabaseMe();
  if (me.permissions.client) mapSupabaseError({ message: "forbidden", code: "42501" });
  const { error } = await from("messages").insert({
    conversation_id: conversationId,
    sender_id: me.id,
    body: body.trim(),
  } as never);
  if (error) mapSupabaseError(error);
}

export async function supabaseMarkChatRead(conversationId: string): Promise<void> {
  const me = await supabaseMe();
  const { error } = await from("read_cursors").upsert(
    {
      conversation_id: conversationId,
      user_id: me.id,
      last_read_at: new Date().toISOString(),
    } as never,
    { onConflict: "conversation_id,user_id" },
  );
  if (error) mapSupabaseError(error);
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
  const { data: projects, error } = await from("projects")
    .select("id, name, brand_id, brands(name), project_finances(contract_amount)")
    .eq("archived", false);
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
      const { data, error } = await getSupabase().rpc("rpc_brand_contacts", { p_brand_id: brand.id });
      if (error) {
        return {
          id: brand.id,
          name: brand.name,
          status: "active",
          contacts_hidden: true,
        } satisfies CrmBrandRow;
      }
      const payload = data as {
        client_name?: string;
        contact_email?: string;
        contact_phone?: string;
        status?: string;
      } | null;
      return {
        id: brand.id,
        name: brand.name,
        client_name: payload?.client_name || "",
        contact_email: payload?.contact_email || "",
        contact_phone: payload?.contact_phone || "",
        status: payload?.status || "active",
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

  const attachments = await supabaseListAttachments();
  const materials = attachments.map((row) => ({
    id: row.id,
    name: row.name,
    description: "",
    kind: row.kind,
    url: row.url,
    brand: row.brand_name || "",
    project: row.project_name || "",
    version: 1,
  }));

  const { count } = await from("client_feedback")
    .select("id", { count: "exact", head: true })
    .eq("author_id", me.id);

  return { brands, materials, feedback_count: count || 0 };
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
