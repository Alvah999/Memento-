import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  FolderKanban,
  Files,
  MessageSquare,
  Users,
  Contact,
  FileBarChart2,
  Settings,
  Globe2,
  ChevronDown,
  Bell,
  ClipboardCheck,
  CalendarDays,
  ListTodo,
  Tags,
  Gauge,
  type LucideIcon,
} from "lucide-react";
import { ApiError, Me } from "./api";
import { fetchMe, prepareAuthTransport, signOut, subscribeAuth } from "./lib/auth";
import { globalSearch } from "./lib/data";
import { mn, roleLabel } from "./lib/mn";
import { BrandProvider, BrandSwitcher } from "./brand";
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

type NavItem = { path: string; label: string; icon: LucideIcon; end?: boolean; show?: (me: Me) => boolean };

/** Primary sidebar. Finance stays reachable at /finance but is not listed. */
const PRIMARY_NAV: NavItem[] = [
  { path: "/", label: mn.nav.dashboard, icon: LayoutDashboard, end: true },
  { path: "/brands", label: mn.nav.brand, icon: Tags },
  { path: "/projects", label: mn.nav.projects, icon: FolderKanban },
  { path: "/tasks", label: mn.nav.tasks, icon: ListTodo },
  { path: "/files", label: mn.nav.materials, icon: Files },
  { path: "/chats", label: mn.nav.chat, icon: MessageSquare },
  { path: "/calendar", label: mn.nav.calendar, icon: CalendarDays },
];

const MANAGEMENT_NAV: NavItem[] = [
  { path: "/crm", label: mn.nav.crm, show: (me) => me.permissions.manage, icon: Contact },
  { path: "/people", label: mn.nav.workload, icon: Gauge },
  { path: "/reports", label: mn.nav.reports, icon: FileBarChart2 },
  { path: "/settings", label: mn.nav.settings, icon: Settings },
];

const MANAGEMENT_PATHS = MANAGEMENT_NAV.map((item) => item.path);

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
    prepareAuthTransport()
      .catch(() => undefined)
      .finally(() => {
        refresh().finally(() => setReady(true));
      });
    return subscribeAuth(() => {
      void refresh();
    });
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
  if (!me) return <Navigate to="/login" replace />;
  if (!client && me.permissions.client) return <Navigate to="/portal" replace />;
  return <>{children}</>;
}

function Shell() {
  const { me, refresh } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; kind: string }[]>([]);
  const managementActive = MANAGEMENT_PATHS.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));
  const [managementOpen, setManagementOpen] = useState(false);

  useEffect(() => {
    if (managementActive) setManagementOpen(true);
  }, [managementActive]);

  if (!me) return null;

  const primary = PRIMARY_NAV;
  const management = MANAGEMENT_NAV.filter((item) => (item.show ? item.show(me) : true));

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
        onClick={() => setOpen(false)}
      >
        <span className="nav-label">
          <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
          {item.label}
        </span>
      </NavLink>
    );
  }

  return (
    <div className="shell">
      <aside className={`side ${open ? "open" : ""}`} aria-label="Цэс">
        <div className="side-brand">
          <div className="mark">
            <i>M</i> MEMENTO
          </div>
          <BrandSwitcher />
        </div>
        <nav>
          <div className="nav-section">{mn.nav.workspace}</div>
          {primary.map(renderLink)}
          <div className={`nav-group ${managementOpen ? "open" : ""}`}>
            <button
              type="button"
              className={`nav-group-toggle ${managementActive ? "active" : ""}`}
              aria-expanded={managementOpen}
              onClick={() => setManagementOpen((value) => !value)}
            >
              <span className="nav-label">
                <Users size={16} strokeWidth={1.9} aria-hidden="true" />
                {mn.nav.management}
              </span>
              <ChevronDown className="nav-chevron" size={14} strokeWidth={2} aria-hidden="true" />
            </button>
            <div className="nav-group-panel" aria-hidden={!managementOpen}>
              {management.map(renderLink)}
            </div>
          </div>
          <NavLink
            to="/portal"
            className={({ isActive }) => `portal-link${isActive ? " active" : ""}`}
            onClick={() => setOpen(false)}
          >
            <span className="nav-label">
              <Globe2 size={16} strokeWidth={1.9} aria-hidden="true" />
              {mn.nav.portal}
            </span>
          </NavLink>
          <div className="nav-divider" aria-hidden="true" />
        </nav>
        <button
          className="btn ghost logout-btn"
          onClick={async () => {
            await signOut();
            await refresh();
            navigate("/login");
          }}
        >
          {mn.nav.logout}
        </button>
      </aside>
      <section className="main">
        <header className="top">
          <button className="btn ghost menu-btn" aria-label={mn.nav.menu} onClick={() => setOpen((value) => !value)}>
            {mn.nav.menu}
          </button>
          <div style={{ position: "relative", flex: 1 }}>
            <input
              className="search"
              placeholder={mn.nav.search}
              aria-label={mn.nav.search}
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
            {me.permissions.approve && (
              <NavLink to="/approvals" className="top-icon" title={mn.nav.approvals} aria-label={mn.nav.approvals}>
                <ClipboardCheck size={18} strokeWidth={1.9} />
              </NavLink>
            )}
            <NavLink to="/notifications" className="top-icon" title={mn.nav.notifications} aria-label={mn.nav.notifications}>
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
