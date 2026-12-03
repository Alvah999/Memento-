import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CalendarDays, Columns3, GanttChart, List, Search } from "lucide-react";
import { mnt } from "../api";
import { useBrand } from "../brand";
import {
  addProjectMember,
  createProject,
  getProjectDetail,
  getWorkload,
  listBrands,
  listDirectoryPeople,
  listProjects,
  runProjectAction,
} from "../lib/data";
import { conflictKind, mn, payLabel, projectStatus } from "../lib/mn";
import { useT } from "../lib/i18n";
import { catchError, useApp } from "../App";
import { canApproveProject, canCreateProject, canManage, canUpdateSchedule } from "../lib/authz";
import { Field, Modal, Status } from "../ui";

type Project = {
  id: string;
  name: string;
  status: string;
  priority: string;
  archived: boolean;
  start_date: string;
  due_date: string;
  progress: number;
  description?: string;
  limited?: boolean;
  brand: { id: string; name: string; color: string };
  manager: { name: string; id: string };
  finance: null | { contract_amount: string; received: string; receivable: string; expense: string; profit: string; payment_status: string };
  members?: { id: string; name: string; project_role: string }[];
  tasks?: { id: string; title: string; status: string; due_date: string; assignee: { name: string } }[];
};

type ProjectView = "list" | "kanban" | "timeline" | "calendar";
type DetailTab = "overview" | "tasks" | "timeline" | "materials" | "members" | "approvals" | "activity" | "chat";

const VIEW_KEY = "mementos.projects.view";
const KANBAN_COLUMNS = ["planned", "in_progress", "done"] as const;

function savedView(): ProjectView {
  try {
    const value = localStorage.getItem(VIEW_KEY);
    if (value === "gallery") return "list";
    if (value === "list" || value === "kanban" || value === "timeline" || value === "calendar") return value;
  } catch {
    /* Private session. */
  }
  return "list";
}

function dayMs(value: string) {
  return new Date(`${value}T12:00:00`).getTime();
}

function timelineRange(rows: Project[]) {
  if (!rows.length) {
    const now = Date.now();
    return { min: now, max: now + 86400000 * 30 };
  }
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    if (row.start_date) min = Math.min(min, dayMs(row.start_date));
    if (row.due_date) max = Math.max(max, dayMs(row.due_date));
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    const now = Date.now();
    return { min: now, max: now + 86400000 * 30 };
  }
  return { min, max };
}

function barStyle(row: Project, min: number, max: number) {
  const start = row.start_date ? dayMs(row.start_date) : min;
  const end = row.due_date ? dayMs(row.due_date) : start + 86400000;
  const span = Math.max(max - min, 86400000);
  const left = Math.max(0, ((start - min) / span) * 100);
  const width = Math.max(4, ((Math.max(end, start + 86400000) - start) / span) * 100);
  return { left: `${left}%`, width: `${Math.min(100 - left, width)}%` };
}

