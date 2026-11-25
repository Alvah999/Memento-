/**
 * Minimal typed surface for dual-run. Expand from `supabase gen types` after schema stabilizes.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Relationships = [];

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
        Relationships: Relationships;
      };
      projects: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          name: string;
          status: string;
          priority: string;
          archived: boolean;
          start_date: string | null;
          due_date: string | null;
          primary_manager_id: string | null;
          updated_at: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [
          {
            foreignKeyName: "projects_brand_id_fkey";
            columns: ["brand_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id"];
          },
        ];
      };
      tasks: {
        Row: {
          id: string;
          project_id: string;
          parent_id: string | null;
          title: string;
          status: string;
          due_date: string | null;
          primary_assignee_id: string | null;
          archived: boolean;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [
          {
            foreignKeyName: "tasks_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_primary_assignee_id_fkey";
            columns: ["primary_assignee_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      approvals: {
        Row: {
          id: string;
          task_id: string;
          status: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: Relationships;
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
        Relationships: Relationships;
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
        Relationships: Relationships;
      };
    };
    Views: Record<string, never>;
    Functions: {
      rpc_me: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_registration_status: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_submit_registration: { Args: { p_phone: string }; Returns: Json };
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
    CompositeTypes: Record<string, never>;
  };
};
