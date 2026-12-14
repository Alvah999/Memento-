import { WorkTypeIcon } from "./components/WorkTypeIcon";
import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { MfaGateModal } from "./components/MfaGateModal";
import { dataBackend, tryGetSupabase } from "./lib/supabase/client";
import {
  ensureSessionMfa,
  MfaSessionPendingError,
  sessionMfaRequiredAtLogin,
  supabaseMfaPrepareGate,
  supabaseMfaVerifyChallenge,
  supabaseMfaVerifyEnroll,
  type MfaGateNeed,
} from "./lib/supabase/mfa";
import { registerSessionMfaElevator } from "./lib/supabase/mfaAssurance";
import {
  Folder,
  CircleCheck,
  Clock3,
  BarChart3,
  Ellipsis,
  History,
  Trash2,
  Wallet,
  Wrench,
  ClipboardCheck,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Bell,
  Settings as SettingsIcon,
  Shield,
  Users,
  type LucideIcon,
} from "lucide-react";
import { ApiError, Me } from "./api";
import {
  fetchMe,
  isPasswordRecoveryPending,
  prepareAuthTransport,
  signOut,
  subscribeAuth,
} from "./lib/auth";
import { globalSearch, listNotifications } from "./lib/data";
import { mn, roleLabel } from "./lib/mn";
import { useT } from "./lib/i18n";
import { BrandProvider, BrandSwitcher, BrandCreateButton, useBrand } from "./brand";
import { AppearanceSwitcher } from "./appearance";
import { LanguageSwitcher } from "./components/LanguageSwitcher";
import { MementosLogo } from "./components/brand/MementosLogo";
import { LoginPage, RegisterPage } from "./pages/Login";
import { DashboardPage } from "./pages/Dashboard";
import { BrandsPage, BrandDetailPage } from "./pages/Brands";
import { ProjectsPage, ProjectDetailPage } from "./pages/Projects";
import { TasksPage } from "./pages/Tasks";
import { ApprovalsPage } from "./pages/Approvals";
import { CalendarPage } from "./pages/Calendar";
import { ChatsPage } from "./pages/Chats";
import { FilesPage } from "./pages/Files";
import { PeoplePage } from "./pages/People";
import { EquipmentPage } from "./pages/Equipment";
import { AttendancePage, KpiPage } from "./pages/Attendance";
import { FinancePage } from "./pages/Finance";
import { ReportsPage } from "./pages/Reports";
import { SettingsPage } from "./pages/Settings";
import { AuditHistoryPage, MaterialTrashPage } from "./pages/WorkspaceHistory";
import { AdminConsole } from "./pages/admin/AdminConsole";
import { NotificationsPage } from "./pages/Notifications";
import { canDecideApprovals, isCeoEquivalent, isInternal } from "./lib/authz";
import { CrmPage } from "./pages/Crm";

type NavItem = { path: string; label: string; shortLabel?: string; icon: LucideIcon; end?: boolean };

type NavDef = {
  path: string;
  labelKey: string;
  shortLabelKey?: string;
  icon: LucideIcon;
  end?: boolean;
  visible?: (me: Me) => boolean;
};

const HOME_NAV: NavDef = { path: "/", labelKey: "nav.dashboard", shortLabelKey: "nav.home", icon: LayoutDashboard, end: true };
const WORKSPACE_NAV: NavDef[] = [
  { path: "/projects", labelKey: "nav.projectWork", shortLabelKey: "nav.projectsShort", icon: Folder },
  { path: "/chats", labelKey: "nav.chat", icon: MessageSquare },
  { path: "/files", labelKey: "nav.materials", icon: FolderOpen },
];
const OPS_NAV: NavDef[] = [
  { path: "/finance", labelKey: "nav.finance", icon: Wallet, visible: (me) => me.permissions.finance },
  { path: "/equipment", labelKey: "nav.equipment", icon: Wrench, visible: (me) => isInternal(me) && dataBackend() === "supabase" },
];

