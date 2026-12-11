import { FormEvent, useEffect, useMemo, useState } from "react";
import { useBrand } from "../brand";
import {
  createCalendarEvent,
  deleteCalendarEvent,
  getCalendarFeed,
  listProjects,
  listTasks,
  patchTaskDates,
  updateCalendarEvent,
  updateProjectSchedule,
  type TaskListRow,
} from "../lib/data";
import { mn, monthYearLabel, weekdaysShort } from "../lib/mn";
import { catchError, useApp } from "../App";
import { canUpdateCalendar, canUpdateSchedule } from "../lib/authz";
import { WorkloadMatrix } from "../components/WorkloadMatrix";
import { parseRecurrenceForm, RecurrenceFields } from "../components/RecurrenceFields";
import { Field, Modal } from "../ui";
import { localWallToIso, toZonedDateTimeInput } from "../lib/timezone";
import { shiftDay } from "../components/TimelineRangeBar";

type Item = {
  kind: string;
  id: string;
  title: string;
  start: string;
  end: string;
  status?: string;
  project_id?: string | null;
  color?: string;
};
type Project = {
  id: string;
  name: string;
  brand: { name: string };
  start_date?: string | null;
  due_date?: string | null;
};

function calendarDay(item: Item, edge: "start" | "end") {
  return item.kind === "event" ? toZonedDateTimeInput(item[edge]).day : item[edge].slice(0, 10);
}

