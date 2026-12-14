export type PendingRow = {
  id: string;
  status: string;
  created_at: string;
  user_id: string;
  email: string;
  name: string;
  phone?: string;
  avatar?: string;
  enrollment: "email_pending" | "awaiting_approval" | "verified";
  approval_ready: boolean;
};

export type MemberRow = {
  membership_id: string;
  user_id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  created_at: string;
  avatar?: string;
};

export type BrandRow = { id: string; name: string };

export type Board = {
  mfa_elevated?: boolean;
  organization?: {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    timezone?: string;
    currency?: string;
  } | null;
  stats?: {
    pending_requests: number;
    members?: number;
    active_members?: number;
    brands?: number;
    projects?: number;
    files?: number;
    audit_events?: number;
  };
  pending_registrations: PendingRow[];
  members: MemberRow[];
  brands?: BrandRow[];
  notify?: { channel?: string; admin_path?: string };
  recent_login_attempts: { id: string; email: string; success: boolean; created_at: string }[];
  recent_audit?: {
    id: string;
    action: string;
    entity_type: string;
    message: string;
    actor_id?: string;
    created_at: string;
  }[];
};

export const ROLES = ["super_admin", "ceo", "manager", "employee", "client"] as const;
export const APPROVE_ROLES = ["ceo", "manager", "employee"] as const;
