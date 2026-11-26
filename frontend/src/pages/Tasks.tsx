import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useBrand } from "../brand";
import { createTask, listProjects, listTasks, startTask, submitTaskReview } from "../lib/data";
import { conflictKind, mn, priorityLabel, taskStatus } from "../lib/mn";
import { catchError, useApp } from "../App";
import { ResourceScheduleBoard } from "../components/ResourceScheduleBoard";
import { Field, Modal, Status } from "../ui";

type Task = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  start_date: string | null;
  due_date: string;
  estimated_hours: string;
  overdue: boolean;
  project: { id: string; name: string; brand: string };
  assignee: { id: string; name: string };
  checklist: { id: string; title: string; is_done: boolean; required: boolean }[];
  comments: { id: string; body: string; author: { name: string }; created_at: string }[];
  subtasks: { id: string; title: string; status: string }[];
  can_edit: boolean;
};

export function TasksPage() {
  const { me, toast } = useApp();
  const { matches, brand, isAll } = useBrand();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<Task[]>([]);
  const [view, setView] = useState<"table" | "kanban" | "gantt">("kanban");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string; brand?: { name: string } }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [roster, setRoster] = useState<{ id: string; name: string; position?: string }[]>([]);
  const selected = params.get("task");

  async function load() {
    const rows = await listTasks({ me });
    const filtered = search
      ? rows.filter((row) => row.title.toLowerCase().includes(search.toLowerCase()))
      : rows;
    setRows(filtered as Task[]);
  }
  useEffect(() => { load(); }, [search, me]);
  useEffect(() => {
    if (view !== "gantt") return;
    api<{ results: { id: string; name: string; position: string }[] }>("/people/")
      .then((data) => setRoster(data.results.map((row) => ({ id: row.id, name: row.name, position: row.position }))))
      .catch(() => undefined);
  }, [view]);

  const [conflicts, setConflicts] = useState<{ kind: string; left: { title: string }; right: { title: string } }[]>([]);
  useEffect(() => {
    const now = new Date();
    const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const query = new URLSearchParams({ granularity: "month", anchor });
    if (!isAll) query.set("brand", brand);
    api<{ conflicts: { kind: string; left: { title: string }; right: { title: string } }[] }>(`/workload/?${query}`)
      .then((data) => setConflicts(data.conflicts.filter((row) => row.kind !== "project_concurrency").slice(0, 6)))
      .catch(() => undefined);
  }, [brand, isAll]);
  const visible = useMemo(() => rows.filter((row) => matches(row.project.brand)), [rows, matches]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await createTask(Object.fromEntries(form.entries()));
      setOpen(false);
      toast(mn.toast.saved);
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{mn.nav.tasks}</h1>
        <div className="toolbar">
          {(["table", "kanban", "gantt"] as const).map((item) => (
            <button key={item} className={`btn ${view === item ? "" : "ghost"}`} onClick={() => setView(item)}>
              {item === "table" ? mn.label.table : item === "kanban" ? mn.label.board : mn.label.gantt}
            </button>
          ))}
          {me?.permissions.manage && <button className="btn copper" onClick={async () => {
            const listed = (await listProjects()).filter((row) => matches(row.brand.name));
            setProjects(listed);
            if (listed[0]) {
              try {
                const detail = await api<{ members?: { id: string; name: string }[] }>(`/projects/${listed[0].id}/`);
                setPeople(detail.members || []);
              } catch {
                setPeople([]);
              }
            } else {
              setPeople([]);
            }
            setOpen(true);
          }}>{mn.action.addTask}</button>}
        </div>
      </div>
      {conflicts.length > 0 && (
        <div className="conflict-banner" role="status">
          {conflicts.map((row, index) => (
            <p key={index}>{row.left.title} ↔ {row.right.title} · {conflictKind[row.kind] || row.kind}</p>
          ))}
        </div>
      )}
      <input placeholder={mn.nav.search} aria-label={mn.nav.search} value={search} onChange={(event) => setSearch(event.target.value)} />
      {view === "table" && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>{mn.nav.tasks}</th><th>{mn.nav.projects}</th><th>Төлөв</th><th>{mn.field.priority}</th><th>{mn.field.assignee}</th><th>{mn.field.due}</th></tr></thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="click" onClick={() => setParams({ task: row.id })}>
                  <td>{row.title}{row.overdue ? ` · ${mn.label.overdue}` : ""}</td>
                  <td>{row.project.name}</td>
                  <td><Status value={row.status} /></td>
                  <td>{priorityLabel[row.priority]}</td>
                  <td>{row.assignee.name}</td>
                  <td>{row.due_date}</td>
                </tr>
              ))}
              {visible.length === 0 && <tr><td colSpan={6} className="empty">{mn.empty.tasks}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {view === "kanban" && (
        <div className="kanban">
          {Object.keys(taskStatus).map((status) => (
            <section key={status} className="col">
              <strong>{taskStatus[status]}</strong>
              {visible.filter((row) => row.status === status).map((row) => (
                <button key={row.id} className="task-card" onClick={() => setParams({ task: row.id })}>
                  <b>{row.title}</b>
                  <span className="muted">{row.project.brand} · {row.assignee.name}</span>
                  <span>{row.due_date} · {priorityLabel[row.priority]}</span>
                </button>
              ))}
            </section>
          ))}
        </div>
      )}
      {view === "gantt" && (
        <div className="card gantt">
          <ResourceScheduleBoard
            tasks={visible}
            people={roster}
            canReschedule={Boolean(me?.permissions.manage)}
            onOpenTask={(id) => setParams({ task: id })}
            onReschedule={
              me?.permissions.manage
                ? async (id, start, end) => {
                    try {
                      await api(`/tasks/${id}/`, { method: "PATCH", body: { start_date: start, due_date: end } });
                      toast(mn.toast.saved);
                      await load();
                    } catch (error) {
                      catchError(error, toast);
                      await load();
                    }
                  }
                : undefined
            }
          />
        </div>
      )}
      {selected && <TaskDrawer id={selected} onClose={() => setParams({})} onChange={load} />}
      {open && (
        <Modal title={mn.action.addTask} onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label={mn.field.project}>
              <select name="project_id" required onChange={async (event) => {
                const detail = await api<{ members?: { id: string; name: string }[] }>(`/projects/${event.target.value}/`);
                setPeople(detail.members || []);
              }}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
            </Field>
            <Field label={mn.field.name}><input name="title" required /></Field>
            <Field label={mn.field.assignee}><select name="primary_assignee_id" required>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></Field>
            <Field label={mn.field.due}><input name="due_date" type="date" required /></Field>
            <Field label={mn.field.priority}><select name="priority"><option value="medium">{priorityLabel.medium}</option><option value="low">{priorityLabel.low}</option><option value="high">{priorityLabel.high}</option><option value="urgent">{priorityLabel.urgent}</option></select></Field>
            <Field label="Цаг"><input name="estimated_hours" type="number" min="0" step="0.5" defaultValue="4" /></Field>
            <button className="btn" type="submit">{mn.action.save}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function TaskDrawer({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { me, toast } = useApp();
  const [task, setTask] = useState<Task | null>(null);
  const [comment, setComment] = useState("");
  const [check, setCheck] = useState("");
  async function load() {
    setTask(await api<Task>(`/tasks/${id}/`));
    onChange();
  }
  useEffect(() => { api<Task>(`/tasks/${id}/`).then(setTask).catch((error) => catchError(error, toast)); }, [id]);
  if (!task) return null;

  async function act(path: string, body: unknown = {}) {
    try {
      await api(path, { method: "POST", body });
      toast(mn.toast.saved);
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="drawer-back" onMouseDown={onClose}>
      <aside className="drawer" onMouseDown={(event) => event.stopPropagation()} aria-label={task.title}>
        <div className="page-head"><h2>{task.title}</h2><button className="btn ghost" onClick={onClose} aria-label="Хаах">×</button></div>
        <p className="muted">{task.project.brand} · {task.project.name}</p>
        <div className="toolbar"><Status value={task.status} /><span>{priorityLabel[task.priority]}</span><span>{task.due_date}</span></div>
        {task.description ? <p>{task.description}</p> : null}
        <p>{task.assignee.name}</p>
        {task.checklist.map((item) => (
          <label key={item.id} className="check">
            <input type="checkbox" checked={item.is_done} onChange={async (event) => {
              try {
                await api(`/tasks/${task.id}/checklists/${item.id}/`, { method: "PATCH", body: { is_done: event.target.checked } });
                load();
              } catch (error) { catchError(error, toast); }
            }} />
            {item.title}{item.required ? " *" : ""}
          </label>
        ))}
        <form className="composer" onSubmit={(event) => { event.preventDefault(); act(`/tasks/${task.id}/checklists/`, { title: check }); setCheck(""); }}>
          <input value={check} onChange={(event) => setCheck(event.target.value)} placeholder="+" aria-label="Шалгах" />
          <button className="btn ghost" type="submit">+</button>
        </form>
        {task.subtasks.length > 0 && <div>{task.subtasks.map((row) => <p key={row.id}>{row.title} · {taskStatus[row.status]}</p>)}</div>}
        <div className="toolbar">
          {(task.status === "todo" || task.status === "revision") && (
            <button
              className="btn"
              onClick={async () => {
                try {
                  await startTask(task.id);
                  toast(mn.toast.saved);
                  load();
                } catch (error) {
                  catchError(error, toast);
                }
              }}
            >
              {mn.action.start}
            </button>
          )}
          {(task.status === "in_progress" || task.status === "revision") && (
            <button
              className="btn copper"
              onClick={async () => {
                try {
                  await submitTaskReview(task.id);
                  toast(mn.toast.saved);
                  load();
                } catch (error) {
                  catchError(error, toast);
                }
              }}
            >
              {mn.action.submitReview}
            </button>
          )}
        </div>
        {task.comments.map((row) => <p key={row.id}><b>{row.author.name}</b> {row.body}</p>)}
        <form className="composer" onSubmit={(event) => { event.preventDefault(); act(`/tasks/${task.id}/comments/`, { body: comment }); setComment(""); }}>
          <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder={mn.field.comment} aria-label={mn.field.comment} />
          <button className="btn" type="submit">{mn.action.send}</button>
        </form>
      </aside>
    </div>
  );
}