function ProjectCalendarView({ rows }: { rows: Project[] }) {
  const [cursor, setCursor] = useState(() => new Date());
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const first = new Date(year, month, 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const items = rows.filter((row) => {
      const a = row.start_date || row.due_date;
      const b = row.due_date || row.start_date;
      if (!a || !b) return false;
      return a <= key && b >= key;
    }).slice(0, 3);
    return { date, key, inMonth: date.getMonth() === month, items };
  });

  return (
    <div className="project-calendar">
      <div className="project-calendar-toolbar">
        <button type="button" className="btn ghost" aria-label="Өмнөх сар" onClick={() => setCursor(new Date(year, month - 1, 1))}>←</button>
        <strong className="date-one-line">{year}.{String(month + 1).padStart(2, "0")}</strong>
        <button type="button" className="btn ghost" aria-label="Дараах сар" onClick={() => setCursor(new Date(year, month + 1, 1))}>→</button>
      </div>
      <div className="cal project-cal-grid">
        {["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"].map((day) => (
          <strong key={day} className="muted">{day}</strong>
        ))}
        {cells.map((cell) => (
          <div key={cell.key} className="day" style={{ opacity: cell.inMonth ? 1 : 0.45 }}>
            <b>{cell.date.getDate()}</b>
            <ul>
              {cell.items.map((row) => (
                <li key={row.id} title={row.name}>
                  <Link to={`/projects/${row.id}`}>{row.name}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProjectsPage() {
  const { me, toast } = useApp();
  const t = useT();
  const { matches, brand, isAll } = useBrand();
  const [rows, setRows] = useState<Project[]>([]);
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [conflicts, setConflicts] = useState<{ kind: string; left: { title: string }; right: { title: string } }[]>([]);
  const [view, setView] = useState<ProjectView>(savedView);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showArchived, setShowArchived] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    setLoadError("");
    try {
      setRows((await listProjects()) as Project[]);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Төслүүдийг ачаалж чадсангүй.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);
  useEffect(() => {
    const now = new Date();
    const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    getWorkload({ granularity: "month", anchor, brand: isAll ? null : brand })
      .then((data) => {
        const conflicts = (data.conflicts as { kind: string; left: { title: string }; right: { title: string } }[] | undefined) || [];
        setConflicts(conflicts.filter((row) => row.kind === "project_concurrency").slice(0, 5));
      })
      .catch(() => undefined);
  }, [brand, isAll]);

  function changeView(next: ProjectView) {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* Private session. */ }
  }

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (!matches(row.brand.name)) return false;
      if (!showArchived && row.archived) return false;
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (!needle) return true;
      return [row.name, row.brand.name, row.manager?.name || ""].join(" ").toLowerCase().includes(needle);
    });
  }, [rows, matches, query, statusFilter, showArchived]);

  const range = useMemo(() => timelineRange(visible), [visible]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const member_ids = form.getAll("member_ids").map(String);
    try {
      await createProject({
        brand_id: String(form.get("brand_id") || ""),
        name: String(form.get("name") || ""),
        primary_manager_id: String(form.get("primary_manager_id") || ""),
        member_ids,
        start_date: String(form.get("start_date") || ""),
        due_date: String(form.get("due_date") || ""),
        contract_amount: String(form.get("contract_amount") || "") || null,
        description: String(form.get("description") || ""),
      });
      setOpen(false);
      toast(mn.toast.saved);
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("nav.projects")}</h1>
        <div className="mementos-page-actions">
          <div className="mementos-view-toggle" role="group" aria-label="Харах хэлбэр">
            {([
              ["list", List, "Жагсаалт"],
              ["kanban", Columns3, "Канбан"],
              ["timeline", GanttChart, "Гантт"],
              ["calendar", CalendarDays, "Календарь"],
            ] as const).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                className={view === id ? "active" : undefined}
                title={label}
                aria-label={label}
                aria-pressed={view === id}
                onClick={() => changeView(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="view-label">{label}</span>
              </button>
            ))}
          </div>
          <div className="mementos-secondary-actions">
            <Link to="/brands" className="btn ghost">Брэндүүд</Link>
          </div>
          {canCreateProject(me) && (
            <button
              className="btn copper"
              onClick={async () => {
                const listed = await listBrands();
                setBrands(listed.filter((row) => matches(row.name)));
                setPeople(await listDirectoryPeople());
                setOpen(true);
              }}
            >
              {mn.action.addProject}
            </button>
          )}
        </div>
      </div>

      <div className="mementos-materials-toolbar" style={{ marginBottom: 14 }}>
        <label className="mementos-search-field">
          <Search size={16} aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Төсөл, брэнд, менежер хайх"
            aria-label="Төсөл хайх"
          />
        </label>
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Төлөв шүүх">
          <option value="all">Бүх төлөв</option>
          {Object.entries(projectStatus).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <label className="mementos-check">
          <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
          Архивласан
        </label>
      </div>

      {conflicts.length > 0 && (
        <div className="conflict-banner" role="status">
          {conflicts.map((row, index) => (
            <p key={index}>{row.left.title} ↔ {row.right.title} · {conflictKind[row.kind] || row.kind}</p>
          ))}
        </div>
      )}

      {loading && <div className="card" role="status">{mn.toast.loading}</div>}
      {loadError && <div className="card" role="alert">{loadError}</div>}
      {!loading && !loadError && visible.length === 0 && (
        <div className="card empty">{mn.empty.projects}</div>
      )}

      {!loading && !loadError && visible.length > 0 && view === "list" && (
        <>
          <div className="card table-wrap table-scroll project-list-table">
            <table className="table" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th>{mn.nav.projects}</th>
                  <th>{mn.nav.brand}</th>
                  <th>Төлөв</th>
                  <th className="col-date">Хугацаа</th>
                  <th className="col-pct">{mn.label.progress}</th>
                  <th>{mn.field.manager}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link to={`/projects/${row.id}`} title={row.name} className="truncate-1" style={{ display: "inline-block", maxWidth: "28ch" }}>
                        {row.name}
                      </Link>
                      {row.archived ? ` · ${mn.label.archived}` : ""}
                    </td>
                    <td className="truncate-1" title={row.brand.name}>{row.brand.name}</td>
                    <td className="priority-one-line"><Status value={row.status} map={projectStatus} /></td>
                    <td className="col-date date-one-line">{row.start_date} – {row.due_date}</td>
                    <td className="col-pct pct-one-line">{row.progress}%</td>
                    <td className="truncate-1" title={row.manager.name}>{row.manager.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mementos-project-gallery project-grid project-list-cards">
            {visible.map((row) => (
              <Link key={row.id} to={`/projects/${row.id}`} className="mementos-project-card project-card" title={row.name}>
                <div className="mementos-project-card-head project-card-header">
                  <span className="muted secondary-text" title={row.brand.name}>{row.brand.name}</span>
                  <Status value={row.status} map={projectStatus} />
                </div>
                <strong className="project-title" title={row.name}>{row.name}</strong>
                <p className="muted date-one-line">{row.start_date} – {row.due_date}</p>
                <div className="mementos-progress-track" aria-hidden="true">
                  <span style={{ width: `${Math.max(0, Math.min(100, row.progress))}%` }} />
                </div>
                <div className="mementos-project-card-meta">
                  <span className="secondary-text" title={row.manager.name}>{row.manager.name}</span>
                  <span className="pct-one-line">{row.progress}%</span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      {!loading && !loadError && visible.length > 0 && view === "kanban" && (
        <div className="mementos-project-kanban">
          {KANBAN_COLUMNS.map((status) => {
            const column = visible.filter((row) => row.status === status);
            return (
              <section key={status} className="mementos-project-column">
                <header>
                  <strong>{projectStatus[status]}</strong>
                  <span className="muted">{column.length}</span>
                </header>
                <div className="mementos-project-column-body">
                  {column.map((row) => (
                    <Link key={row.id} to={`/projects/${row.id}`} className="mementos-project-card compact" title={row.name}>
                      <strong title={row.name}>{row.name}</strong>
                      <p className="muted" title={row.brand.name}>{row.brand.name}</p>
                      <p className="muted date-one-line">{row.due_date} · {row.progress}%</p>
                    </Link>
                  ))}
                  {column.length === 0 && <p className="muted empty">Хоосон</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {!loading && !loadError && visible.length > 0 && view === "timeline" && (
        <div className="card mementos-project-timeline">
          {visible.map((row) => (
            <div key={row.id} className="mementos-timeline-row">
              <div className="mementos-timeline-label">
                <Link to={`/projects/${row.id}`} title={row.name}>{row.name}</Link>
                <span className="muted date-one-line">{row.start_date} → {row.due_date}</span>
              </div>
              <div className="mementos-timeline-track" aria-hidden="true">
                <span className="mementos-timeline-bar" style={barStyle(row, range.min, range.max)}>
                  {row.progress}%
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && !loadError && visible.length > 0 && view === "calendar" && (
        <ProjectCalendarView rows={visible} />
      )}

      {open && (
        <Modal title={mn.action.addProject} onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label={mn.field.brand}>
              <select name="brand_id" required>
                {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.name}><input name="name" required /></Field>
            <Field label={mn.field.manager}>
              <select name="primary_manager_id" required>
                {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.start}><input name="start_date" type="date" required /></Field>
            <Field label={mn.field.due}><input name="due_date" type="date" required /></Field>
            <details>
              <summary>Нэмэлт мэдээлэл</summary>
              <div className="mementos-extra-fields">
                <Field label={mn.label.members}>
                  <div className="checks">
                    {people.map((person) => (
                      <label key={person.id}><input type="checkbox" name="member_ids" value={person.id} /> {person.name}</label>
                    ))}
                  </div>
                </Field>
                <Field label={mn.label.contract}><input name="contract_amount" type="number" min="1" /></Field>
                <Field label={mn.field.description}><textarea name="description" /></Field>
              </div>
            </details>
            <button className="btn" type="submit">{mn.action.save}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function ProjectDetailPage() {
  const { id } = useParams();
  const { me, toast } = useApp();
  const [project, setProject] = useState<Project | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [loadError, setLoadError] = useState("");

  async function load() {
    setLoadError("");
    try {
      setProject((await getProjectDetail(String(id))) as Project);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Төслийг ачаалж чадсангүй.");
      setProject(null);
    }
  }

  useEffect(() => {
    if (canManage(me)) listDirectoryPeople().then(setPeople);
  }, [me]);
  useEffect(() => { load(); }, [id]);

  if (loadError) return <div className="page" role="alert">{loadError}</div>;
  if (!project) return <div className="page" role="status">{mn.toast.loading}</div>;

  async function act(action: "start" | "complete" | "archive") {
    if (!project) return;
    try {
      await runProjectAction(project.id, action);
      toast(mn.toast.saved);
      load();
    } catch (error) { catchError(error, toast); }
  }

  const tabs: { id: DetailTab; label: string }[] = [
    { id: "overview", label: "Тойм" },
    { id: "tasks", label: mn.nav.tasks },
    { id: "timeline", label: "Цаг хугацаа" },
    { id: "materials", label: mn.nav.materials },
    { id: "members", label: mn.label.members },
    { id: "approvals", label: "Зөвшөөрөл" },
    { id: "activity", label: "Үйл ажиллагаа" },
    { id: "chat", label: mn.nav.chat },
  ];

  const reviewTasks = (project.tasks || []).filter((task) => task.status === "in_review" || task.status === "revision");
  const range = timelineRange([project]);

  return (
    <div className="page">
      <div className="mementos-project-links">
        <Link to="/projects">{mn.action.back} · {mn.nav.projects}</Link>
        <Link to={`/files?projectId=${encodeURIComponent(project.id)}&project=${encodeURIComponent(project.name)}`}>{mn.nav.materials}</Link>
        <Link to="/chats">{mn.nav.chat}</Link>
        <Link to="/approvals">Зөвшөөрөл</Link>
      </div>
      <div className="page-head">
        <div>
          <p className="muted">{project.brand.name}</p>
          <h1>{project.name}</h1>
        </div>
        <Status value={project.status} map={projectStatus} />
      </div>

      <div className="mementos-detail-tabs" role="tablist" aria-label="Төслийн хэсгүүд">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            className={tab === entry.id ? "active" : undefined}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {project.limited ? <div className="card">Гишүүнд нээлттэй.</div> : (
        <>
          {tab === "overview" && (
            <>
              <section className="kpis">
                <article className="card kpi"><span className="muted">{mn.label.progress}</span><b>{project.progress}%</b></article>
                <article className="card kpi"><span className="muted">{mn.field.start}</span><b style={{ fontSize: 18 }}>{project.start_date}</b><span className="muted">{project.due_date}</span></article>
                {project.finance && <article className="card kpi"><span className="muted">{mn.label.receivable}</span><b style={{ fontSize: 28 }}>{mnt(project.finance.receivable)}</b><span className="muted">{payLabel[project.finance.payment_status]}</span></article>}
                {project.finance && <article className="card kpi"><span className="muted">{mn.label.profit}</span><b style={{ fontSize: 28 }}>{mnt(project.finance.profit)}</b><span className="muted">{mnt(project.finance.expense)}</span></article>}
              </section>
              <article className="card">
                <h2>Тойм</h2>
                <p>{project.description || "Тайлбар байхгүй."}</p>
                <div className="toolbar" style={{ marginTop: 12 }}>
                  {canUpdateSchedule(me) && project.status === "planned" && <button className="btn" onClick={() => act("start")}>{mn.action.start}</button>}
                  {(canUpdateSchedule(me) || canApproveProject(me)) && project.status === "in_progress" && <button className="btn pine" onClick={() => act("complete")}>{mn.action.complete}</button>}
                  {me?.role === "super_admin" || me?.role === "ceo" ? <button className="btn ghost" onClick={() => act("archive")}>{mn.action.archive}</button> : null}
                </div>
              </article>
            </>
          )}

          {tab === "tasks" && (
            <article className="card">
              <h2>{mn.nav.tasks}</h2>
              <table>
                <tbody>
                  {(project.tasks || []).map((task) => (
                    <tr key={task.id}>
                      <td><Link to={`/tasks?task=${task.id}`}>{task.title}</Link></td>
                      <td><Status value={task.status} /></td>
                      <td>{task.assignee.name}</td>
                      <td>{task.due_date}</td>
                    </tr>
                  ))}
                  {(project.tasks || []).length === 0 && (
                    <tr><td className="empty" colSpan={4}>{mn.empty.tasks}</td></tr>
                  )}
                </tbody>
              </table>
            </article>
          )}

          {tab === "timeline" && (
            <article className="card mementos-project-timeline">
              <div className="mementos-timeline-row">
                <div className="mementos-timeline-label">
                  <strong>{project.name}</strong>
                  <span className="muted">{project.start_date} → {project.due_date}</span>
                </div>
                <div className="mementos-timeline-track" aria-hidden="true">
                  <span className="mementos-timeline-bar" style={barStyle(project, range.min, range.max)}>
                    {project.progress}%
                  </span>
                </div>
              </div>
              <ul className="mementos-timeline-tasks">
                {(project.tasks || []).filter((task) => task.due_date).map((task) => (
                  <li key={task.id}>
                    <Link to={`/tasks?task=${task.id}`}>{task.title}</Link>
                    <span className="muted">{task.due_date}</span>
                  </li>
                ))}
              </ul>
            </article>
          )}

          {tab === "materials" && (
            <article className="card">
              <h2>{mn.nav.materials}</h2>
              <p className="muted">Энэ төслийн материалуудыг хадгалах, үзэх, байршуулах.</p>
              <Link className="btn" to={`/files?projectId=${encodeURIComponent(project.id)}&project=${encodeURIComponent(project.name)}`}>
                Материал нээх
              </Link>
            </article>
          )}

          {tab === "members" && (
            <article className="card">
              <h2>{mn.label.members}</h2>
              {(project.members || []).map((member) => <p key={member.id}>{member.name}</p>)}
              {(project.members || []).length === 0 && <p className="muted">Гишүүн байхгүй.</p>}
              {canManage(me) && people.some((person) => !(project.members || []).some((member) => member.id === person.id)) && (
                <form className="composer" onSubmit={async (event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  try {
                    await addProjectMember(project.id, String(form.get("user_id") || ""));
                    toast(mn.toast.saved);
                    load();
                  } catch (error) { catchError(error, toast); }
                }}>
                  <select name="user_id" required>
                    {people.filter((person) => !(project.members || []).some((member) => member.id === person.id)).map((person) => (
                      <option key={person.id} value={person.id}>{person.name}</option>
                    ))}
                  </select>
                  <button className="btn" type="submit">+</button>
                </form>
              )}
            </article>
          )}

          {tab === "approvals" && (
            <article className="card">
              <h2>Зөвшөөрөл</h2>
              {reviewTasks.length === 0 ? (
                <p className="muted">Хяналт хүлээж буй даалгавар байхгүй.</p>
              ) : (
                <ul>
                  {reviewTasks.map((task) => (
                    <li key={task.id}>
                      <Link to={`/tasks?task=${task.id}`}>{task.title}</Link>
                      {" · "}
                      <Status value={task.status} />
                    </li>
                  ))}
                </ul>
              )}
              <Link className="btn ghost" to="/approvals" style={{ marginTop: 12 }}>Бүх зөвшөөрөл</Link>
            </article>
          )}

          {tab === "activity" && (
            <article className="card">
              <h2>Үйл ажиллагаа</h2>
              <ul className="mementos-activity-list">
                <li><span className="muted">Төлөв</span> {projectStatus[project.status] || project.status}</li>
                <li><span className="muted">Явц</span> {project.progress}%</li>
                <li><span className="muted">Хугацаа</span> {project.start_date} – {project.due_date}</li>
                <li><span className="muted">Менежер</span> {project.manager.name}</li>
                <li><span className="muted">Даалгавар</span> {(project.tasks || []).length}</li>
              </ul>
            </article>
          )}

          {tab === "chat" && (
            <article className="card">
              <h2>{mn.nav.chat}</h2>
              <p className="muted">Төсөлтэй холбоотой яриаг чат модульд үргэлжлүүлнэ.</p>
              <Link className="btn" to="/chats">Чат нээх</Link>
            </article>
          )}
        </>
      )}
    </div>
  );
}
