import { getSupabase } from "./client";
import { mapSupabaseError } from "./errors";
import type { Me } from "../../api";

export async function supabaseMe(): Promise<Me> {
  const { data, error } = await getSupabase().rpc("rpc_me");
  if (error) mapSupabaseError(error);
  return data as Me;
}

export async function supabaseListBrands(): Promise<{ id: string; name: string; color?: string }[]> {
  const { data, error } = await getSupabase()
    .from("brands")
    .select("id, name, color")
    .order("name");
  if (error) mapSupabaseError(error);
  return (data || []) as { id: string; name: string; color?: string }[];
}

export async function supabaseSignIn(email: string, password: string) {
  const { data, error } = await getSupabase().auth.signInWithPassword({ email, password });
  if (error) mapSupabaseError(error);
  return data;
}

export async function supabaseSignOut() {
  const { error } = await getSupabase().auth.signOut();
  if (error) mapSupabaseError(error);
}
