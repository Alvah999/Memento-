import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { MfaGateModal } from "./components/MfaGateModal";
import { dataBackend } from "./lib/supabase/client";
import {
  ensureSessionMfa,
  MfaSessionPendingError,
  supabaseMfaPrepareGate,
  supabaseMfaVerifyChallenge,
  supabaseMfaVerifyEnroll,
  type MfaGateNeed,
} from "./lib/supabase/mfa";
import { registerSessionMfaElevator } from "./lib/supabase/mfaAssurance";
import {
  Briefcase,
  Building2,
  ChevronDown,
  ClipboardCheck,
  FileBarChart2,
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
import { globalSearch } from "./lib/data";
import { mn, roleLabel } from "./lib/mn";
import { useT } from "./lib/i18n";
import { BrandProvider, BrandSwitcher, BrandCreateButton } from "./brand";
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
import { FinancePage } from "./pages/Finance";
import { ReportsPage } from "./pages/Reports";
import { SettingsPage } from "./pages/Settings";
import { AdminConsole } from "./pages/admin/AdminConsole";
import { NotificationsPage } from "./pages/Notifications";
import { PortalPage } from "./pages/Portal";
import { canDecideApprovals, canManage, canSeeReports, isInternal } from "./lib/authz";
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

/** Workspace primaries — Materials stay inside projects, not the sidebar. */

const WORKSPACE_NAV: NavDef[] = [
  { path: "/", labelKey: "nav.dashboard", shortLabelKey: "nav.home", icon: LayoutDashboard, end: true },
  { path: "/projects", labelKey: "nav.projects", shortLabelKey: "nav.projectsShort", icon: Briefcase },
  { path: "/chats", labelKey: "nav.chats", shortLabelKey: "nav.chat", icon: MessageSquare },
];

/** Management section — collapsible, permission-aware. */
const MANAGEMENT_NAV: NavDef[] = [
  {
    path: "/admin/overview",
    labelKey: "nav.adminControl",
    icon: Shield,
    visible: (me) => me.role === "super_admin",
  },
  {
    path: "/people",
    labelKey: "nav.teamMembers",
    icon: Users,
    visible: (me) => canManage(me) || isInternal(me),
  },
  {
    path: "/reports",
    labelKey: "nav.reports",
    icon: FileBarChart2,
    visible: (me) => canSeeReports(me),
  },
  {
    path: "/settings",
    labelKey: "nav.settings",
    icon: SettingsIcon,
  },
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

  async function refresh() {
    setMe(await fetchMe());
  }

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
  }, []);

  const toast = (text: string, bad?: boolean) => {
    setNote({ text, bad });
    window.setTimeout(() => setNote(null), 3200);
  };

  const value = useMemo(() => ({ me, refresh, toast }), [me]);
  if (!ready) return <div className="page" role="status">{mn.toast.loading}</div>;

  return (
    <Ctx.Provider value={value}>
      <BrandProvider authUserId={me?.id ?? null}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/portal/*" element={<Guard client><PortalPage /></Guard>} />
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

function Guard({ children, client = false }: { children: ReactNode; client?: boolean }) {
  const { me, refresh, toast } = useApp();
  const t = useT();
  const [mfaGate, setMfaGate] = useState<Extract<MfaGateNeed, { kind: "enroll" | "challenge" }> | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  /** Block workspace until session AAL2 is confirmed — prevents aal1 race on first paint. */
  const [mfaReady, setMfaReady] = useState(() => dataBackend() !== "supabase");
  const elevatorsRef = useRef<{
    resolve: (() => void) | null;
    reject: ((error: unknown) => void) | null;
  }>({ resolve: null, reject: null });

  useEffect(() => {
    if (!me || dataBackend() !== "supabase") {
      setMfaGate(null);
      setMfaReady(true);
      registerSessionMfaElevator(null);
      return;
    }
    let cancelled = false;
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
        setMfaReady(true);
      });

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
  }, [me?.id, me?.role]);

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
    setMfaReady(false);
    await signOut().catch(() => undefined);
    await refresh().catch(() => undefined);
  }

  if (isPasswordRecoveryPending()) return <Navigate to="/login" replace />;
  if (!me) return <Navigate to="/login" replace />;
  if (!client && me.permissions.client) return <Navigate to="/portal" replace />;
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
  const { me, refresh } = useApp();
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return window.localStorage.getItem("mementos.sidebar.collapsed") === "1"; }
    catch { return false; }
  });
  const [mgmtOpen, setMgmtOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem("mementos.nav.management");
      if (saved === "0") return false;
      if (saved === "1") return true;
    } catch { /* Private session. */ }
    return false;
  });

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      try { window.localStorage.setItem("mementos.sidebar.collapsed", next ? "1" : "0"); }
      catch { /* Storage may be disabled. */ }
      return next;
    });
  }

  function toggleManagement() {
    setMgmtOpen((current) => {
      const next = !current;
      try { window.localStorage.setItem("mementos.nav.management", next ? "1" : "0"); }
      catch { /* Storage may be disabled. */ }
      return next;
    });
  }

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  if (!me) return null;

  const workspace = mapNav(WORKSPACE_NAV, me, t);
  const management = mapNav(MANAGEMENT_NAV, me, t);
  const mgmtActive = management.some((item) =>
    item.path === "/" ? location.pathname === "/" : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`),
  );
  const iconOnly = collapsed;

  async function onSearch(value: string) {
    setQ(value);
    if (value.trim().length < 2) {
      setHits([]);
      return;
    }
    const data = await globalSearch(value);
    setHits([
      ...data.brands.map((row) => ({ ...row, kind: "brand" })),
      ...data.projects.map((row) => ({ ...row, kind: "project" })),
      ...data.tasks.map((row) => ({ ...row, kind: "task" })),
    ]);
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

  const bottomItems: NavItem[] = [
    ...workspace,
    ...(management.length
      ? [{ path: management[0].path, label: t("nav.management"), shortLabel: t("nav.management"), icon: Building2 }]
      : []),
  ];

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
            {(me.role === "super_admin" || me.role === "ceo") && <BrandCreateButton />}
          </div>
        </div>

        <nav aria-label={t("nav.workspace")}>
          <p className="nav-section-label">{t("nav.workspace")}</p>
          {workspace.map((item) => renderLink(item))}
        </nav>

        {management.length > 0 && (
          <div className={`nav-group${mgmtOpen || mgmtActive ? " open" : ""}`}>
            <button
              type="button"
              className={`nav-group-toggle${mgmtActive ? " active" : ""}`}
              aria-expanded={mgmtOpen || mgmtActive}
              aria-label={t("nav.management")}
              onClick={toggleManagement}
              title={t("nav.management")}
            >
              <span className="nav-label">
                <Building2 size={16} strokeWidth={1.9} aria-hidden="true" />
                <span className="nav-text">{t("nav.management")}</span>
              </span>
              <ChevronDown size={16} className="nav-chevron" aria-hidden="true" />
            </button>
            {(mgmtOpen || mgmtActive) && (
              <div className="nav-group-panel" role="group" aria-label={t("nav.management")}>
                {management.map((item) => renderLink(item))}
              </div>
            )}
          </div>
        )}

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
              await signOut();
              await refresh();
              navigate("/login");
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <section className="main main-content">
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
            {(me.role === "super_admin" || me.role === "ceo") && <BrandCreateButton />}
          </div>
          <div className="top-search">
            <input
              className="search"
              placeholder={t("nav.search")}
              aria-label={t("nav.search")}
              value={q}
              onChange={(event) => onSearch(event.target.value)}
            />
            {hits.length > 0 && (
              <div className="card search-hits" role="listbox">
                {hits.map((hit) => (
                  <button
                    key={hit.kind + hit.id}
                    className="btn ghost"
                    style={{ width: "100%", textAlign: "left" }}
                    onClick={() => {
                      setHits([]);
                      setQ("");
                      if (hit.kind === "brand") navigate(`/brands/${hit.id}`);
                      if (hit.kind === "project") navigate(`/projects/${hit.id}`);
                      if (hit.kind === "task") navigate(`/tasks?task=${hit.id}`);
                    }}
                  >
                    {hit.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="top-actions">
            <LanguageSwitcher />
            <AppearanceSwitcher />
            {canDecideApprovals(me) && (
              <NavLink to="/approvals" className="top-icon" title={t("nav.admin")} aria-label={t("nav.admin")}>
                <ClipboardCheck size={18} strokeWidth={1.9} />
              </NavLink>
            )}
            <NavLink to="/notifications" className="top-icon" title={t("nav.notifications")} aria-label={t("nav.notifications")}>
              <Bell size={18} strokeWidth={1.9} />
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
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/finance" element={<FinancePage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </section>

      <nav className="bottom-navigation" aria-label={t("nav.menu")}>
        {bottomItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.path === "/"
              ? location.pathname === "/"
              : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
                || (item.label === t("nav.management") && mgmtActive);
          return (
            <NavLink
              key={`bottom-${item.path}`}
              to={item.path}
              end={item.path === "/"}
              className={active ? "active" : undefined}
              aria-label={item.label}
            >
              <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
              <span>{item.shortLabel || item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}

export function catchError(error: unknown, toast: (text: string, bad?: boolean) => void) {
  toast(error instanceof ApiError ? error.message : mn.toast.error, true);
}
