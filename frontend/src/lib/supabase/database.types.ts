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
          contact_email: string;
          contact_phone: string;
          status: string;
          color: string;
          primary_manager_id: string | null;
          created_by_id: string | null;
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
          board_order: number;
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
          {
            foreignKeyName: "projects_primary_manager_id_fkey";
            columns: ["primary_manager_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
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
          priority: string;
          start_date: string | null;
          due_date: string | null;
          primary_assignee_id: string | null;
          archived: boolean;
          requires_deliverable?: boolean;
          board_order?: number;
          recurrence_rule_id?: string | null;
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
      task_contributors: {
        Row: {
          id: string;
          task_id: string;
          user_id: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [
          {
            foreignKeyName: "task_contributors_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      approvals: {
        Row: {
          id: string;
          task_id: string;
          status: string;
          comment: string;
          requested_by_id: string;
          requested_at: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [
          {
            foreignKeyName: "approvals_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "approvals_requested_by_id_fkey";
            columns: ["requested_by_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      attachments: {
        Row: {
          id: string;
          name: string;
          kind: string;
          external_url: string | null;
          storage_path: string | null;
          brand_id: string | null;
          project_id: string | null;
          uploaded_by_id: string | null;
          created_at: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [
          {
            foreignKeyName: "attachments_brand_id_fkey";
            columns: ["brand_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attachments_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "attachments_uploaded_by_id_fkey";
            columns: ["uploaded_by_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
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
      rpc_brand_contacts: { Args: { p_brand_id: string }; Returns: Json };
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
      rpc_decide_approval: {
        Args: {
          p_approval_id: string;
          p_action: string;
          p_reason?: string;
          p_comment?: string;
        };
        Returns: Json;
      };
      rpc_create_calendar_event: {
        Args: {
          p_title: string;
          p_starts_at: string;
          p_ends_at: string;
          p_project_id?: string | null;
          p_description?: string;
        };
        Returns: Json;
      };
      rpc_record_login_attempt: {
        Args: { p_email: string; p_success?: boolean };
        Returns: Json;
      };
      rpc_admin_control_board: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_admin_control_board_with_enrollment: { Args: Record<PropertyKey, never>; Returns: Json };
      require_privileged_mfa: { Args: Record<PropertyKey, never>; Returns: undefined };
      require_fresh_mfa: { Args: { p_max_age_seconds?: number }; Returns: undefined };
      rpc_session_assurance_status: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_auth_device_trust_register: { Args: { p_token_hash: string }; Returns: Json };
      rpc_auth_device_trust_bind: {
        Args: { p_token_hash: string; p_new_token_hash: string };
        Returns: Json;
      };
      rpc_auth_device_trust_status: { Args: { p_token_hash?: string | null }; Returns: Json };
      rpc_auth_device_trust_revoke: { Args: { p_token_hash?: string | null }; Returns: Json };
      rpc_admin_set_membership: {
        Args: { p_user_id: string; p_role: string; p_status: string };
        Returns: Json;
      };
      rpc_registration_decide: {
        Args: {
          p_request_id: string;
          p_action: string;
          p_role?: string;
          p_reason?: string;
          p_brand_id?: string | null;
          p_brand_ids?: string[] | null;
        };
        Returns: Json;
      };
      rpc_admin_set_brand_memberships: {
        Args: { p_user_id: string; p_brand_ids: string[] };
        Returns: Json;
      };
      rpc_admin_user_action: {
        Args: {
          p_user_id: string;
          p_action: string;
          p_brand_id?: string | null;
          p_confirm?: string;
        };
        Returns: Json;
      };
      rpc_admin_list_tables: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_admin_table_rows: {
        Args: { p_table: string; p_limit?: number; p_offset?: number; p_q?: string };
        Returns: Json;
      };
      rpc_admin_table_delete: {
        Args: { p_table: string; p_id: string; p_confirm?: string };
        Returns: Json;
      };
      rpc_admin_table_upsert: {
        Args: { p_table: string; p_row: Json; p_id?: string | null };
        Returns: Json;
      };
      rpc_admin_get_role_permissions: { Args: Record<PropertyKey, never>; Returns: Json };
      rpc_admin_set_role_permissions: { Args: { p_matrix: Json }; Returns: Json };
      rpc_admin_reset_role_permissions: { Args: Record<PropertyKey, never>; Returns: Json };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