export function CalendarPage() {
  const { me, toast } = useApp();
  const { matches, isAll } = useBrand();
  const [items, setItems] = useState<Item[]>([]);
  const [holidays, setHolidays] = useState<{ date: string; name: string }[]>([]);
  const [cursor, setCursor] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<TaskListRow[]>([]);
  const [view, setView] = useState<"month" | "week" | "day" | "workload">("month");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [editScope, setEditScope] = useState<"this" | "future" | "all">("this");
  const [proposedDay, setProposedDay] = useState<string | null>(null);
  const [draggedItem, setDraggedItem] = useState<{ item: Item; day: string } | null>(null);
  const [dropDay, setDropDay] = useState<string | null>(null);
  const [assigneeFilter, setAssigneeFilter] = useState("");

  async function refresh() {
    const data = await getCalendarFeed();
    const [projects, tasks] = await Promise.all([data.projects ?? listProjects(), data.tasks ?? listTasks()]);
    setItems(data.items);
    setHolidays(data.holidays);
    setProjects(projects);
    setTasks(tasks);
  }

  useEffect(() => {
    refresh().catch((error) => catchError(error, toast));
  }, [toast]);

  const visibleProjects = useMemo(() => projects.filter((row) => matches(row.brand.name)), [projects, matches]);
  const scopedTasks = useMemo(
    () => tasks.filter((row) => matches(row.project.brand)
      && (!assigneeFilter || row.assignee.id === assigneeFilter)), // assignee.id optional in list rows
    [tasks, matches, assigneeFilter],
  );
  const assigneeOptions = useMemo(() => {
    const people = new Map<string, string>();
    for (const row of tasks) {
      if (row.assignee.id && matches(row.project.brand)) people.set(row.assignee.id, row.assignee.name);
    }
    return [...people].map(([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name));
  }, [tasks, matches]);
  const scopedItems = useMemo(() => {
    const taskIds = new Set(scopedTasks.map((row) => row.id));
    const projectIds = new Set(visibleProjects.map((row) => row.id));
    return items.filter((item) => {
      if (item.kind === "project") return isAll || projectIds.has(item.id);
      if (item.kind === "task") return taskIds.has(item.id);
      if (item.kind === "event") return isAll || !item.project_id || projectIds.has(item.project_id);
      return false;
    });
  }, [items, visibleProjects, scopedTasks, isAll]);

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
      return { date, key, inMonth: date.getMonth() === month, items: scopedItems.filter((item) => calendarDay(item, "start") <= key && calendarDay(item, "end") >= key) };
    });
  }, [cursor, scopedItems]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const day = String(form.get("day") || "");
      await createCalendarEvent({
        title: String(form.get("title") || ""),
        projectId: String(form.get("project_id") || "") || null,
        startsAt: localWallToIso(day, String(form.get("start") || "10:00")),
        endsAt: localWallToIso(day, String(form.get("end") || "11:00")),
        recurrence: parseRecurrenceForm(form),
      });
      setOpen(false);
      toast(mn.toast.saved);
      await refresh();
    } catch (error) { catchError(error, toast); }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    const day = String(form.get("day") || "");
    const start = String(form.get("start") || "");
    const end = String(form.get("end") || "");
    const endDay = String(form.get("end_day") || day);
    try {
      if (editing.kind === "event") {
        if (!canUpdateCalendar(me)) throw new Error("Энэ үйлдэлд эрхгүй.");
        const startsAt = localWallToIso(day, start || "10:00");
        const endsAt = localWallToIso(endDay, end || "11:00");
        if (endsAt <= startsAt) throw new Error("Эхлэх ба дуусах хугацаа буруу байна.");
        await updateCalendarEvent(editing.id, {
          title: String(form.get("title") || editing.title),
          projectId: String(form.get("project_id") || "") || null,
          startsAt,
          endsAt,
        });
      } else if (editing.kind === "project") {
        // Project date changes require project.schedule.update — calendar.update alone is not enough.
        if (!canUpdateSchedule(me)) throw new Error("Төслийн хуваарь засах эрхгүй.");
        const project = projects.find((row) => row.id === editing.id);
        await updateProjectSchedule(editing.id, day, endDay, editScope, {
          start: project?.start_date || null, due: project?.due_date || null,
        });
      } else if (editing.kind === "task" && canUpdateSchedule(me)) {
        const task = tasks.find((row) => row.id === editing.id);
        await patchTaskDates(editing.id, day, endDay, { start: task?.start_date || null, due: task?.due_date || null });
      } else {
        throw new Error("Энэ төрлийг энд засахгүй.");
      }
      setEditing(null);
      toast(mn.toast.saved);
      await refresh();
    } catch (error) { catchError(error, toast); }
  }

  async function removeEditing() {
    if (!editing || editing.kind !== "event") return;
    if (!canUpdateCalendar(me)) return;
    try {
      await deleteCalendarEvent(editing.id);
      setEditing(null);
      toast(mn.toast.saved);
      await refresh();
    } catch (error) { catchError(error, toast); }
  }

  function dayMs(value: string) {
    return new Date(`${value}T12:00:00`).getTime();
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

  function canSchedule(item: Item) {
    return item.kind === "event" ? canUpdateCalendar(me) : canUpdateSchedule(me) && item.status !== "done";
  }

  function openItem(item: Item, day: string | null = null) {
    if (!canSchedule(item)) return;
    setEditScope("this");
    setProposedDay(day);
    setEditing(item);
  }

  function dropOn(day: string) {
    if (!draggedItem) return;
    const offset = Math.round((dayMs(day) - dayMs(draggedItem.day)) / 86400000);
    openItem(draggedItem.item, shiftDay(calendarDay(draggedItem.item, "start"), offset));
    setDraggedItem(null);
    setDropDay(null);
  }

  function dragItem(item: Item, day: string) {
    return {
      draggable: canSchedule(item),
      onDragStart: (event: React.DragEvent) => {
        if (!canSchedule(item)) return;
        event.dataTransfer.setData("text/plain", item.id);
        setDraggedItem({ item, day });
      },
      onDragEnd: () => { setDraggedItem(null); setDropDay(null); },
    };
  }

  function dropTarget(day: string) {
    return {
      "data-calendar-day": day,
      onDragOver: (event: React.DragEvent) => {
        if (!draggedItem) return;
        event.preventDefault();
        setDropDay(day);
      },
      onDrop: (event: React.DragEvent) => { event.preventDefault(); dropOn(day); },
    };
  }

  const focusKey = dateKey(focusDate());
  const dayItems = useMemo(
    () => scopedItems.filter((item) => calendarDay(item, "start") <= focusKey && calendarDay(item, "end") >= focusKey),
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
        items: scopedItems.filter((item) => calendarDay(item, "start") <= key && calendarDay(item, "end") >= key),
      };
    });
  }, [cursor, selectedDay, scopedItems]);

  const editDefaults = editing ? toZonedDateTimeInput(editing.start) : null;
  const editEnd = editing ? toZonedDateTimeInput(editing.end) : null;
  const editDay = editing ? proposedDay || calendarDay(editing, "start") : null;
  const endDay = editing && editDay ? shiftDay(editDay, Math.max(0, Math.round(
    (dayMs(calendarDay(editing, "end")) - dayMs(calendarDay(editing, "start"))) / 86400000,
  ))) : null;
  const unscheduled = scopedTasks.filter((task) => !task.due_date && task.status !== "done");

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
              <select
                aria-label="Ажилтан"
                value={assigneeFilter}
                onChange={(event) => setAssigneeFilter(event.target.value)}
              >
                <option value="">Бүх ажилтан</option>
                {assigneeOptions.map((person) => (
                  <option key={person.id} value={person.id}>{person.name}</option>
                ))}
              </select>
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
                <button className="btn" onClick={() => setOpen(true)}>+ Үйл явдал</button>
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
        <section className={`card${dropDay === focusKey ? " schedule-drop-target" : ""}`} {...dropTarget(focusKey)}>
          <h2>{focusKey}</h2>
          {dayItems.length === 0 ? <p className="empty">Энэ өдөр бичлэг алга.</p> : (
            <ul className="mementos-widget-list">
              {dayItems.map((item) => (
                <li key={item.kind + item.id} className={`kind-${item.kind}`}>
                  <button type="button" className="linkish" onClick={() => openItem(item)} {...dragItem(item, focusKey)}>
                    <strong>{item.title}</strong>
                  </button>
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
              className={`mementos-week-day${selectedDay === cell.key ? " is-selected" : ""}${dropDay === cell.key ? " schedule-drop-target" : ""}`}
              {...dropTarget(cell.key)}
              onClick={() => { setSelectedDay(cell.key); setView("day"); setCursor(cell.date); }}
            >
              <strong>{weekdaysShort[cell.date.getDay()]} · {cell.date.getDate()}</strong>
              <ul>{cell.items.slice(0, 4).map((item) => (
                <li key={item.kind + item.id} title={item.title}>
                  <span
                    {...dragItem(item, cell.key)}
                    role="link"
                    tabIndex={0}
                    onClick={(event) => { event.stopPropagation(); openItem(item); }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") { event.stopPropagation(); openItem(item); }
                    }}
                  >
                    {item.title}
                  </span>
                </li>
              ))}</ul>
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
            className={`day${dropDay === cell.key ? " schedule-drop-target" : ""}`}
            {...dropTarget(cell.key)}
            style={{ opacity: cell.inMonth ? 1 : 0.45, textAlign: "left" }}
            onClick={() => { setSelectedDay(cell.key); setCursor(cell.date); setView("day"); }}
          >
            <b>{cell.date.getDate()}</b>
            {holidays.find((holiday) => holiday.date === cell.key) && <div className="muted">{holidays.find((holiday) => holiday.date === cell.key)?.name}</div>}
            <ul>{cell.items.map((item) => (
              <li key={item.kind + item.id} className={`kind-${item.kind}`} title={item.title}>
                <span
                  {...dragItem(item, cell.key)}
                  role="link"
                  tabIndex={0}
                  onClick={(event) => { event.stopPropagation(); openItem(item); }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.stopPropagation(); openItem(item); }
                  }}
                >
                  {item.title}
                </span>
              </li>
            ))}</ul>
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
                {visibleProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.date}><input name="day" type="date" required /></Field>
            <Field label={mn.field.start}><input name="start" type="time" required defaultValue="10:00" /></Field>
            <Field label={mn.field.due}><input name="end" type="time" required defaultValue="11:00" /></Field>
            <RecurrenceFields />
            <button className="btn" type="submit">{mn.action.save}</button>
          </form>
        </Modal>
      )}
      {canUpdateSchedule(me) && unscheduled.length > 0 && (
        <section>
          <h3>Хуваарьгүй даалгавар</h3>
          <ul className="mementos-widget-list">{unscheduled.map((task) => {
            const item = { kind: "task", id: task.id, title: task.title, start: focusKey + "T00:00:00Z", end: focusKey + "T00:00:00Z", status: task.status };
            return <li key={task.id}><button className="linkish" type="button" onClick={() => openItem(item, focusKey)}
              {...dragItem(item, focusKey)}>{task.title}</button></li>;
          })}</ul>
        </section>
      )}
      {editing && editDefaults && editEnd && (
        <Modal
          title={editing.kind === "event" ? "Үйл явдал засах" : editing.title}
          onClose={() => setEditing(null)}
        >
          <form onSubmit={saveEdit} style={{ display: "grid", gap: 10 }}>
            {editing.kind === "event" && (
              <>
                <Field label={mn.field.title}><input name="title" required defaultValue={editing.title} /></Field>
                <Field label={mn.field.project}>
                  <select name="project_id" defaultValue={editing.project_id || ""}>
                    <option value="">—</option>
                    {visibleProjects.map((project) => (
                      <option key={project.id} value={project.id}>{project.name}</option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            {editing.kind === "project" && (
              <p className="muted">{editing.title} · project.schedule.update шаардлагатай</p>
            )}
            <Field label={mn.field.start}><input name="day" type="date" required defaultValue={editDay ?? editDefaults.day} /></Field>
            <Field label={mn.field.due}><input name="end_day" type="date" required defaultValue={endDay ?? editEnd.day} /></Field>
            {editing.kind === "event" ? (
              <>
                <Field label={mn.field.start}><input name="start" type="time" required defaultValue={editDefaults.time} /></Field>
                <Field label={mn.field.due}><input name="end" type="time" required defaultValue={editEnd.time} /></Field>
              </>
            ) : editing.kind === "project" ? (
              <>
                <input type="hidden" name="start" value="00:00" />
                <input type="hidden" name="end" value="23:59" />
                <Field label="Засварлах хүрээ">
                  <select value={editScope} onChange={(event) => setEditScope(event.target.value as typeof editScope)}>
                    <option value="this">Зөвхөн энэ</option>
                    <option value="future">Энэ ба цаашдын</option>
                    <option value="all">Бүх давталт</option>
                  </select>
                </Field>
              </>
            ) : null}
            <div className="toolbar">
              <button className="btn" type="submit">{mn.action.save}</button>
              {editing.kind === "event" && canUpdateCalendar(me) && (
                <button className="btn ghost" type="button" onClick={removeEditing}>Устгах</button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
