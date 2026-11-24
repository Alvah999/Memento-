import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";
import { WorkloadBoard } from "../components/WorkloadBoard";
import { PortfolioTimeline } from "../components/PortfolioTimeline";
import { Field, Modal } from "../ui";

type Item = {
  kind: string;
  id: string;
  title: string;
  start: string;
  end: string;
  status?: string;
  project_id?: string | null;
  project_name?: string;
  color?: string;
};
type Project = { id: string; name: string; brand: { name: string } };
type View = "calendar" | "timeline" | "workload";
type Scale = "day" | "month" | "year";

const WEEKDAYS = ["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"];

function iso(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function overlapsDay(item: Item, key: string) {
  return item.start.slice(0, 10) <= key && item.end.slice(0, 10) >= key;
}

function overlapsRange(item: Item, start: string, end: string) {
  return item.start.slice(0, 10) <= end && item.end.slice(0, 10) >= start;
}

type ProjectChip = { id: string; name: string };

function projectsForItems(items: Item[]): ProjectChip[] {
  const map = new Map<string, string>();
  for (const item of items) {
    if (item.kind === "project") map.set(item.id, item.title);
    else if (item.kind === "task" && item.project_id) map.set(item.project_id, item.project_name || item.title);
    else if (item.kind === "event" && item.project_id && item.project_name) map.set(item.project_id, item.project_name);
  }
  return [...map.entries()].map(([id, name]) => ({ id, name }));
}

export function CalendarPage() {
  const { toast } = useApp();
  const { matches, isAll } = useBrand();
  const [items, setItems] = useState<Item[]>([]);
  const [holidays, setHolidays] = useState<{ date: string; name: string }[]>([]);
  const [cursor, setCursor] = useState(() => new Date());
  const [scale, setScale] = useState<Scale>("month");
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [pickerProjects, setPickerProjects] = useState<Project[]>([]);
  const [view, setView] = useState<View>("calendar");
  const [selected, setSelected] = useState<{ projectId: string; name: string; start: string; end: string } | null>(null);

  useEffect(() => {
    api<{ items: Item[]; holidays: { date: string; name: string }[] }>("/calendar/").then((data) => {
      setItems(data.items);
      setHolidays(data.holidays);
    });
    api<{ results: Project[] }>("/projects/").then((data) => setProjects(data.results));
  }, []);

  const scopedItems = useMemo(() => {
    if (isAll) return items;
    const brandProjects = projects.filter((row) => matches(row.brand.name));
    const projectIds = new Set(brandProjects.map((row) => row.id));
    const nameById = new Map(brandProjects.map((row) => [row.id, row.name]));
    return items
      .map((item) => (item.kind === "task" && item.project_id ? { ...item, project_name: item.project_name || nameById.get(item.project_id) } : item))
      .filter((item) => {
        if (item.kind === "project") return projectIds.has(item.id);
        if (item.kind === "task") return !!item.project_id && projectIds.has(item.project_id);
        if (item.kind === "event") return !item.project_id || projectIds.has(item.project_id);
        return false;
      });
  }, [items, projects, matches, isAll]);

  const monthCells = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const first = new Date(year, month, 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      const key = iso(date);
      const dayItems = scopedItems.filter((item) => overlapsDay(item, key));
      return { date, key, inMonth: date.getMonth() === month, projects: projectsForItems(dayItems), holiday: holidays.find((row) => row.date === key)?.name };
    });
  }, [cursor, scopedItems, holidays]);

  const dayKey = iso(cursor);
  const dayProjects = useMemo(() => projectsForItems(scopedItems.filter((item) => overlapsDay(item, dayKey))), [scopedItems, dayKey]);

  const yearMonths = useMemo(() => {
    const year = cursor.getFullYear();
    return Array.from({ length: 12 }, (_, month) => {
      const start = iso(new Date(year, month, 1));
      const end = iso(new Date(year, month + 1, 0));
      const monthItems = scopedItems.filter((item) => overlapsRange(item, start, end));
      return { month, start, end, label: new Date(year, month, 1).toLocaleString("mn-MN", { month: "long" }), projects: projectsForItems(monthItems) };
    });
  }, [cursor, scopedItems]);

  const selectedTasks = useMemo(() => {
    if (!selected) return [];
    return scopedItems.filter(
      (item) =>
        item.kind === "task" &&
        item.project_id === selected.projectId &&
        overlapsRange(item, selected.start, selected.end),
    );
  }, [selected, scopedItems]);

  function shift(direction: -1 | 1) {
    if (scale === "day") setCursor(new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + direction));
    else if (scale === "year") setCursor(new Date(cursor.getFullYear() + direction, 0, 1));
    else setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + direction, 1));
  }

  function openProject(project: ProjectChip, start: string, end: string) {
    setSelected({ projectId: project.id, name: project.name, start, end });
  }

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
      toast("Хадгаллаа.");
      const data = await api<{ items: Item[]; holidays: { date: string; name: string }[] }>("/calendar/");
      setItems(data.items);
      setHolidays(data.holidays);
    } catch (error) {
      catchError(error, toast);
    }
  }

  return (
    <div className={`page calendar-page ${view === "calendar" ? "calendar-focus" : ""}`}>
      <div className="page-head calendar-head">
        <h1>Хуанли</h1>
        <div className="toolbar">
          <div className="segmented" role="tablist" aria-label="Харагдац">
            <button type="button" className={`btn ${view === "calendar" ? "active" : "ghost"}`} onClick={() => setView("calendar")}>Хуанли</button>
            <button type="button" className={`btn ${view === "timeline" ? "active" : "ghost"}`} onClick={() => setView("timeline")}>Хуваарь</button>
            <button type="button" className={`btn ${view === "workload" ? "active" : "ghost"}`} onClick={() => setView("workload")}>Ачаалал</button>
          </div>
          {view === "calendar" && (
            <>
              <div className="segmented" role="group" aria-label="Хэмжээ">
                {(["day", "month", "year"] as Scale[]).map((value) => (
                  <button key={value} type="button" className={`btn ${scale === value ? "active" : "ghost"}`} onClick={() => setScale(value)}>
                    {value === "day" ? "Өдөр" : value === "month" ? "Сар" : "Жил"}
                  </button>
                ))}
              </div>
              <button type="button" className="btn ghost" onClick={() => shift(-1)}>←</button>
              <button type="button" className="btn ghost" onClick={() => setCursor(new Date())}>Өнөөдөр</button>
              <button type="button" className="btn ghost" onClick={() => shift(1)}>→</button>
              <strong className="cal-period">
                {scale === "day" && `${cursor.getFullYear()}.${String(cursor.getMonth() + 1).padStart(2, "0")}.${String(cursor.getDate()).padStart(2, "0")}`}
                {scale === "month" && `${cursor.getFullYear()}.${String(cursor.getMonth() + 1).padStart(2, "0")}`}
                {scale === "year" && `${cursor.getFullYear()}`}
              </strong>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPickerProjects(projects.filter((row) => matches(row.brand.name)));
                  setOpen(true);
                }}
              >
                + Нэмэх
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
              + Нэмэх
            </button>
          )}
        </div>
      </div>

      {view === "timeline" && <PortfolioTimeline />}
      {view === "workload" && <WorkloadBoard />}

      {view === "calendar" && (
        <div className={`cal-shell ${selected ? "with-detail" : ""}`}>
          <div className="cal-main">
            {scale === "day" && (
              <div className="cal-day">
                {dayProjects.length === 0 && <div className="empty">Төсөл алга</div>}
                {dayProjects.map((project) => (
                  <button key={project.id} type="button" className="cal-project-row" onClick={() => openProject(project, dayKey, dayKey)}>
                    {project.name}
                  </button>
                ))}
              </div>
            )}

            {scale === "month" && (
              <div className="cal cal-large">
                {WEEKDAYS.map((day) => (
                  <strong key={day} className="muted cal-weekday">{day}</strong>
                ))}
                {monthCells.map((cell) => (
                  <div key={cell.key} className={`day ${cell.inMonth ? "" : "out"}`}>
                    <div className="day-top">
                      <b>{cell.date.getDate()}</b>
                      {cell.holiday && <span className="muted day-holiday">{cell.holiday}</span>}
                    </div>
                    <ul>
                      {cell.projects.map((project) => (
                        <li key={project.id}>
                          <button type="button" className="cal-project" onClick={() => openProject(project, cell.key, cell.key)}>
                            {project.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {scale === "year" && (
              <div className="cal-year">
                {yearMonths.map((month) => (
                  <section key={month.month} className="cal-year-month">
                    <header>
                      <strong>{cursor.getFullYear()}.{String(month.month + 1).padStart(2, "0")}</strong>
                      <button type="button" className="btn ghost" onClick={() => { setCursor(new Date(cursor.getFullYear(), month.month, 1)); setScale("month"); }}>
                        Сар
                      </button>
                    </header>
                    <ul>
                      {month.projects.slice(0, 8).map((project) => (
                        <li key={project.id}>
                          <button type="button" className="cal-project" onClick={() => openProject(project, month.start, month.end)}>
                            {project.name}
                          </button>
                        </li>
                      ))}
                      {month.projects.length > 8 && <li className="muted">+{month.projects.length - 8}</li>}
                      {month.projects.length === 0 && <li className="muted">—</li>}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>

          {selected && (
            <aside className="cal-detail" aria-label="Төслийн ажил">
              <div className="page-head" style={{ alignItems: "flex-start" }}>
                <div>
                  <h2 style={{ fontSize: 18 }}>{selected.name}</h2>
                </div>
                <button type="button" className="btn ghost" onClick={() => setSelected(null)}>Хаах</button>
              </div>
              <div className="cal-task-list">
                {selectedTasks.map((task) => (
                  <Link key={task.id} className="cal-task" to={`/tasks?task=${task.id}`}>
                    <strong>{task.title}</strong>
                    <span className="muted">{task.start.slice(0, 10)} → {task.end.slice(0, 10)}</span>
                  </Link>
                ))}
                {selectedTasks.length === 0 && <div className="empty">Ажил алга</div>}
              </div>
              <Link className="btn" to={`/projects/${selected.projectId}`}>Төсөл</Link>
            </aside>
          )}
        </div>
      )}

      {open && (
        <Modal title="Нэмэх" onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label="Гарчиг"><input name="title" required /></Field>
            <Field label="Төсөл">
              <select name="project_id">
                <option value="">—</option>
                {pickerProjects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Өдөр"><input name="day" type="date" required /></Field>
            <Field label="Эхлэх"><input name="start" type="time" required defaultValue="10:00" /></Field>
            <Field label="Дуусах"><input name="end" type="time" required defaultValue="11:00" /></Field>
            <button className="btn" type="submit">Хадгалах</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
