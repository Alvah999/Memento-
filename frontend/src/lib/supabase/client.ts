import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
/** Prefer publishable key; keep anon alias for existing Vercel envs. */
const anon =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

/** Dual-run switch: django (default) | supabase */
export function dataBackend(): "django" | "supabase" {
  const value = (import.meta.env.VITE_DATA_BACKEND as string | undefined)?.toLowerCase();
  return value === "supabase" ? "supabase" : "django";
}

let client: SupabaseClient<Database> | null = null;

export function getSupabase(): SupabaseClient<Database> {
  if (!url || !anon) {
    throw new Error(
      "VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) are required for Supabase mode.",
    );
  }
  if (!client) {
    client = createClient<Database>(url, anon, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export function tryGetSupabase(): SupabaseClient<Database> | null {
  try {
    if (!url || !anon) return null;
    return getSupabase();
  } catch {
    return null;
  }
}

export function passwordVerificationClient() {
  if (!url || !anon) throw new Error("Supabase is not configured.");
  return createClient<Database>(url, anon, {
    auth: { storageKey: "mementos.password-verification", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function materialUploadStorage(signal?: AbortSignal) {
  const shared = getSupabase();
  if (!signal || !url || !anon) return shared.storage.from("materials");
  // The storage SDK's upload options omit AbortSignal. Scope fetch cancellation to this transfer.
  return createClient<Database>(url, anon, {
    accessToken: async () => (await shared.auth.getSession()).data.session?.access_token ?? null,
    global: { fetch: (input, init) => globalThis.fetch(input, { ...init, signal }) },
  }).storage.from("materials");
}
