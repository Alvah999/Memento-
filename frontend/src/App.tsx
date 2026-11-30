import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  ClipboardCheck,
  ContactRound,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Bell,
  Users,
  type LucideIcon,
} from "lucide-react";
import { ApiError, Me } from "./api";
import {
  armPasswordRecoveryFromUrl,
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
import { NotificationsPage } from "./pages/Notifications";
import { PortalPage } from "./pages/Portal";
import { CrmPage } from "./pages/Crm";

type NavItem = { path: string; label: string; icon: LucideIcon; end?: boolean };

type NavDef = {
  path: string;
  labelKey: string;
  icon: LucideIcon;
  end?: boolean;
  /** When set, item is shown only if the predicate returns true. */
  visible?: (me: Me) => boolean;
};

function isInternal(me: Me) {
  return !me.permissions.client;
}

function canManage(me: Me) {
  return me.permissions.manage || me.role === "super_admin" || me.role === "ceo";
}

/**
 * MEMENTOS OS primary sidebar. Finance stays off the sidebar (route still exists).
 * Visibility follows existing permission flags + roles — RLS remains authoritative.
 */
const PRIMARY_NAV_DEFS: NavDef[] = [
  { path: "/", labelKey: "nav.dashboard", icon: LayoutDashboard, end: true },
  { path: "/projects", labelKey: "nav.projects", icon: Briefcase },
  { path: "/files", labelKey: "nav.materials", icon: FolderOpen },
  { path: "/chats", labelKey: "nav.chats", icon: MessageSquare },
  { path: "/calendar", labelKey: "nav.calendar", icon: CalendarDays },
  { path: "/people", labelKey: "nav.people", icon: Users, visible: isInternal },
  { path: "/brands", labelKey: "nav.management", icon: Building2, visible: canManage },
  { path: "/crm", labelKey: "nav.crm", icon: ContactRound, visible: canManage },
  {
    path: "/reports",
    labelKey: "nav.reports",
    icon: BarChart3,
    visible: (me) => canManage(me) || me.permissions.audit,
  },
  { path: "/settings", labelKey: "nav.settings", icon: Settings },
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
    // Arm recovery gate from reset deep link before any fetchMe / BrandProvider load.
    armPasswordRecoveryFromUrl();
    // Subscribe before transport warm-up so PASSWORD_RECOVERY is not missed.
    const unsub = subscribeAuth(() => {
      void refresh();
    });
    prepareAuthTransport()
      .catch(() => undefined)
      .finally(() => {
        refresh().finally(() => setReady(true));
      });
    return unsub;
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
          <Route path="/*" element={<Guard><Shell /></Guard>} />
        </Routes>
        {note && <div className={`toast ${note.bad ? "bad" : ""}`} role="status">{note.text}</div>}
      </BrandProvider>
    </Ctx.Provider>
  );
}

function Guard({ children, client = false }: { children: ReactNode; client?: boolean }) {
  const { me } = useApp();
  // Recovery JWT must finish password change on /login before entering the shell.
  if (isPasswordRecoveryPending()) return <Navigate to="/login" replace />;
  if (!me) return <Navigate to="/login" replace />;
  if (!client && me.permissions.client) return <Navigate to="/portal" replace />;
  return <>{children}</>;
}

function Shell() {
  const { me, refresh } = useApp();
  const t = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; kind: string }[]>([]);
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

  if (!me) return null;

  const primary: NavItem[] = PRIMARY_NAV_DEFS.filter((item) => !item.visible || item.visible(me)).map(
    (item) => ({
      path: item.path,
      label: t(item.labelKey),
      icon: item.icon,
      end: item.end,
    }),
  );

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
        title={collapsed ? item.label : undefined}
        onClick={() => setOpen(false)}
      >
        <span className="nav-label">
          <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
          <span className="nav-text">{item.label}</span>
        </span>
      </NavLink>
    );
  }

  return (
    <div className={`shell${collapsed ? " is-collapsed" : ""}`}>
      <aside className={`side ${open ? "open" : ""}`} aria-label={t("nav.menu")}>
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
              <span className="mementos-word">MEMENTOS OS</span>
            </NavLink>
            <button
              className="mementos-collapse"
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
        <nav aria-label={t("nav.menu")}>
          {primary.map(renderLink)}
        </nav>
        <div className="mementos-account" title={t("nav.account")}>
          <div className="mementos-avatar" aria-hidden="true">{me.name.trim().slice(0, 1).toUpperCase()}</div>
          <div className="mementos-account-details"><strong>{me.name}</strong><span>{roleLabel[me.role]}</span></div>
          <button
            className="mementos-logout" type="button" aria-label={t("nav.logout")}
            title={t("nav.logout")}
            onClick={async () => { await signOut(); await refresh(); navigate("/login"); }}
          ><LogOut size={17} /></button>
        </div>
      </aside>
      <section className="main">
        <header className="top">
          <button className="btn ghost menu-btn" aria-label={t("nav.menu")} onClick={() => setOpen((value) => !value)}>
            {t("nav.menu")}
          </button>
          <div style={{ position: "relative", flex: 1 }}>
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
            {me.permissions.approve && (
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
    </div>
  );
}

export function catchError(error: unknown, toast: (text: string, bad?: boolean) => void) {
  toast(error instanceof ApiError ? error.message : mn.toast.error, true);
}
