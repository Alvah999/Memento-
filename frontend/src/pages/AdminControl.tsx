import { FormEvent, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { decideRegistration } from "../lib/data";
import { getSupabase, dataBackend } from "../lib/supabase/client";
import { mapSupabaseError } from "../lib/supabase/errors";
import { catchError, useApp } from "../App";
import { Field } from "../ui";
import { formatYyMmDdTime } from "../lib/displayDate";

type PendingRow = {
  id: string;
  status: string;
  created_at: string;
  user_id: string;
  email: string;
  name: string;
  phone?: string;
};

type MemberRow = {
  membership_id: string;
  user_id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  created_at: string;
};

type LoginRow = {
  id: string;
  email: string;
  success: boolean;
  created_at: string;
};

type Board = {
  organization?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    timezone?: string;
    currency?: string;
  } | null;
  pending_registrations: PendingRow[];
  members: MemberRow[];
  recent_login_attempts: LoginRow[];
};

const ROLES = ["super_admin", "ceo", "manager", "employee", "client"] as const;
const STATUSES = ["active", "suspended", "deactivated"] as const;

export function AdminControlPage() {
  const { me, toast } = useApp();
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [approveRole, setApproveRole] = useState<Record<string, string>>({});
  const supabaseMode = dataBackend() === "supabase";
  const isSuperAdmin = Boolean(me && me.role === "super_admin");

  async function load() {
    setLoading(true);
    try {
      if (!supabaseMode) {
        toast("Admin Control currently requires Supabase mode.", true);
        setBoard({ pending_registrations: [], members: [], recent_login_attempts: [] });
        return;
      }
      const { data, error } = await getSupabase().rpc("rpc_admin_control_board");
      if (error) mapSupabaseError(error);
      setBoard((data as Board) || { pending_registrations: [], members: [], recent_login_attempts: [] });
    } catch (error) {
      catchError(error, toast);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isSuperAdmin) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdmin]);

  if (!me || !isSuperAdmin) {
    return <Navigate to="/" replace />;
  }

  async function onApprove(id: string) {
    try {
      await decideRegistration(id, "approve", { role: approveRole[id] || "employee" });
      toast("Approved.");
      await load();
    } catch (error) {
      catchError(error, toast);
    }
  }

  async function onReject(id: string) {
    try {
      await decideRegistration(id, "reject", { reason: "Rejected by Super Admin." });
      toast("Rejected.");
      await load();
    } catch (error) {
      catchError(error, toast);
    }
  }

  async function onMemberSave(event: FormEvent<HTMLFormElement>, userId: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const role = String(form.get("role") || "employee");
    const status = String(form.get("status") || "active");
    try {
      const { error } = await getSupabase().rpc("rpc_admin_set_membership", {
        p_user_id: userId,
        p_role: role,
        p_status: status,
      });
      if (error) mapSupabaseError(error);
      toast("Membership updated.");
      await load();
    } catch (error) {
      catchError(error, toast);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Admin Control</h1>
          <p className="muted">
            Full org control for {me.email}. MFA (aal2) is required. Signup and gated login alerts also go to
            aaminkhuslen@gmail.com.
          </p>
        </div>
        <div className="row gap">
          <a className="btn ghost" href="https://memento-os-api.vercel.app/admin/" target="_blank" rel="noreferrer">
            Django Admin
          </a>
          <button className="btn ghost" type="button" onClick={() => void load()}>
            Refresh
          </button>
        </div>
      </header>

      {loading && <div className="card" role="status">Loading control board…</div>}

      {!loading && board && (
        <>
          <section className="card">
            <h2>Organization</h2>
            <p>
              <strong>{board.organization?.name || "—"}</strong>
              <span className="muted"> · {board.organization?.email || "—"}</span>
            </p>
          </section>

          <section className="card">
            <h2>Signup requests</h2>
            {board.pending_registrations.length === 0 && <p className="muted">No pending signups.</p>}
            <div className="stack gap">
              {board.pending_registrations.map((row) => (
                <div key={row.id} className="row between wrap gap">
                  <div>
                    <strong>{row.name || "—"}</strong>
                    <div className="muted">
                      {row.email}
                      {row.phone ? ` · ${row.phone}` : ""}
                    </div>
                  </div>
                  <div className="row gap">
                    <select
                      aria-label={`Role for ${row.email}`}
                      value={approveRole[row.id] || "employee"}
                      onChange={(event) =>
                        setApproveRole((prev) => ({ ...prev, [row.id]: event.target.value }))
                      }
                    >
                      {ROLES.filter((role) => role !== "super_admin").map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </select>
                    <button className="btn" type="button" onClick={() => void onApprove(row.id)}>
                      Approve
                    </button>
                    <button className="btn ghost" type="button" onClick={() => void onReject(row.id)}>
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Members</h2>
            <div className="stack gap">
              {board.members.map((row) => (
                <form
                  key={row.membership_id}
                  className="row between wrap gap"
                  onSubmit={(event) => void onMemberSave(event, row.user_id)}
                >
                  <div>
                    <strong>{row.name || "—"}</strong>
                    <div className="muted">{row.email}</div>
                  </div>
                  <div className="row gap">
                    <Field label="Role">
                      <select name="role" defaultValue={row.role}>
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Status">
                      <select name="status" defaultValue={row.status}>
                        {STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <button className="btn" type="submit">
                      Save
                    </button>
                  </div>
                </form>
              ))}
            </div>
          </section>

          <section className="card">
            <h2>Recent login attempts</h2>
            {board.recent_login_attempts.length === 0 && <p className="muted">No attempts yet.</p>}
            <ul className="stack">
              {board.recent_login_attempts.map((row) => (
                <li key={row.id} className="muted">
                  {row.email} · {row.success ? "success" : "failed / gated"} ·{" "}
                  {formatYyMmDdTime(row.created_at)} UB
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
