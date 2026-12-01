import { FormEvent, useEffect, useMemo, useState } from "react";
import { useBrand } from "../brand";
import {
  createCalendarEvent,
  getCalendarFeed,
  listProjects,
  listTasks,
  type ProjectListRow,
  type TaskListRow,
} from "../lib/data";
import { mn, monthYearLabel, weekdaysShort } from "../lib/mn";
import { catchError, useApp } from "../App";
import { canUpdateCalendar } from "../lib/authz";
import { WorkloadMatrix } from "../components/WorkloadMatrix";
import { Field, Modal } from "../ui";

type Item = { kind: string; id: string; title: string; start: string; end: string; status?: string; project_id?: string | null };
type Project = { id: string; name: string; brand: { name: string } };

export function CalendarPage() {
  const { me, toast } = useApp();
  const { matches, isAll } = useBrand();
  const [items, setItems] = useState<Item[]>([]);
  const [holidays, setHolidays] = useState<{ date: string; name: string }[]>([]);
  const [cursor, setCursor] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [pickerProjects, setPickerProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<{ id: string; project: { brand: string } }[]>([]);
  const [view, setView] = useState<"month" | "week" | "day" | "workload">("month");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  useEffect(() => {
    getCalendarFeed()
      .then((data) => {
        setItems(data.items);
        setHolidays(data.holidays);
      })
      .catch((error) => catchError(error, toast));
    listProjects()
      .then((rows: ProjectListRow[]) =>
        setProjects(rows.map((row) => ({ id: row.id, name: row.name, brand: { name: row.brand.name } }))),
      )
      .catch((error) => catchError(error, toast));
    listTasks()
      .then((rows: TaskListRow[]) =>
        setTasks(rows.map((row) => ({ id: row.id, project: { brand: row.project.brand } }))),
      )
      .catch((error) => catchError(error, toast));
  }, [toast]);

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
      await createCalendarEvent({
        title: String(form.get("title") || ""),
        projectId: String(form.get("project_id") || "") || null,
        startsAt: `${form.get("day")}T${form.get("start")}:00`,
        endsAt: `${form.get("day")}T${form.get("end")}:00`,
      });
      setOpen(false);
      toast(mn.toast.saved);
      const data = await getCalendarFeed();
      setItems(data.items);
    } catch (error) { catchError(error, toast); }
  }

  function dateKey(date: Date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }
  function focusDate() {
    return selectedDay ? new Date(selectedDay + "T12:00:00") : cursor;
  }
  function navigateBy(days: number) {
    const base = focusDate();
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
    setCursor(next);
    setSelectedDay(dateKey(next));
  }
  function navigateMonth(delta: number) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
    setCursor(next);
    setSelectedDay(null);
  }

  const focusKey = dateKey(focusDate());
  const dayItems = useMemo(
    () => scopedItems.filter((item) => item.start.slice(0, 10) <= focusKey && item.end.slice(0, 10) >= focusKey),
    [scopedItems, focusKey],
  );
  const weekCells = useMemo(() => {
    const base = focusDate();
    const start = new Date(base);
    start.setDate(base.getDate() - base.getDay());
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      const key = dateKey(date);
      return {
        date,
        key,
        items: scopedItems.filter((item) => item.start.slice(0, 10) <= key && item.end.slice(0, 10) >= key),
      };
    });
  }, [cursor, selectedDay, scopedItems]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{view === "workload" ? mn.nav.workload : mn.nav.calendar}</h1>
          {view !== "workload" && (
            <p className="muted">{monthYearLabel(cursor)}</p>
          )}
        </div>
        <div className="toolbar">
          <div className="segmented">
            <button className={`btn ${view === "month" ? "active" : "ghost"}`} onClick={() => setView("month")}>Сар</button>
            <button className={`btn ${view === "week" ? "active" : "ghost"}`} onClick={() => setView("week")}>Долоо хоног</button>
            <button className={`btn ${view === "day" ? "active" : "ghost"}`} onClick={() => setView("day")}>Өдөр</button>
            <button className={`btn ${view === "workload" ? "active" : "ghost"}`} onClick={() => setView("workload")}>{mn.nav.workload}</button>
          </div>
          {view !== "workload" && (
            <>
              <button className="btn ghost" aria-label="Өмнөх" onClick={() => {
                if (view === "day") navigateBy(-1);
                else if (view === "week") navigateBy(-7);
                else navigateMonth(-1);
              }}>←</button>
              <button className="btn ghost" onClick={() => { setCursor(new Date()); setSelectedDay(null); }}>Өнөөдөр</button>
              <button className="btn ghost" aria-label="Дараах" onClick={() => {
                if (view === "day") navigateBy(1);
                else if (view === "week") navigateBy(7);
                else navigateMonth(1);
              }}>→</button>
              {canUpdateCalendar(me) && (
                <button className="btn" onClick={() => {
                  setPickerProjects(projects.filter((row) => matches(row.brand.name)));
                  setOpen(true);
                }}>+ Үйл явдал</button>
              )}
            </>
          )}
        </div>
      </div>
      {view === "workload" ? (
        <section className="panel-surface">
          <WorkloadMatrix />
        </section>
      ) : view === "day" ? (
        <section className="card">
          <h2>{focusKey}</h2>
          {dayItems.length === 0 ? <p className="empty">Энэ өдөр бичлэг алга.</p> : (
            <ul className="mementos-widget-list">
              {dayItems.map((item) => (
                <li key={item.kind + item.id} className={`kind-${item.kind}`}>
                  <strong>{item.title}</strong>
                  <span>{item.start.slice(11, 16) || "—"} · {item.kind}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : view === "week" ? (
        <div className="mementos-week-grid">
          {weekCells.map((cell) => (
            <button
              key={cell.key}
              type="button"
              className={`mementos-week-day${selectedDay === cell.key ? " is-selected" : ""}`}
              onClick={() => { setSelectedDay(cell.key); setView("day"); setCursor(cell.date); }}
            >
              <strong>{weekdaysShort[cell.date.getDay()]} · {cell.date.getDate()}</strong>
              <ul>{cell.items.slice(0, 4).map((item) => <li key={item.kind + item.id} title={item.title}>{item.title}</li>)}</ul>
              {cell.items.length === 0 && <span className="muted">Хоосон</span>}
            </button>
          ))}
        </div>
      ) : (
      <>
      <div className="cal">
        {weekdaysShort.map((day) => <strong key={day} className="muted">{day}</strong>)}
        {cells.map((cell) => (
          <button
            key={cell.key}
            type="button"
            className="day"
            style={{ opacity: cell.inMonth ? 1 : 0.45, textAlign: "left" }}
            onClick={() => { setSelectedDay(cell.key); setCursor(cell.date); setView("day"); }}
          >
            <b>{cell.date.getDate()}</b>
            {holidays.find((holiday) => holiday.date === cell.key) && <div className="muted">{holidays.find((holiday) => holiday.date === cell.key)?.name}</div>}
            <ul>{cell.items.map((item) => <li key={item.kind + item.id} className={`kind-${item.kind}`} title={item.title}>{item.title}</li>)}</ul>
          </button>
        ))}
      </div>
      <div className="cal-legend" aria-label="Тайлбар">
        <span><i style={{ background: "var(--chip-project)" }} /> {mn.nav.projects}</span>
        <span><i style={{ background: "var(--chip-task)" }} /> {mn.nav.tasks}</span>
        <span><i style={{ background: "var(--chip-meeting)" }} /> Үйл явдал</span>
        <span><i style={{ background: "var(--chip-approval)" }} /> {mn.nav.approvals}</span>
      </div>
      </>
      )}
      {open && (
        <Modal title="+ Үйл явдал" onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label={mn.field.title}><input name="title" required /></Field>
            <Field label={mn.field.project}>
              <select name="project_id">
                <option value="">—</option>
                {pickerProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.date}><input name="day" type="date" required /></Field>
            <Field label={mn.field.start}><input name="start" type="time" required defaultValue="10:00" /></Field>
            <Field label={mn.field.due}><input name="end" type="time" required defaultValue="11:00" /></Field>
            <button className="btn" type="submit">{mn.action.save}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
