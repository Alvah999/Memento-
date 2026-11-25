/**
 * Minimal typed surface for dual-run. Expand from `supabase gen types` after schema stabilizes.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      brands: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          description: string;
          client_name: string;
          status: string;
          color: string;
        };
        Insert: Partial<Database["public"]["Tables"]["brands"]["Row"]> & {
          organization_id: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["brands"]["Row"]>;
      };
      projects: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          name: string;
          status: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
      };
      memberships: {
        Row: {
          id: string;
          user_id: string;
          organization_id: string;
          role: string;
          status: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
      };
      profiles: {
        Row: {
          id: string;
          email: string;
          first_name: string;
          last_name: string;
          phone: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
      };
    };
    Views: Record<string, never>;
    Functions: {
      rpc_me: { Args: Record<string, never>; Returns: Json };
      rpc_post_ledger: {
        Args: {
          p_project_id: string;
          p_kind: "payment" | "expense" | "reversal";
          p_amount: number;
          p_happened_on: string;
          p_category?: string;
          p_note?: string;
          p_idempotency_key?: string;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
  };
};