const TEAM_NAV: NavDef[] = [
  { path: "/people", labelKey: "nav.people", icon: Users, visible: (me) => isInternal(me) && dataBackend() === "supabase" },
  { path: "/attendance", labelKey: "nav.attendance", icon: Clock3, visible: (me) => isInternal(me) && dataBackend() === "supabase" },
  { path: "/kpi", labelKey: "nav.kpi", icon: BarChart3, visible: (me) => isInternal(me) && dataBackend() === "supabase" },
];

const ADMIN_NAV: NavDef = {
  path: "/admin/overview", labelKey: "nav.adminControl", icon: Shield,
  visible: (me) => me.role === "super_admin" && dataBackend() === "supabase",
};
const SETTINGS_NAV: NavDef[] = [
  {
    path: "/settings",
    labelKey: "nav.configuration",
    icon: SettingsIcon,
    end: true,
  },
  { path: "/settings/trash", labelKey: "nav.trash", icon: Trash2, visible: () => dataBackend() === "supabase" },
  { path: "/settings/audit", labelKey: "nav.auditHistory", icon: History, visible: (me) => me.permissions.audit },
];

type Toast = { text: string; bad?: boolean } | null;
type AppState = {
  me: Me | null;
  refresh: () => Promise<void>;
  toast: (text: string, bad?: boolean) => void;
};

