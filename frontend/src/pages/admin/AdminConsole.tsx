import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { formatYyMmDdTime } from "../../lib/displayDate";
import { createPortal } from "react-dom";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  FileText,
  FolderOpen,
  LayoutDashboard,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Settings as SettingsIcon,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { decideRegistration } from "../../lib/data";
import { useT } from "../../lib/i18n";
import { getSupabase, dataBackend } from "../../lib/supabase/client";
import { mapSupabaseError } from "../../lib/supabase/errors";
import {
  supabaseMfaPrepareGate,
  supabaseMfaVerifyChallenge,
  supabaseMfaVerifyEnroll,
  type MfaGateNeed,
} from "../../lib/supabase/mfa";
import { callRpc } from "../../lib/supabase/rpc";
import { AppearanceSwitcher } from "../../appearance";
import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { MfaGateModal } from "../../components/MfaGateModal";
import { MfaManagerPanel } from "../../components/MfaManagerPanel";
import { MementosLogo } from "../../components/brand/MementosLogo";
import { catchError, useApp } from "../../App";
import { APPROVE_ROLES, Board, MemberRow, PendingRow, ROLES } from "./types";
import "./admin-console.css";

const NAV = [
  { path: "overview", icon: LayoutDashboard, labelKey: "admin.nav.overview" },
  { path: "requests", icon: UserPlus, labelKey: "admin.nav.requests" },
  { path: "users", icon: Users, labelKey: "admin.nav.users" },
  { path: "database", icon: Database, labelKey: "admin.nav.database" },
  { path: "files", icon: FolderOpen, labelKey: "admin.nav.files" },
  { path: "activity", icon: Activity, labelKey: "admin.nav.activity" },
  { path: "settings", icon: SettingsIcon, labelKey: "admin.nav.settings" },
] as const;

function statusDot(status: string) {
  if (status === "active" || status === "approved" || status === "success") return "ok";
  if (status === "pending" || status === "suspended") return "warn";
  if (status === "rejected" || status === "deactivated" || status === "failed") return "bad";
  return "muted";
}

