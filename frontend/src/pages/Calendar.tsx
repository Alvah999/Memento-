import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";
import { WorkloadMatrix } from "../components/WorkloadMatrix";
import { PortfolioTimeline } from "../components/PortfolioTimeline";
import { OverlapExplorer } from "../components/OverlapExplorer";
import { Field, Modal } from "../ui";

type Item = { kind: string; id: string; title: string; start: string; end: string; status?: string; project_id?: string | null };
type Project = { id: string; name: string; brand: { name: string } };
type View = "calendar" | "timeline" | "workload" | "overlap";

const VIEW_META: Record<View, { crumb: string; title: string; subtitle?: string }> = {
  calendar: { crumb: "Projects / Tasks / Events", title: "Calendar" },
  timeline: { crumb: "Calendar / Portfolio timeline", title: "All work at a glance", subtitle: "Project schedule across brands · progress and at-risk bars" },
  workload: { crumb: "Calendar / People workload", title: "Who is working on how many projects?", subtitle: "Unique active projects per person" },
  overlap: { crumb: "Calendar / Overlap explorer", title: "Projects + tasks overlap", subtitle: "See simultaneous assignments, due dates and workload pressure" },
};

export function CalendarPage() {
  const { toast } = useApp();
  const { matches, isAll } = useBrand();
  const [items, setItems] = useState<Item[]>([]);
  const [holidays, setHolidays] = useState<{ date: string; name: string }[]>([]);
  const [cursor, setCursor] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [pickerProjects, setPickerProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<{ id: string; project: { brand: string } }[]>([]);
  const [view, setView] = useState<View>("calendar");

  useEffect(() => {
    api<{ items: Item[]; holidays: { date: string; name: string }[] }>("/calendar/").then((data) => {
      setItems(data.items);
      setHolidays(data.holidays);
    });
    api<{ results: Project[] }>("/projects/").then((data) => setProjects(data.results));
    api<{ results: { id: string; project: { brand: string } }[] }>("/tasks/").then((data) => setTasks(data.results));
  }, []);

  const scopedItems = useMemo(() => {
    if (isAll) return items;
    const brandProjects = projects.filter((row) => matches(row.brand.name));
    const projectIds = new Set(brandProjects.map((row) => row.id));
    const taskIds = new Set(tasks.filter((row) => matches(row.project.brand)).map((row) => row.id));
    return items.filter((item) => {
      if (item.kind === "project") return projectIds.has(item.id);
      if (item.kind === "task") return taskIds.has(item.id);
      if (item.kind === "event") return !item.project_id || projectIds.has(item.project_id);
      return false;
    });
  }, [items, projects, tasks, matches, isAll]);

  const cells = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const first = new Date(year, month, 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      return { date, key, inMonth: date.getMonth() === month, items: scopedItems.filter((item) => item.start.slice(0, 10) <= key && item.end.slice(0, 10) >= key).slice(0, 3) };
    });
  }, [cursor, scopedItems]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/calendar/events/", {
        method: "POST",
        body: {
          title: form.get("title"),
          project_id: form.get("project_id") || null,
          starts_at: `${form.get("day")}T${form.get("start")}:00`,
          ends_at: `${form.get("day")}T${form.get("end")}:00`,
        },
      });
      setOpen(false);
      toast("Уулзалт нэмэгдлээ.");
      const data = await api<{ items: Item[] }>("/calendar/");
      setItems(data.items);
    } catch (error) {
      catchError(error, toast);
    }
  }

  const meta = VIEW_META[view];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="lede">{meta.crumb}</p>
          <h1>{meta.title}</h1>
          {view === "calendar" ? (
            <p className="muted" style={{ marginTop: 6, fontWeight: 700, color: "var(--ink)", fontSize: 14 }}>
              {cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            </p>
          ) : (
            meta.subtitle && <p className="muted">{meta.subtitle}</p>
          )}
        </div>
        <div className="toolbar">
          <div className="segmented" role="tablist" aria-label="Calendar views">
            <button type="button" className={`btn ${view === "calendar" ? "active" : "ghost"}`} onClick={() => setView("calendar")}>Month</button>
            <button type="button" className={`btn ${view === "timeline" ? "active" : "ghost"}`} onClick={() => setView("timeline")}>Timeline</button>
            <button type="button" className={`btn ${view === "workload" ? "active" : "ghost"}`} onClick={() => setView("workload")}>Workload</button>
            <button type="button" className={`btn ${view === "overlap" ? "active" : "ghost"}`} onClick={() => setView("overlap")}>Overlap</button>
          </div>
          {view === "calendar" && (
            <>
              <button type="button" className="btn ghost" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}>←</button>
              <button type="button" className="btn ghost" onClick={() => setCursor(new Date())}>Today</button>
              <button type="button" className="btn ghost" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}>→</button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPickerProjects(projects.filter((row) => matches(row.brand.name)));
                  setOpen(true);
                }}
              >
                + New event
              </button>
            </>
          )}
          {view === "timeline" && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPickerProjects(projects.filter((row) => matches(row.brand.name)));
                setOpen(true);
              }}
            >
              + Add schedule
            </button>
          )}
        </div>
      </div>

      {view === "timeline" && <PortfolioTimeline />}
      {view === "workload" && (
        <section className="panel-surface">
          <WorkloadMatrix />
          <p className="muted" style={{ marginTop: 12 }}>Daily count = distinct active projects assigned to the employee on that date</p>
          <p className="muted">Month / Year tabs aggregate distinct projects per employee in selected period, not summed daily counts.</p>
        </section>
      )}
      {view === "overlap" && <OverlapExplorer />}
      {view === "calendar" && (
        <>
          <div className="cal">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <strong key={day} className="muted">{day}</strong>
            ))}
            {cells.map((cell) => (
              <div key={cell.key} className="day" style={{ opacity: cell.inMonth ? 1 : 0.45 }}>
                <b>{cell.date.getDate()}</b>
                {holidays.find((holiday) => holiday.date === cell.key) && (
                  <div className="muted">{holidays.find((holiday) => holiday.date === cell.key)?.name}</div>
                )}
                <ul>
                  {cell.items.map((item) => (
                    <li key={item.kind + item.id} className={`kind-${item.kind}`}>{item.title}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="cal-legend" aria-label="Legend">
            <span><i style={{ background: "var(--chip-project)" }} /> Project</span>
            <span><i style={{ background: "var(--chip-task)" }} /> Task</span>
            <span><i style={{ background: "var(--chip-meeting)" }} /> Meeting</span>
            <span><i style={{ background: "var(--chip-approval)" }} /> Approval</span>
          </div>
        </>
      )}

      {open && (
        <Modal title="Schedule" onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label="Title"><input name="title" required /></Field>
            <Field label="Project">
              <select name="project_id">
                <option value="">None</option>
                {pickerProjects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Day"><input name="day" type="date" required /></Field>
            <Field label="Start"><input name="start" type="time" required defaultValue="10:00" /></Field>
            <Field label="End"><input name="end" type="time" required defaultValue="11:00" /></Field>
            <button className="btn" type="submit">Save</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
