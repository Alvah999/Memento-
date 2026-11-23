import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ApiError, Me, api, ensureCsrf, roleLabel } from "./api";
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
    try {
      setMe(await api<Me>("/auth/me/"));
    } catch {
      setMe(null);
    }
  }

  useEffect(() => {
    ensureCsrf().finally(() => {
      refresh().finally(() => setReady(true));
    });
  }, []);

  const toast = (text: string, bad?: boolean) => {
    setNote({ text, bad });
    window.setTimeout(() => setNote(null), 3200);
  };

  const value = useMemo(() => ({ me, refresh, toast }), [me]);
  if (!ready) return <div className="page">Ачаалж байна…</div>;

  return (
    <Ctx.Provider value={value}>
      <BrandProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/portal/*" element={<Guard client><PortalPage /></Guard>} />
          <Route path="/*" element={<Guard><Shell /></Guard>} />
        </Routes>
        {note && <div className={`toast ${note.bad ? "bad" : ""}`}>{note.text}</div>}
      </BrandProvider>
    </Ctx.Provider>
  );
}

function Guard({ children, client = false }: { children: ReactNode; client?: boolean }) {
  const { me } = useApp();
  if (!me) return <Navigate to="/login" replace />;
  if (client && !me.permissions.client) return <Navigate to="/" replace />;
  if (!client && me.permissions.client) return <Navigate to="/portal" replace />;
  return <>{children}</>;
}

function Shell() {
  const { me, refresh } = useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; kind: string }[]>([]);
  if (!me) return null;
  const items = [
    ["/", "Хяналт"],
    ["/brands", "Брэнд"],
    ["/projects", "Төсөл"],
    ["/tasks", "Ажил"],
    ["/calendar", "Календарь"],
    ["/approvals", "Баталгаажуулалт"],
    ["/chats", "Чат"],
    ["/files", "Материал"],
    ["/crm", "CRM"],
    ["/people", "Ажилтан"],
    ["/finance", "Санхүү"],
    ["/reports", "Тайлан"],
    ["/notifications", "Мэдэгдэл"],
    ["/settings", "Тохиргоо"],
  ].filter(([path]) => {
    if (path === "/finance" || path === "/reports") return me.permissions.finance;
    if (path === "/approvals") return me.permissions.approve;
    if (path === "/crm") return me.permissions.manage;
    return true;
  });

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

  return (
    <div className="shell">
      <aside className={`side ${open ? "open" : ""}`}>
        <div className="side-brand">
          <div className="mark">
            <i>M</i> MEMENTO OS
          </div>
          <BrandSwitcher />
        </div>
        <nav>
          {items.map(([path, label]) => (
            <NavLink key={path} to={path} end={path === "/"} className={({ isActive }) => (isActive ? "active" : "")} onClick={() => setOpen(false)}>
              {label}
            </NavLink>
          ))}
        </nav>
        <button
          className="btn ghost"
          onClick={async () => {
            await api("/auth/logout/", { method: "POST" });
            await refresh();
            navigate("/login");
          }}
        >
          Гарах
        </button>
      </aside>
      <section className="main">
        <header className="top">
          <button className="btn ghost menu-btn" onClick={() => setOpen((value) => !value)}>
            Цэс
          </button>
          <div style={{ position: "relative", flex: 1 }}>
            <input className="search" placeholder="Брэнд, төсөл, ажил хайх" value={q} onChange={(event) => onSearch(event.target.value)} />
            {hits.length > 0 && (
              <div className="card" style={{ position: "absolute", top: 48, width: "min(420px, 70vw)", zIndex: 6 }}>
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
          <div className="who">
            <div>
              <strong>{me.name}</strong>
              <div className="muted">{roleLabel[me.role]}</div>
            </div>
            <div className="avatar">{me.first_name.slice(0, 1)}</div>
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