export function AdminConsole() {
  const { me, toast } = useApp();
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem("mementos.sa.rail") === "1";
    } catch {
      return false;
    }
  });
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [boardError, setBoardError] = useState<string | null>(null);
  const supabaseMode = dataBackend() === "supabase";
  const isSuperAdmin = Boolean(me && me.role === "super_admin");

  async function load() {
    setLoading(true);
    setBoardError(null);
    try {
      if (!supabaseMode) {
        toast(t("admin.needSupabase"), true);
        setBoard({ pending_registrations: [], members: [], recent_login_attempts: [] });
        return;
      }
      const { data, error } = await getSupabase().rpc("rpc_admin_control_board_with_enrollment");
      if (error) mapSupabaseError(error);
      setBoard((data as Board) || { pending_registrations: [], members: [], recent_login_attempts: [] });
    } catch (error) {
      const message = error instanceof Error ? error.message : t("admin.needSupabase");
      setBoardError(message);
      setBoard({ pending_registrations: [], members: [], recent_login_attempts: [] });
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

  const title = useMemo(() => {
    if (location.pathname.includes("/admin/settings/access")) return t("admin.access");
    const hit = NAV.find((item) => location.pathname.includes(`/admin/${item.path}`));
    return hit ? t(hit.labelKey) : t("admin.title");
  }, [location.pathname, t]);

  if (!me || !isSuperAdmin || !supabaseMode) return <Navigate to="/" replace />;

  function toggleRail() {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("mementos.sa.rail", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  return (
    <div className={`sa-console${open ? " is-open" : ""}`}>
      <aside className="sa-rail" aria-label={t("admin.title")}>
        <NavLink to="/admin/overview" className="sa-logo" title="MEMENTOS" aria-label="MEMENTOS">
          <MementosLogo variant="mark" className="mementos-m-logo" />
        </NavLink>
        <nav className="sa-nav">
          {NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={`/admin/${item.path}`}
                title={t(item.labelKey)}
                aria-label={t(item.labelKey)}
              >
                <Icon size={18} strokeWidth={1.9} />
                <span className="label">{t(item.labelKey)}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="sa-rail-foot">
          <button
            type="button"
            className="sa-icon-btn desktop-only"
            title={open ? t("nav.collapse") : t("nav.expand")}
            aria-label={open ? t("nav.collapse") : t("nav.expand")}
            onClick={toggleRail}
          >
            {open ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>
          <button
            type="button"
            className="sa-icon-btn"
            title={t("nav.home")}
            aria-label={t("nav.home")}
            onClick={() => navigate("/")}
          >
            <ChevronLeft size={18} />
            {open && <span className="label">{t("nav.home")}</span>}
          </button>
        </div>
      </aside>

      <main className="sa-main">
        <div className="sa-top">
          <h1>{title}</h1>
          <div className="sa-actions">
            <LanguageSwitcher />
            <AppearanceSwitcher />
            <button type="button" className="sa-icon-btn" title={t("admin.refresh")} onClick={() => void load()}>
              <Activity size={16} />
            </button>
          </div>
        </div>

        {loading && <div className="sa-empty" role="status">…</div>}
        {!loading && boardError && (
          <div className="sa-empty" role="alert" style={{ marginBottom: 12 }}>
            <p>{boardError}</p>
            <button type="button" className="sa-icon-btn" onClick={() => void load()}>
              <Activity size={16} />
              <span className="label">{t("admin.refresh")}</span>
            </button>
          </div>
        )}
        {!loading && board && (
          <Routes>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<OverviewPanel board={board} t={t} />} />
            <Route
              path="requests"
              element={<RequestsPanel board={board} reload={load} toast={toast} t={t} />}
            />
            <Route
              path="requests/:id"
              element={<RequestsPanel board={board} reload={load} toast={toast} t={t} />}
            />
            <Route path="users" element={<UsersPanel board={board} reload={load} toast={toast} t={t} />} />
            <Route path="database" element={<DatabasePanel toast={toast} t={t} />} />
            <Route path="files" element={<FilesPanel toast={toast} t={t} />} />
            <Route path="activity" element={<ActivityPanel board={board} t={t} />} />
            <Route path="settings" element={<SettingsPanel board={board} toast={toast} t={t} />} />
            <Route path="settings/access" element={<AccessPanel toast={toast} t={t} />} />
            <Route path="*" element={<Navigate to="overview" replace />} />
          </Routes>
        )}
      </main>
    </div>
  );
}

function OverviewPanel({ board, t }: { board: Board; t: (k: string) => string }) {
  const stats = board.stats || {
    pending_requests: board.pending_registrations.length,
    members: board.members.length,
    active_members: board.members.filter((m) => m.status === "active").length,
    brands: board.brands?.length || 0,
    projects: 0,
    files: 0,
    audit_events: board.recent_audit?.length || 0,
  };
  const items = [
    { n: stats.pending_requests ?? 0, label: t("admin.stats.requests") },
    { n: stats.active_members ?? 0, label: t("admin.stats.active") },
    { n: stats.members ?? 0, label: t("admin.stats.users") },
    { n: stats.brands ?? board.brands?.length ?? 0, label: t("admin.stats.brands") },
    { n: stats.projects ?? 0, label: t("admin.stats.projects") },
    { n: stats.files ?? 0, label: t("admin.stats.files") },
  ];
  return (
    <>
      {board.mfa_elevated === false ? (
        <p className="sa-banner" role="status">
          {t("admin.mfaElevateHint")}
        </p>
      ) : null}
      <div className="sa-stats">
        {items.map((item) => (
          <div className="sa-stat" key={item.label}>
            <strong>{item.n}</strong>
            <span>{item.label}</span>
          </div>
        ))}
      </div>
      <div className="sa-table-wrap">
        <table className="sa-table">
          <thead>
            <tr>
              <th>{t("admin.col.email")}</th>
              <th>{t("admin.col.status")}</th>
              <th>{t("admin.col.time")}</th>
            </tr>
          </thead>
          <tbody>
            {board.recent_login_attempts.slice(0, 8).map((row) => (
              <tr key={row.id}>
                <td>{row.email}</td>
                <td>
                  <span
                    className={`sa-status ${statusDot(row.success ? "success" : "failed")}`}
                    title={row.success ? "ok" : "fail"}
                  />
                </td>
                <td>{formatYyMmDdTime(row.created_at)}</td>
              </tr>
            ))}
            {board.recent_login_attempts.length === 0 && (
              <tr>
                <td colSpan={3} className="sa-empty">
                  —
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function RequestsPanel({
  board,
  reload,
  toast,
  t,
}: {
  board: Board;
  reload: () => Promise<void>;
  toast: (text: string, bad?: boolean) => void;
  t: (k: string) => string;
}) {
  const [params] = useSearchParams();
  const route = useParams();
  const focusId = route.id || params.get("id");
  const [openId, setOpenId] = useState<string | null>(focusId);
  const [role, setRole] = useState("employee");
  const [brandId, setBrandId] = useState("");
  const [brandIds, setBrandIds] = useState<string[]>([]);
  const [mfaGate, setMfaGate] = useState<Extract<MfaGateNeed, { kind: "enroll" | "challenge" }> | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const pendingDecideRef = useRef<null | (() => Promise<void>)>(null);
  const [busy, setBusy] = useState(false);
  const openRow = board.pending_registrations.find((row) => row.id === openId) || null;

  useEffect(() => {
    if (focusId) setOpenId(focusId);
  }, [focusId]);

  function toggleBrand(id: string) {
    setBrandIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function clearMfaGate() {
    pendingDecideRef.current = null;
    setMfaGate(null);
    setMfaCode("");
  }

  async function runWithMfa(action: () => Promise<void>) {
    setBusy(true);
    try {
      // Routine approval uses 7-day session assurance — no MFA modal when trust is valid.
      const { sessionAssuranceOk } = await import("../../lib/supabase/deviceTrust");
      if (await sessionAssuranceOk().catch(() => false)) {
        await action();
        return;
      }
      const status = await (await import("../../lib/supabase/mfa")).supabaseMfaStatus();
      if (status.aal === "aal2") {
        await action();
        return;
      }
      const gate = await supabaseMfaPrepareGate();
      if (gate.kind === "ready") {
        await action();
        return;
      }
      pendingDecideRef.current = action;
      setMfaGate(gate);
      setMfaCode("");
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  async function completeMfa() {
    if (!mfaGate || !pendingDecideRef.current) return;
    setBusy(true);
    try {
      if (mfaGate.kind === "enroll") {
        await supabaseMfaVerifyEnroll(mfaGate.enroll.factorId, mfaCode);
      } else {
        await supabaseMfaVerifyChallenge(mfaCode);
      }
      const action = pendingDecideRef.current;
      clearMfaGate();
      await action();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  async function approve(row: PendingRow) {
    const multi = role === "manager";
    const ids = multi ? brandIds : brandId ? [brandId] : [];
    await runWithMfa(async () => {
      await decideRegistration(row.id, "approve", {
        role,
        brandId: ids[0],
        brandIds: ids,
      });
      toast(t("admin.toast.approved"));
      setOpenId(null);
      setBrandIds([]);
      setBrandId("");
      await reload();
    });
  }

  async function reject(row: PendingRow) {
    await runWithMfa(async () => {
      await decideRegistration(row.id, "reject", { reason: "Rejected by Super Admin." });
      toast(t("admin.toast.rejected"));
      await reload();
    });
  }

  return (
    <div className="sa-table-wrap">
      {mfaGate && (
        <MfaGateModal
          gate={mfaGate}
          code={mfaCode}
          busy={busy}
          title={t("admin.mfaPrompt")}
          enrollHint={t("admin.mfaEnrollHint")}
          challengeHint={t("admin.mfaChallengeHint")}
          codeLabel={t("admin.mfaCode")}
          confirmLabel={t("admin.confirm")}
          cancelLabel={t("admin.cancel")}
          onCodeChange={setMfaCode}
          onConfirm={() => void completeMfa()}
          onCancel={clearMfaGate}
        />
      )}
      {openRow &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="sa-modal-root" role="presentation">
            <button
              type="button"
              className="sa-modal-backdrop"
              aria-label={t("admin.cancel")}
              disabled={busy}
              onClick={() => setOpenId(null)}
            />
            <div className="sa-modal" role="dialog" aria-modal="true" aria-label={t("admin.approve")}>
              <strong>{t("admin.approve")}</strong>
              <p className="muted">
                {openRow.name || "—"} · {openRow.email}
              </p>
              <select
                value={role}
                onChange={(e) => {
                  setRole(e.target.value);
                  setBrandIds([]);
                  setBrandId("");
                }}
                aria-label={t("admin.col.role")}
              >
                {APPROVE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              {role === "manager" ? (
                <div className="sa-brand-multi" role="group" aria-label={t("admin.col.brands")}>
                  {(board.brands || []).map((b) => (
                    <label key={b.id}>
                      <input
                        type="checkbox"
                        checked={brandIds.includes(b.id)}
                        onChange={() => toggleBrand(b.id)}
                      />
                      {b.name}
                    </label>
                  ))}
                  {(board.brands || []).length === 0 && <span className="muted">{t("admin.noBrand")}</span>}
                </div>
              ) : (
                <select
                  value={brandId}
                  onChange={(e) => setBrandId(e.target.value)}
                  aria-label={t("admin.col.brand")}
                >
                  <option value="">{t("admin.noBrand")}</option>
                  {(board.brands || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="sa-modal-actions">
                <button type="button" className="btn" disabled={busy || openRow.enrollment === "email_pending"} onClick={() => void approve(openRow)}>
                  {t("admin.confirm")}
                </button>
                <button type="button" className="btn ghost" disabled={busy} onClick={() => setOpenId(null)}>
                  {t("admin.cancel")}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      <table className="sa-table">
        <thead>
          <tr>
            <th />
            <th>{t("admin.col.name")}</th>
            <th>{t("admin.col.email")}</th>
            <th>{t("admin.col.status")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {board.pending_registrations.map((row) => (
            <tr key={row.id} style={focusId === row.id ? { outline: "1px solid var(--accent)" } : undefined}>
              <td>
                <div className="sa-avatar">{row.avatar || row.email.slice(0, 1).toUpperCase()}</div>
              </td>
              <td>{row.name || "—"}</td>
              <td>{row.email}</td>
              <td>
                <span className={`sa-status ${row.enrollment === "email_pending" ? "warn" : "ok"}`} aria-hidden="true" />
                {" "}{t(`admin.registrationEnrollment.${row.enrollment}`)}
              </td>
              <td>
                <div className="sa-actions">
                  <button
                    type="button"
                    className="sa-act ok"
                    title={t("admin.approve")}
                    aria-label={t("admin.approve")}
                    disabled={busy || row.enrollment === "email_pending"}
                    onClick={() => {
                      setOpenId(row.id);
                      setRole("employee");
                      setBrandId("");
                      setBrandIds([]);
                    }}
                  >
                    <Check size={16} />
                  </button>
                  <button
                    type="button"
                    className="sa-act bad"
                    title={t("admin.reject")}
                    aria-label={t("admin.reject")}
                    disabled={busy}
                    onClick={() => void reject(row)}
                  >
                    <X size={16} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
          {board.pending_registrations.length === 0 && (
            <tr>
              <td colSpan={5} className="sa-empty">
                —
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function UsersPanel({
  board,
  reload,
  toast,
  t,
}: {
  board: Board;
  reload: () => Promise<void>;
  toast: (text: string, bad?: boolean) => void;
  t: (k: string) => string;
}) {
  const [menuId, setMenuId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<MemberRow | null>(null);
  const [brandIds, setBrandIds] = useState<string[]>([]);
  const [draftRole, setDraftRole] = useState("");
  const [draftStatus, setDraftStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function setMembership(userId: string, role: string, status: string) {
    const { error } = await getSupabase().rpc("rpc_admin_set_membership", {
      p_user_id: userId,
      p_role: role,
      p_status: status,
    });
    if (error) mapSupabaseError(error);
  }

  async function userAction(userId: string, action: string, confirm = "") {
    const { error } = await getSupabase().rpc("rpc_admin_user_action", {
      p_user_id: userId,
      p_action: action,
      p_brand_id: null,
      p_confirm: confirm,
    });
    if (error) mapSupabaseError(error);
  }

  async function sendPasswordReset(userId: string) {
    const { data: sessionData } = await getSupabase().auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) throw new Error("unauthorized");
    const base = import.meta.env.VITE_SUPABASE_URL as string;
    const res = await fetch(`${base}/functions/v1/admin-user-ops`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
          import.meta.env.VITE_SUPABASE_ANON_KEY ||
          "") as string,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "reset_password", user_id: userId }),
    });
    if (!res.ok) throw new Error(t("admin.resetFailed"));
  }

  async function run(action: string, row: MemberRow) {
    if (busy || row.role === "super_admin") return;
    setBusy(true);
    try {
      if (action === "edit" || action === "change_role" || action === "assign_brand") {
        const { data, error } = await getSupabase().from("brand_members").select("brand_id").eq("user_id", row.user_id);
        if (error) mapSupabaseError(error);
        setBrandIds((data || []).map(({ brand_id }) => brand_id));
        setDraftRole(row.role);
        setDraftStatus(row.status);
        setDrawer(row);
        setMenuId(null);
        return;
      }
      if (action === "suspend") await setMembership(row.user_id, row.role, "suspended");
      if (action === "restore") await setMembership(row.user_id, row.role, "active");
      if (action === "reset_password") await sendPasswordReset(row.user_id);
      if (action === "revoke_sessions") await callRpc("rpc_admin_revoke_workspace_sessions", { p_user_id: row.user_id });
      if (action === "delete") {
        if (!window.confirm(t("admin.confirmDeactivate").replace("{email}", row.email))) return;
        await userAction(row.user_id, "deactivate", "DELETE");
      }
      toast(t("admin.toast.saved"));
      setMenuId(null);
      await reload();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  async function saveDrawer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!drawer || busy) return;
    setBusy(true);
    try {
      await callRpc("rpc_admin_save_workspace_member", {
        p_user_id: drawer.user_id, p_role: draftRole, p_status: draftStatus,
        p_brand_ids: draftRole === "manager" && draftStatus === "active" ? brandIds : null,
      });
      toast(t("admin.toast.saved"));
      setDrawer(null);
      setBrandIds([]);
      await reload();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="sa-table-wrap">
        <table className="sa-table">
          <thead>
            <tr>
              <th>{t("admin.col.name")}</th>
              <th>{t("admin.col.email")}</th>
              <th>{t("admin.col.role")}</th>
              <th>{t("admin.col.status")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {board.members.map((row) => (
              <tr key={row.membership_id}>
                <td>
                  <div className="sa-actions">
                    <div className="sa-avatar">{row.avatar || row.email.slice(0, 1).toUpperCase()}</div>
                    {row.name || "—"}
                  </div>
                </td>
                <td>{row.email}</td>
                <td>{row.role}</td>
                <td>
                  <span className={`sa-status ${statusDot(row.status)}`} title={row.status} />
                </td>
                <td>
                  {row.role !== "super_admin" && <div className="sa-menu">
                    <button
                      type="button"
                      className="sa-act"
                      disabled={busy}
                      title="•••"
                      aria-label="menu"
                      onClick={() => setMenuId((id) => (id === row.membership_id ? null : row.membership_id))}
                    >
                      <MoreHorizontal size={16} />
                    </button>
                    {menuId === row.membership_id && (
                      <div className="sa-menu-pop">
                        <button type="button" onClick={() => void run("edit", row)}>
                          {t("admin.menu.edit")}
                        </button>
                        <button type="button" onClick={() => void run("change_role", row)}>
                          {t("admin.menu.changeRole")}
                        </button>
                        <button type="button" onClick={() => void run("suspend", row)}>
                          {t("admin.menu.suspend")}
                        </button>
                        <button type="button" onClick={() => void run("restore", row)}>
                          {t("admin.menu.restore")}
                        </button>
                        {row.role === "manager" && <button type="button" onClick={() => void run("assign_brand", row)}>
                          {t("admin.menu.assignBrand")}
                        </button>}
                        <button type="button" onClick={() => void run("reset_password", row)}>
                          {t("admin.menu.resetPassword")}
                        </button>
                        <button type="button" onClick={() => void run("revoke_sessions", row)}>
                          {t("admin.menu.revokeSessions")}
                        </button>
                        <button type="button" onClick={() => void run("delete", row)}>
                          {t("admin.menu.delete")}
                        </button>
                      </div>
                    )}
                  </div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {drawer && (
        <>
          <button type="button" className="sa-drawer-backdrop" aria-label="close" onClick={() => setDrawer(null)} />
          <aside className="sa-drawer" aria-label={t("admin.menu.edit")}>
            <form className="stack gap" onSubmit={(e) => void saveDrawer(e)}>
              <strong>{drawer.name || drawer.email}</strong>
              <label>
                {t("admin.col.role")}
                <select name="role" value={draftRole} onChange={(event) => setDraftRole(event.target.value)}>
                  {ROLES.filter((role) => role !== "client" || drawer.role === "client").map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("admin.col.status")}
                <select name="status" value={draftStatus} onChange={(event) => setDraftStatus(event.target.value)}>
                  {["active", "suspended", "deactivated"].map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>
              {draftRole === "manager" && draftStatus === "active" && <fieldset className="sa-brand-multi" aria-label={t("admin.col.brands")}>
                <legend>{t("admin.col.brands")}</legend>
                {(board.brands || []).map((b) => (
                  <label key={b.id}>
                    <input
                      type="checkbox"
                      checked={brandIds.includes(b.id)}
                      onChange={() =>
                        setBrandIds((prev) =>
                          prev.includes(b.id) ? prev.filter((x) => x !== b.id) : [...prev, b.id],
                        )
                      }
                    />
                    {b.name}
                  </label>
                ))}
              </fieldset>}
              <button className="btn" type="submit" disabled={busy}>
                {t("admin.confirm")}
              </button>
            </form>
          </aside>
        </>
      )}
    </>
  );
}

function DatabasePanel({ toast, t }: { toast: (text: string, bad?: boolean) => void; t: (k: string) => string }) {
  const [tables, setTables] = useState<string[]>([]);
  const [table, setTable] = useState("brands");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [adding, setAdding] = useState(false);
  const limit = 25;
  const canWrite = table === "holidays" || table === "brands";
  const canDelete = table === "holidays" || table === "notifications";

  async function loadTables() {
    const { data, error } = await getSupabase().rpc("rpc_admin_list_tables");
    if (error) mapSupabaseError(error);
    const list = (data as string[]) || [];
    setTables(list);
    if (list.length && !list.includes(table)) setTable(list[0]);
  }

  async function loadRows(nextOffset = offset) {
    const { data, error } = await getSupabase().rpc("rpc_admin_table_rows", {
      p_table: table,
      p_limit: limit,
      p_offset: nextOffset,
      p_q: q,
    });
    if (error) mapSupabaseError(error);
    const payload = data as { rows?: Record<string, unknown>[]; total?: number };
    setRows(payload?.rows || []);
    setTotal(payload?.total || 0);
    setOffset(nextOffset);
  }

  useEffect(() => {
    void loadTables().catch((error) => catchError(error, toast));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void loadRows(0).catch((error) => catchError(error, toast));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table]);

  function exportCsv() {
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const lines = [keys.join(",")].concat(
      rows.map((row) => keys.map((k) => JSON.stringify(row[k] ?? "")).join(",")),
    );
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${table}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function removeRow(id: string) {
    try {
      const { error } = await getSupabase().rpc("rpc_admin_table_delete", {
        p_table: table,
        p_id: id,
        p_confirm: "DELETE",
      });
      if (error) mapSupabaseError(error);
      toast(t("admin.toast.saved"));
      await loadRows(offset);
    } catch (error) {
      catchError(error, toast);
    }
  }

  async function saveRow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const row: Record<string, string> = {};
    form.forEach((value, key) => {
      row[key] = String(value);
    });
    try {
      const { error } = await getSupabase().rpc("rpc_admin_table_upsert", {
        p_table: table,
        p_row: row,
        p_id: editing?.id ? String(editing.id) : null,
      });
      if (error) mapSupabaseError(error);
      toast(t("admin.toast.saved"));
      setAdding(false);
      setEditing(null);
      await loadRows(offset);
    } catch (error) {
      catchError(error, toast);
    }
  }

  const cols = rows[0] ? Object.keys(rows[0]).slice(0, 6) : ["id"];

  return (
    <>
      <div className="sa-toolbar">
        <select value={table} onChange={(e) => setTable(e.target.value)} aria-label={t("admin.nav.database")}>
          {(tables.length ? tables : [table]).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("nav.search")}
          aria-label={t("nav.search")}
        />
        <button type="button" className="sa-icon-btn" onClick={() => void loadRows(0)}>
          <FileText size={16} />
        </button>
        {canWrite && (
          <button type="button" className="sa-icon-btn" title={t("admin.add")} onClick={() => setAdding(true)}>
            +
          </button>
        )}
        <button type="button" className="sa-icon-btn" onClick={exportCsv} title={t("admin.export")}>
          <FolderOpen size={16} />
        </button>
        <button
          type="button"
          className="sa-icon-btn"
          disabled={offset <= 0}
          onClick={() => void loadRows(Math.max(0, offset - limit))}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          className="sa-icon-btn"
          disabled={offset + limit >= total}
          onClick={() => void loadRows(offset + limit)}
        >
          <ChevronRight size={16} />
        </button>
        <span className="muted">
          {offset + 1}-{Math.min(offset + limit, total)} / {total}
        </span>
      </div>
      <div className="sa-table-wrap">
        <table className="sa-table">
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={String(row.id)}>
                {cols.map((c) => (
                  <td key={c}>{String(row[c] ?? "—")}</td>
                ))}
                <td>
                  <div className="sa-actions">
                    <button type="button" className="sa-act" onClick={() => setDetail(row)} title={t("admin.details")}>
                      <FileText size={14} />
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        className="sa-act"
                        onClick={() => setEditing(row)}
                        title={t("admin.menu.edit")}
                      >
                        <MoreHorizontal size={14} />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="sa-act bad"
                        onClick={() => void removeRow(String(row.id))}
                        title={t("admin.menu.delete")}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={cols.length + 1} className="sa-empty">
                  —
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {(detail || editing || adding) && (
        <>
          <button
            type="button"
            className="sa-drawer-backdrop"
            aria-label="close"
            onClick={() => {
              setDetail(null);
              setEditing(null);
              setAdding(false);
            }}
          />
          <aside className="sa-drawer">
            {detail && !editing && !adding && (
              <pre style={{ whiteSpace: "pre-wrap", fontSize: "0.8rem" }}>{JSON.stringify(detail, null, 2)}</pre>
            )}
            {(editing || adding) && canWrite && (
              <form className="stack gap" onSubmit={(e) => void saveRow(e)}>
                {table === "holidays" && (
                  <>
                    <input name="date" type="date" defaultValue={String(editing?.date || "")} required aria-label="date" />
                    <input name="name" defaultValue={String(editing?.name || "")} required aria-label="name" />
                  </>
                )}
                {table === "brands" && (
                  <input name="name" defaultValue={String(editing?.name || "")} required aria-label="name" />
                )}
                <button className="btn" type="submit">
                  {t("admin.confirm")}
                </button>
              </form>
            )}
          </aside>
        </>
      )}
    </>
  );
}

function FilesPanel({ toast, t }: { toast: (text: string, bad?: boolean) => void; t: (k: string) => string }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  async function load() {
    setLoading(true);
    setFailed(false);
    try {
      const data = await callRpc<{ rows?: Record<string, unknown>[] }>("rpc_admin_table_rows", {
        p_table: "attachments", p_limit: 50, p_offset: 0, p_q: "",
      });
      setRows(data?.rows || []);
    } catch (error) {
      setFailed(true);
      catchError(error, toast);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [toast]);

  return (
    <>
    <div className="sa-toolbar">
      <NavLink className="btn ghost" to="/files">{t("nav.materials")}</NavLink>
      <NavLink className="btn ghost" to="/settings/trash">{t("nav.trash")}</NavLink>
    </div>
    {loading && <p role="status">{t("toast.loading")}</p>}
    {failed && <div role="alert">
      {t("toast.error")} <button type="button" className="btn ghost" onClick={() => void load()}>{t("settings.retry")}</button>
    </div>}
    {!loading && !failed &&
    <div className="sa-table-wrap">
      <table className="sa-table">
        <thead>
          <tr>
            <th>{t("admin.col.name")}</th>
            <th>mime</th>
            <th>size</th>
            <th>{t("admin.col.time")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row.id)}>
              <td>{String(row.name ?? "—")}</td>
              <td>{String(row.mime ?? "—")}</td>
              <td>{String(row.size ?? "—")}</td>
              <td>{row.created_at ? formatYyMmDdTime(String(row.created_at)) : "—"}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="sa-empty">
                —
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>}
    </>
  );
}

function ActivityPanel({ board, t }: { board: Board; t: (k: string) => string }) {
  const audit = board.recent_audit || [];
  return (
    <div className="sa-table-wrap">
      <table className="sa-table">
        <thead>
          <tr>
            <th>{t("admin.col.action")}</th>
            <th>{t("admin.col.message")}</th>
            <th>{t("admin.col.time")}</th>
          </tr>
        </thead>
        <tbody>
          {audit.map((row) => (
            <tr key={row.id}>
              <td>{row.action}</td>
              <td>{row.message || row.entity_type}</td>
              <td>{formatYyMmDdTime(row.created_at)}</td>
            </tr>
          ))}
          {board.recent_login_attempts.map((row) => (
            <tr key={`login-${row.id}`}>
              <td>login</td>
              <td>
                {row.email} · {row.success ? "ok" : "fail"}
              </td>
              <td>{formatYyMmDdTime(row.created_at)}</td>
            </tr>
          ))}
          {audit.length === 0 && board.recent_login_attempts.length === 0 && (
            <tr>
              <td colSpan={3} className="sa-empty">
                —
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function SettingsPanel({
  board,
  toast,
  t,
}: {
  board: Board;
  toast: (text: string, bad?: boolean) => void;
  t: (k: string) => string;
}) {
  const navigate = useNavigate();
  return (
    <div className="sa-settings-stack">
      <div className="sa-table-wrap">
        <table className="sa-table">
          <tbody>
            <tr>
              <th>{t("admin.col.org")}</th>
              <td>{board.organization?.name || "—"}</td>
            </tr>
            <tr>
              <th>email</th>
              <td>{board.organization?.email || "—"}</td>
            </tr>
            <tr>
              <th>tz</th>
              <td>{board.organization?.timezone || "—"}</td>
            </tr>
            <tr>
              <th>{t("admin.notifyChannel")}</th>
              <td>{board.notify?.channel || "—"}</td>
            </tr>
            <tr>
              <th>RBAC</th>
              <td>
                <button type="button" className="sa-act" onClick={() => navigate("/admin/settings/access")}>
                  {t("admin.access")}
                </button>
              </td>
            </tr>
            <tr>
              <th>path</th>
              <td>/admin</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ padding: "0.75rem" }}>
        <MfaManagerPanel
          toast={toast}
          labels={{
            title: t("admin.mfaManagerTitle"),
            refresh: t("admin.mfaRefresh"),
            enroll: t("admin.mfaEnroll"),
            verify: t("admin.mfaVerify"),
            cancel: t("admin.cancel"),
            recovery: t("admin.mfaRecovery"),
            recoveryConfirm: t("admin.mfaRecoveryConfirm"),
            recoveryHint: t("admin.mfaRecoveryHint"),
          }}
        />
        <p className="muted" style={{ marginTop: "0.65rem" }}>
          {board.mfa_elevated === false
            ? t("admin.mfaElevateHint")
            : t("admin.mfaElevatedOk")}
        </p>
      </div>
      <div className="sa-toolbar" style={{ padding: "0.75rem" }}>
        <LanguageSwitcher />
        <AppearanceSwitcher />
      </div>
    </div>
  );
}

function AccessPanel({ toast, t }: { toast: (text: string, bad?: boolean) => void; t: (k: string) => string }) {
  const { refresh } = useApp();
  const [permissions, setPermissions] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>(["ceo", "manager", "employee"]);
  const [matrix, setMatrix] = useState<Record<string, Record<string, boolean>>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setFailed(false);
    try {
      const { data, error } = await getSupabase().rpc("rpc_admin_get_role_permissions");
      if (error) mapSupabaseError(error);
      const payload = data as {
        permissions?: string[];
        roles?: string[];
        matrix?: Record<string, Record<string, boolean>>;
      };
      setPermissions(payload.permissions || []);
      setRoles(payload.roles || ["ceo", "manager", "employee"]);
      setMatrix(payload.matrix || {});
    } catch (error) {
      setFailed(true);
      catchError(error, toast);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggle(role: string, permission: string) {
    setMatrix((prev) => ({
      ...prev,
      [role]: {
        ...(prev[role] || {}),
        [permission]: !prev[role]?.[permission],
      },
    }));
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const { error } = await getSupabase().rpc("rpc_admin_set_role_permissions", { p_matrix: matrix });
      if (error) mapSupabaseError(error);
      toast(t("admin.toast.saved"));
      await refresh();
      await load();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (saving) return;
    setSaving(true);
    try {
      const { error } = await getSupabase().rpc("rpc_admin_reset_role_permissions");
      if (error) mapSupabaseError(error);
      toast(t("admin.toast.saved"));
      await refresh();
      await load();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="sa-empty" role="status">{t("toast.loading")}</div>;
  if (failed) return <div className="sa-empty" role="alert">
    {t("toast.error")} <button type="button" className="btn ghost" onClick={() => void load()}>{t("settings.retry")}</button>
  </div>;

  return (
    <>
      <div className="sa-toolbar">
        <button type="button" className="btn" disabled={saving} onClick={() => void save()}>
          {t("admin.save")}
        </button>
        <button type="button" className="btn ghost" disabled={saving} onClick={() => void reset()}>
          {t("admin.reset")}
        </button>
      </div>
      <div className="sa-table-wrap">
        <table className="sa-table">
          <thead>
            <tr>
              <th />
              {roles.map((role) => (
                <th key={role}>{role}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {permissions.map((permission) => (
              <tr key={permission}>
                <td>{permission}</td>
                {roles.map((role) => (
                  <td key={`${role}-${permission}`}>
                    <input
                      type="checkbox"
                      disabled={saving}
                      checked={Boolean(matrix[role]?.[permission])}
                      onChange={() => toggle(role, permission)}
                      aria-label={`${role} ${permission}`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
