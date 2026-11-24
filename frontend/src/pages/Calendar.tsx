import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";
import { WorkloadMatrix } from "../components/WorkloadMatrix";
import { Field, Modal } from "../ui";

type Item = { kind: string; id: string; title: string; start: string; end: string; status?: string; project_id?: string | null };
type Project = { id: string; name: string; brand: { name: string } };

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
  const [view, setView] = useState<"calendar" | "workload">("calendar");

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
    const mondayIndex = (first.getDay() + 6) % 7;
    start.setDate(1 - mondayIndex);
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
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="muted">Asia/Ulaanbaatar · төсөл ба ажлын хугацаа эх өгөгдлөөс</p>
          <h1>{cursor.toLocaleDateString("mn-MN", { month: "long", year: "numeric" })}</h1>
        </div>
        <div className="toolbar">
          <button className={`btn ${view === "calendar" ? "" : "ghost"}`} onClick={() => setView("calendar")}>Calendar</button>
          <button className={`btn ${view === "workload" ? "" : "ghost"}`} onClick={() => setView("workload")}>Workload</button>
          {view === "calendar" && (
            <>
              <button className="btn ghost" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}>Өмнөх</button>
              <button className="btn ghost" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}>Дараах</button>
              <button className="btn copper" onClick={() => {
                setPickerProjects(projects.filter((row) => matches(row.brand.name)));
                setOpen(true);
              }}>Уулзалт</button>
            </>
          )}
        </div>
      </div>
      {view === "workload" ? (
        <section className="panel-surface">
          <p className="eyebrow">CAL · Workload & Overlap</p>
          <h2>Workload Matrix</h2>
          <p className="muted">Person × period · distinct project/task counts. Pink = conflict risk only.</p>
          <WorkloadMatrix />
        </section>
      ) : (
      <div className="cal">
        {["Да", "Мя", "Лх", "Пү", "Ба", "Бя", "Ня"].map((day) => <strong key={day}>{day}</strong>)}
        {cells.map((cell) => (
          <div key={cell.key} className="day" style={{ opacity: cell.inMonth ? 1 : 0.45 }}>
            <b>{cell.date.getDate()}</b>
            {holidays.find((holiday) => holiday.date === cell.key) && <div className="muted">{holidays.find((holiday) => holiday.date === cell.key)?.name}</div>}
            <ul>{cell.items.map((item) => <li key={item.kind + item.id}>{item.title}</li>)}</ul>
          </div>
        ))}
      </div>
      )}
      {open && (
        <Modal title="Уулзалт" onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label="Нэр"><input name="title" required /></Field>
            <Field label="Төсөл"><select name="project_id"><option value="">Байхгүй</option>{pickerProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></Field>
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
