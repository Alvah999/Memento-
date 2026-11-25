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
  PanelLeft,
  PanelLeftClose,
  type LucideIcon,
} from "lucide-react";
import { ApiError, Me, api, roleLabel } from "./api";
import { fetchMe, prepareAuthTransport, signOut, subscribeAuth } from "./lib/auth";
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
import { Skeleton } from "./ui";

type NavItem = { path: string; label: string; icon: LucideIcon; end?: boolean; show?: (me: Me) => boolean };

/** Mandatory WORKSPACE sidebar — Tasks/Calendar/People/etc. stay as deep links only. */
const PRIMARY_NAV: NavItem[] = [
  { path: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { path: "/projects", label: "Projects", icon: FolderKanban },
  { path: "/files", label: "Materials", icon: Files },
  { path: "/chats", label: "Chats", icon: MessageSquare },
];

const MANAGEMENT_NAV: NavItem[] = [
  { path: "/crm", label: "CRM", icon: Contact, show: (me) => me.permissions.manage },
  { path: "/reports", label: "Reports", icon: FileBarChart2, show: (me) => !me.permissions.client },
  { path: "/settings", label: "Settings", icon: Settings },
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
  if (!ready) {
    return (
      <div className="boot-screen" role="status" aria-live="polite">
        <div className="mark">
          <i>M</i> MEMENTO OS
        </div>
        <Skeleton rows={3} />
        <span>Ачаалж байна…</span>
      </div>
    );
  }

  return (
    <Ctx.Provider value={value}>
      <BrandProvider authUserId={me?.id ?? null}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/portal/*" element={<Guard client><PortalPage /></Guard>} />
          <Route path="/*" element={<Guard><Shell /></Guard>} />
        </Routes>
        {note && (
          <div className={`toast ${note.bad ? "bad" : ""}`} role="status" aria-live="polite">
            {note.text}
          </div>
        )}
      </BrandProvider>
    </Ctx.Provider>
  );
}

function Guard({ children, client = false }: { children: ReactNode; client?: boolean }) {
  const { me } = useApp();
  if (!me) return <Navigate to="/login" replace />;
  // Client accounts stay in the Client Portal shell only.
  if (!client && me.permissions.client) return <Navigate to="/portal" replace />;
  // Portal route stays a separate interface; internal users may open it from the sidebar.
  return <>{children}</>;
}

const CHAT_SIDE_KEY = "memento.chat.sideHidden";

function Shell() {
  const { me, refresh } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; kind: string }[]>([]);
  const isChat = location.pathname === "/chats" || location.pathname.startsWith("/chats/");
  const [sideHidden, setSideHidden] = useState(() => {
    try {
      return localStorage.getItem(CHAT_SIDE_KEY) === "1";
    } catch {
      return true;
    }
  });
  const managementActive = MANAGEMENT_PATHS.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));
  // Collapsed by default; auto-open only while a Management child route is active.
  const [managementOpen, setManagementOpen] = useState(false);

  useEffect(() => {
    if (managementActive) setManagementOpen(true);
  }, [managementActive]);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isChat) return;
    try {
      localStorage.setItem(CHAT_SIDE_KEY, sideHidden ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [isChat, sideHidden]);

  if (!me) return null;

  const hideSide = isChat && sideHidden;

  const primary = PRIMARY_NAV;
  const management = MANAGEMENT_NAV.filter((item) => (item.show ? item.show(me) : true));
  const initials = me.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "M";

  async function onSearch(value: string) {
    setQ(value);
    if (value.trim().length < 2) {
      setHits([]);
      return;
    }
    const data = await api<{ projects: { id: string; name: string }[]; tasks: { id: string; name: string }[]; brands: { id: string; name: string }[] }>(
      `/search/?q=${encodeURIComponent(value)}`,
    );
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
    <div className={`shell${isChat ? " chat-mode" : ""}${hideSide ? " side-hidden" : ""}`}>
      {open ? <button type="button" className="side-backdrop" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}
      <aside
        id="app-side-nav"
        className={`side ${open ? "open" : ""}${hideSide ? " is-hidden" : ""}`}
        aria-label="Primary"
        aria-hidden={hideSide && !open}
      >
        <div className="side-brand">
          <div className="mark">
            <i>M</i> MEMENTO OS
          </div>
          <BrandSwitcher />
        </div>
        <nav>
          <div className="nav-section">WORKSPACE</div>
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
                Management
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
              Client Portal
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
          Гарах
        </button>
      </aside>
      <section className="main">
        <header className={`top${isChat ? " top-chat" : ""}`}>
          {isChat ? (
            <button
              type="button"
              className="btn ghost menu-btn chat-side-toggle"
              aria-expanded={!sideHidden}
              aria-controls="app-side-nav"
              title={sideHidden ? "Цэс нээх" : "Цэс нуух"}
              onClick={() => {
                const mobile = window.matchMedia("(max-width: 980px)").matches;
                if (mobile) {
                  setSideHidden(false);
                  setOpen((value) => !value);
                  return;
                }
                setSideHidden((value) => !value);
                setOpen(false);
              }}
            >
              {sideHidden ? <PanelLeft size={18} strokeWidth={1.9} aria-hidden="true" /> : <PanelLeftClose size={18} strokeWidth={1.9} aria-hidden="true" />}
              <span>{sideHidden ? "Цэс" : "Нуух"}</span>
            </button>
          ) : (
            <button className="btn ghost menu-btn" aria-expanded={open} aria-controls="app-side-nav" onClick={() => setOpen((value) => !value)}>
              Цэс
            </button>
          )}
          <div className="search-wrap">
            <input
              className="search"
              placeholder="Search brands, projects, tasks…"
              value={q}
              onChange={(event) => onSearch(event.target.value)}
              aria-label="Global search"
              aria-autocomplete="list"
            />
            {hits.length > 0 && (
              <div className="search-results" role="listbox">
                {hits.map((hit) => (
                  <button
                    key={hit.kind + hit.id}
                    type="button"
                    className="btn ghost"
                    role="option"
                    onClick={() => {
                      setHits([]);
                      setQ("");
                      if (hit.kind === "brand") navigate(`/brands/${hit.id}`);
                      if (hit.kind === "project") navigate(`/projects/${hit.id}`);
                      if (hit.kind === "task") navigate(`/tasks?task=${hit.id}`);
                    }}
                  >
                    <span className="hit-kind">{hit.kind}</span>
                    <span>{hit.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="top-actions">
            {me.permissions.approve && (
              <NavLink to="/approvals" className="top-icon" title="Approvals" aria-label="Approvals">
                <ClipboardCheck size={18} strokeWidth={1.9} />
              </NavLink>
            )}
            <NavLink to="/notifications" className="top-icon" title="Notifications" aria-label="Notifications">
              <Bell size={18} strokeWidth={1.9} />
            </NavLink>
            <div className="who-chip">
              <div className="avatar" aria-hidden="true">{initials}</div>
              <div className="who">
                <strong>{me.name}</strong>
                <div className="muted">{roleLabel[me.role]}</div>
              </div>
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
  toast(error instanceof ApiError ? error.message : "Алдаа гарлаа.", true);
}