const Ctx = createContext<AppState | null>(null);
export function useApp() {
  const value = useContext(Ctx);
  if (!value) throw new Error("app");
  return value;
}

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<Toast>(null);

  const refresh = useMemo(() => {
    return async () => {
      setMe(await fetchMe());
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeAuth(() => {
      void refresh();
    });
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener("focus", onFocus);
    prepareAuthTransport()
      .catch(() => undefined)
      .finally(() => {
        refresh().finally(() => setReady(true));
      });
    return () => {
      unsub();
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  const toast = (text: string, bad?: boolean) => {
    setNote({ text, bad });
    window.setTimeout(() => setNote(null), 3200);
  };

  const value = useMemo(() => ({ me, refresh, toast }), [me, refresh]);
  if (!ready) return <div className="page" role="status">{mn.toast.loading}</div>;

  return (
    <Ctx.Provider value={value}>
      <BrandProvider authUserId={me?.id ?? null} workspaceReady={me?.mfa_workspace_ready !== false}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/admin/*" element={<Guard><AdminConsole /></Guard>} />
          <Route path="/control/*" element={<ControlToAdminRedirect />} />
          <Route path="/*" element={<Guard><Shell /></Guard>} />
        </Routes>
        {note && <div className={`toast ${note.bad ? "bad" : ""}`} role="status">{note.text}</div>}
      </BrandProvider>
    </Ctx.Provider>
  );
}

/** Legacy /control deep links → /admin, preserving path/query/hash. */
function ControlToAdminRedirect() {
  const { pathname, search, hash } = useLocation();
  const rest = pathname.replace(/^\/control\/?/, "") || "overview";
  return <Navigate to={`/admin/${rest}${search}${hash}`} replace />;
}

function Guard({ children }: { children: ReactNode }) {
  const { me, refresh, toast } = useApp();
  const { refreshBrands } = useBrand();
  const location = useLocation();
  const t = useT();
  const isClient = me?.permissions.client ?? false;
  const [mfaGate, setMfaGate] = useState<Extract<MfaGateNeed, { kind: "enroll" | "challenge" }> | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaCheckFailed, setMfaCheckFailed] = useState(false);
  /** Re-hydrate after pending→approved while the email-confirm session is still in the tab. */
  const [sessionHydrating, setSessionHydrating] = useState(() => dataBackend() === "supabase");
  /** Block workspace until session assurance (7-day trust or fresh-enough AAL2) is confirmed. */
  const [mfaReady, setMfaReady] = useState(() => dataBackend() !== "supabase");
  const elevatorsRef = useRef<{
    resolve: (() => void) | null;
    reject: ((error: unknown) => void) | null;
  }>({ resolve: null, reject: null });

  useEffect(() => {
    if (me || dataBackend() !== "supabase" || isPasswordRecoveryPending()) {
      setSessionHydrating(false);
      return;
    }
    let cancelled = false;
    setSessionHydrating(true);
    void (async () => {
      const client = tryGetSupabase();
      if (!client) {
        if (!cancelled) setSessionHydrating(false);
        return;
      }
      const { data } = await client.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        setSessionHydrating(false);
        return;
      }
      await refresh().catch(() => undefined);
      if (!cancelled) setSessionHydrating(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [me?.id, location.pathname, refresh]);

  useEffect(() => {
    setMfaCheckFailed(false);
    if (!me || isClient || dataBackend() !== "supabase") {
      setMfaGate(null);
      setMfaReady(true);
      registerSessionMfaElevator(null);
      return;
    }
    const requireLoginMfa = sessionMfaRequiredAtLogin(me);
    let cancelled = false;
    if (!requireLoginMfa) {
      // Local ordinary staff: workspace at AAL1; privileged RPCs still elevate.
      setMfaGate(null);
      setMfaReady(true);
    } else {
      setMfaReady(false);
      void ensureSessionMfa(me)
        .then(() => {
          if (cancelled) return;
          setMfaGate(null);
          setMfaReady(true);
        })
        .catch((error) => {
          if (cancelled) return;
          if (error instanceof MfaSessionPendingError) {
            setMfaGate(error.gate);
            setMfaReady(false);
            return;
          }
          setMfaCheckFailed(true);
          catchError(error, toast);
        });
    }

    registerSessionMfaElevator(async () => {
      const gate = await supabaseMfaPrepareGate();
      if (gate.kind === "ready") return;
      setMfaReady(false);
      setMfaGate(gate);
      setMfaCode("");
      await new Promise<void>((resolve, reject) => {
        elevatorsRef.current = { resolve, reject };
      });
    });

    return () => {
      cancelled = true;
      registerSessionMfaElevator(null);
      const pending = elevatorsRef.current.reject;
      elevatorsRef.current = { resolve: null, reject: null };
      pending?.(new ApiError(403, "MFA verification cancelled.", "mfa_required"));
    };
  }, [me?.id, me?.role, isClient]);

  // BrandProvider may have queried RLS before enrollment; reload once workspace unlocks.
  useEffect(() => {
    if (mfaReady && me && !isClient) refreshBrands();
  }, [mfaReady, me?.id, isClient, refreshBrands]);

  async function completeSessionMfa() {
    if (!mfaGate) return;
    setMfaBusy(true);
    try {
      if (mfaGate.kind === "enroll") {
        await supabaseMfaVerifyEnroll(mfaGate.enroll.factorId, mfaCode);
      } else {
        await supabaseMfaVerifyChallenge(mfaCode);
      }
      setMfaGate(null);
      setMfaCode("");
      setMfaReady(true);
      const resolve = elevatorsRef.current.resolve;
      elevatorsRef.current = { resolve: null, reject: null };
      resolve?.();
      await refresh();
      refreshBrands();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setMfaBusy(false);
    }
  }

  async function cancelSessionMfa() {
    const reject = elevatorsRef.current.reject;
    elevatorsRef.current = { resolve: null, reject: null };
    reject?.(new ApiError(403, "MFA verification cancelled.", "mfa_required"));
    setMfaGate(null);
    setMfaCode("");
    // Local ordinary staff: cancel privileged step-up without destroying the AAL1 workspace session.
    if (me && !sessionMfaRequiredAtLogin(me)) {
      setMfaReady(true);
      return;
    }
    setMfaReady(false);
    await signOut().catch(() => undefined);
    await refresh().catch(() => undefined);
  }

  if (isPasswordRecoveryPending()) return <Navigate to="/login" replace />;
  if (!me && sessionHydrating) return <div className="page" role="status">{mn.toast.loading}</div>;
  if (!me) return <Navigate to="/login" replace />;
  if (isClient) return <Navigate to="/login" replace />;
  if (mfaCheckFailed) return <Navigate to="/login" replace />;
  return (
    <>
      {mfaGate && (
        <MfaGateModal
          gate={mfaGate}
          code={mfaCode}
          busy={mfaBusy}
          title={mfaGate.kind === "enroll" ? t("auth.mfaEnrollTitle") : t("auth.mfaChallengeTitle")}
          enrollHint={t("auth.mfaEnrollHint")}
          challengeHint={t("auth.mfaChallengeHint")}
          codeLabel={t("auth.mfaCode")}
          confirmLabel={t("auth.confirm")}
          cancelLabel={t("auth.cancel")}
          onCodeChange={setMfaCode}
          onConfirm={() => void completeSessionMfa()}
          onCancel={() => void cancelSessionMfa()}
        />
      )}
      {mfaGate || !mfaReady ? null : children}
    </>
  );
}

function mapNav(defs: NavDef[], me: Me, t: (key: string) => string): NavItem[] {
  return defs
    .filter((item) => !item.visible || item.visible(me))
    .map((item) => ({
      path: item.path,
      label: t(item.labelKey),
      shortLabel: item.shortLabelKey ? t(item.shortLabelKey) : undefined,
      icon: item.icon,
      end: item.end,
    }));
}

function Shell() {
  const { me, refresh, toast } = useApp();
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [unread, setUnread] = useState(0);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return window.localStorage.getItem("mementos.sidebar.collapsed") === "1"; }
    catch { return false; }
  });

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      try { window.localStorage.setItem("mementos.sidebar.collapsed", next ? "1" : "0"); }
      catch { /* Storage may be disabled. */ }
      return next;
    });
  }

  useEffect(() => {
    setDrawerOpen(false);
    setMoreOpen(false);
    setQ("");
    setHits([]);
    setSearchState("idle");
  }, [location.pathname]);

  useEffect(() => {
    if (!moreOpen && !drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen, drawerOpen]);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const data = await globalSearch(query);
        if (!active) return;
        setHits([
          ...data.brands.map((row) => ({ ...row, kind: "brand" })),
          ...data.projects.map((row) => ({ ...row, kind: "project" })),
          ...data.tasks.map((row) => ({ ...row, kind: "task" })),
        ]);
        setSearchState("ready");
      } catch {
        if (active) setSearchState("error");
      }
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [q]);

  useEffect(() => {
    let active = true;
    let latest = 0;
    async function loadUnread() {
      const request = ++latest;
      try {
        const result = await listNotifications();
        if (active && request === latest) setUnread(result.unread);
      } catch {
        // Keep the last confirmed count through temporary failures.
      }
    }
    void loadUnread();
    const interval = window.setInterval(loadUnread, 30000);
    window.addEventListener("focus", loadUnread);
    window.addEventListener("mementos:notifications-read", loadUnread);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", loadUnread);
      window.removeEventListener("mementos:notifications-read", loadUnread);
    };
  }, [me?.id, location.pathname]);

  if (!me) return null;
  const [home] = mapNav([HOME_NAV], me, t);
  const workspace = mapNav(WORKSPACE_NAV, me, t);
  const ops = mapNav(OPS_NAV, me, t);
  const team = mapNav(TEAM_NAV, me, t);
  const [configuration, ...history] = mapNav(SETTINGS_NAV, me, t);
  const [admin] = mapNav([ADMIN_NAV], me, t);

  function onSearch(value: string) {
    setQ(value);
    setHits([]);
    setSearchState(value.trim().length >= 2 ? "loading" : "idle");
  }

  function renderLink(item: NavItem) {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.path}
        to={item.path}
        end={item.end}
        className={({ isActive }) => (isActive ? "active" : "")}
        title={item.label}
        aria-label={item.label}
        onClick={() => setDrawerOpen(false)}
      >
        <span className="nav-label">
          <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
          <span className="nav-text">{item.label}</span>
        </span>
      </NavLink>
    );
  }

  const projectsNav: NavItem = {
    path: "/projects",
    label: t("nav.projects"),
    shortLabel: t("nav.projectsShort"),
    icon: Folder,
  };
  const tasksNav: NavItem = {
    path: "/tasks",
    label: t("nav.tasks"),
    shortLabel: t("nav.tasksShort"),
    icon: CircleCheck,
  };
  const bottomTabs: NavItem[] = [home, projectsNav, tasksNav];
  const morePrimary: NavItem[] = [
    ...workspace.filter((item) => item.path !== "/projects" && item.path !== "/calendar"),
    ...ops,
    ...team,
    configuration,
    ...history,
    ...(admin ? [admin] : []),
  ];
  const moreActive = morePrimary.some(
    (item) => location.pathname === item.path || location.pathname.startsWith(`${item.path}/`),
  );

  return (
    <div className={`shell app-shell${collapsed ? " is-collapsed" : ""}${drawerOpen ? " is-drawer-open" : ""}`}>
      {drawerOpen && (
        <button
          type="button"
          className="shell-backdrop"
          aria-label={t("nav.menu")}
          onClick={() => setDrawerOpen(false)}
        />
      )}
      {moreOpen && (
        <button
          type="button"
          className="more-sheet-backdrop"
          aria-label={t("nav.moreMenu")}
          onClick={() => setMoreOpen(false)}
        />
      )}
      <aside className={`side${drawerOpen ? " open" : ""}`} aria-label={t("nav.menu")}>
        <div className="side-brand">
          <div className="mementos-brand-head">
            <NavLink
              to="/"
              className="mementos-home-mark"
              aria-label={`${t("auth.brandMark")} — ${t("nav.home")}`}
              title={t("nav.home")}
            >
              <span className="mementos-m" aria-hidden="true">
                <MementosLogo variant="stack" className="mementos-m-logo" />
              </span>
            </NavLink>
            <button
              className="mementos-collapse desktop-only"
              type="button"
              title={collapsed ? t("nav.expand") : t("nav.collapse")}
              aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
              onClick={toggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
          </div>
          <div className="mementos-brand-tools">
            <BrandSwitcher />
            {isCeoEquivalent(me) && <BrandCreateButton />}
          </div>
        </div>

        <nav aria-label={t("nav.menu")}>
          {[
            { title: t("nav.home"), items: [home] },
            { title: t("nav.workspace"), items: workspace },
            { title: t("nav.ops"), items: ops },
            { title: t("nav.teamGroup"), items: team },
          ].filter(({ items }) => items.length > 0).map(({ title, items }) => (
            <div className="workspace-nav-group" key={title} role="group" aria-label={title}>
              {items.map(renderLink)}
            </div>
          ))}
          {admin && <div className="workspace-nav-group">{renderLink(admin)}</div>}
        </nav>

        <nav className="workspace-nav-settings" aria-label={t("nav.settings")}>
          {[configuration, ...history].map(renderLink)}
        </nav>

        <div className="mementos-account" title={t("nav.account")}>
          <div className="mementos-avatar" aria-hidden="true">{me.name.trim().slice(0, 1).toUpperCase()}</div>
          <div className="mementos-account-details">
            <strong>{me.name}</strong>
            <span>{roleLabel[me.role]}</span>
          </div>
          <button
            className="mementos-logout"
            type="button"
            aria-label={t("nav.logout")}
            title={t("nav.logout")}
            onClick={async () => {
              try {
                await signOut();
                await refresh();
                navigate("/login", { replace: true });
              } catch (error) {
                catchError(error, toast);
              }
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <section className="main main-content mwr-shell">
        <header className="top">
          <button
            className="btn ghost menu-btn"
            aria-label={t("nav.menu")}
            onClick={() => setDrawerOpen((value) => !value)}
          >
            {t("nav.menu")}
          </button>
          <div className="top-brand-tools" aria-label={t("nav.brand")}>
            <BrandSwitcher />
            {isCeoEquivalent(me) && <BrandCreateButton />}
          </div>
          <div className="top-search">
            <input
              className="search"
              placeholder={t("nav.search")}
              aria-label={t("nav.search")}
              maxLength={120}
              value={q}
              onChange={(event) => onSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") onSearch("");
              }}
            />
            {searchState !== "idle" && (
              <div className="card search-hits" aria-label={t("nav.search")}>
                {searchState === "loading" && <p role="status">{t("toast.loading")}</p>}
                {searchState === "error" && <p role="alert">{t("nav.searchError")}</p>}
                {searchState === "ready" && hits.length === 0 && <p role="status">{t("nav.searchEmpty")}</p>}
                {hits.map((hit) => (
                  <button
                    key={hit.kind + hit.id}
                    className="btn ghost"
                    style={{ width: "100%", textAlign: "left" }}
                    onClick={() => {
                      onSearch("");
                      if (hit.kind === "brand") navigate(`/brands/${hit.id}`);
                      if (hit.kind === "project") navigate(`/projects?project=${hit.id}`);
                      if (hit.kind === "task") navigate(`/tasks?task=${hit.id}`);
                    }}
                  >
                    <WorkTypeIcon kind={hit.kind}/>{hit.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="top-actions">
            <LanguageSwitcher />
            <AppearanceSwitcher />
            {canDecideApprovals(me) && (
              <NavLink to="/approvals" className="top-icon" title={t("nav.approvals")} aria-label={t("nav.approvals")}>
                <ClipboardCheck size={18} strokeWidth={1.9} />
              </NavLink>
            )}
            <NavLink to="/notifications" className="top-icon notification-indicator" title={t("nav.notifications")} aria-label={unread ? `${t("nav.notifications")} (${unread})` : t("nav.notifications")}>
              <Bell size={18} strokeWidth={1.9} />
              {unread > 0 && <span className="notification-badge" aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
            </NavLink>
            <div className="who">
              <strong>{me.name}</strong>
              <div className="muted">{roleLabel[me.role]}</div>
            </div>
          </div>
        </header>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/brands" element={<BrandsPage />} />
          <Route path="/brands/:id" element={<BrandDetailPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:id" element={<ProjectDetailPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="/chats" element={<ChatsPage />} />
          <Route path="/files" element={<FilesPage />} />
          <Route path="/crm" element={<CrmPage />} />
          {dataBackend() === "supabase" && <>
            <Route path="/people" element={<PeoplePage />} />
            <Route path="/equipment" element={<EquipmentPage />} />
            <Route path="/attendance" element={<AttendancePage />} />
            <Route path="/kpi" element={<KpiPage />} />
          </>}
          <Route path="/finance" element={<FinancePage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          {dataBackend() === "supabase" && <Route path="/settings/trash" element={<MaterialTrashPage />} />}
          <Route path="/settings/audit" element={me.permissions.audit ? <AuditHistoryPage /> : <ForbiddenPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </section>

      {moreOpen && (
        <div id="mementos-more-sheet" className="more-sheet" role="dialog" aria-modal="true" aria-label={t("nav.moreMenu")}>
          <div className="more-sheet-handle" aria-hidden="true" />
          <nav className="more-sheet-nav" aria-label={t("nav.moreMenu")}>
            {morePrimary.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={`more-${item.path}`}
                  to={item.path}
                  end={item.end}
                  className={({ isActive }) => (isActive ? "active" : undefined)}
                  onClick={() => setMoreOpen(false)}
                >
                  <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>
      )}

      <nav className="bottom-navigation" aria-label={t("nav.menu")}>
        {bottomTabs.map((item) => {
          const Icon = item.icon;
          const active =
            item.path === "/"
              ? location.pathname === "/"
              : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
          return (
            <NavLink
              key={`bottom-${item.path}`}
              to={item.path}
              end={item.path === "/"}
              className={active ? "active" : undefined}
              aria-label={item.shortLabel || item.label}
            >
              <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
              <span>{item.shortLabel || item.label}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          className={moreOpen || moreActive ? "active" : undefined}
          aria-label={t("nav.more")}
          aria-expanded={moreOpen}
          aria-controls="mementos-more-sheet"
          onClick={() => setMoreOpen((open) => !open)}
        >
          <Ellipsis size={20} strokeWidth={1.9} aria-hidden="true" />
          <span>{t("nav.more")}</span>
        </button>
      </nav>
    </div>
  );
}

function ForbiddenPage() {
  const t = useT();
  return <div className="page"><p className="card" role="alert">{t("nav.forbidden")}</p></div>;
}

export function catchError(error: unknown, toast: (text: string, bad?: boolean) => void) {
  toast(error instanceof ApiError ? error.message : mn.toast.error, true);
}
