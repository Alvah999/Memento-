import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, priorityLabel, taskStatus } from "../api";
import { useBrand } from "../brand";
import { listProjects, listTasks } from "../lib/data";
import { catchError, useApp } from "../App";
import { ResourceScheduleBoard } from "../components/ResourceScheduleBoard";
import { Drawer, EmptyState, Field, Modal, PageHeader, Segmented, Status } from "../ui";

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
      await api("/tasks/", { method: "POST", body: Object.fromEntries(form.entries()) });
      setOpen(false);
      toast("Ажил үүслээ.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className={`page ${view === "gantt" ? "page-wide" : ""}`}>
      <PageHeader title="Ажил" lede="Хийх → хийгдэж буй → хяналтад → дууссан">
        <Segmented
          value={view}
          options={[
            { value: "table", label: "Хүснэгт" },
            { value: "kanban", label: "Kanban" },
            { value: "gantt", label: "Gantt" },
          ]}
          onChange={setView}
          ariaLabel="Task views"
        />
        {me?.permissions.manage && (
          <button
            className="btn copper"
            onClick={async () => {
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
            }}
          >
            Ажил үүсгэх
          </button>
        )}
      </PageHeader>
      {conflicts.length > 0 && (
        <div className="conflict-banner">
          <h3>TSK — Task time clashes</h3>
          {conflicts.map((row, index) => (
            <p key={index} className="muted">{row.left.title} ↔ {row.right.title} · {row.kind.replace(/_/g, " ")}</p>
          ))}
        </div>
      )}
      <div className="filter-bar">
        <input placeholder="Хайх" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search tasks" />
      </div>
      {view === "table" && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Ажил</th><th>Төсөл</th><th>Төлөв</th><th>Эрэмбэ</th><th>Хариуцагч</th><th>Дуусах</th></tr></thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="click" onClick={() => setParams({ task: row.id })}>
                  <td>{row.title}{row.overdue ? " · хугацаа хэтэрсэн" : ""}</td>
                  <td>{row.project.name}</td>
                  <td><Status value={row.status} /></td>
                  <td><span className={`priority-pill ${row.priority}`}>{priorityLabel[row.priority]}</span></td>
                  <td>{row.assignee.name}</td>
                  <td>{row.due_date}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState title="Энэ брэндийн ажил алга." hint="Create a task or switch brand scope." />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {view === "kanban" && (
        <div className="kanban">
          {Object.keys(taskStatus).map((status) => {
            const column = visible.filter((row) => row.status === status);
            return (
              <section key={status} className="col">
                <div className="kanban-col-head">
                  <strong>{taskStatus[status]}</strong>
                  <span className="count">{column.length}</span>
                </div>
                {column.map((row) => (
                  <button key={row.id} className="task-card" onClick={() => setParams({ task: row.id })}>
                    <b>{row.title}</b>
                    <span className="muted">{row.project.brand} · {row.assignee.name}</span>
                    <span>
                      {row.due_date} · <span className={`priority-pill ${row.priority}`}>{priorityLabel[row.priority]}</span>
                    </span>
                  </button>
                ))}
              </section>
            );
          })}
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
                      toast("Хугацаа шинэчлэгдлээ.");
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
        <Modal title="Шинэ ажил" onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label="Төсөл">
              <select name="project_id" required onChange={async (event) => {
                const detail = await api<{ members?: { id: string; name: string }[] }>(`/projects/${event.target.value}/`);
                setPeople(detail.members || []);
              }}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
            </Field>
            <Field label="Нэр"><input name="title" required /></Field>
            <Field label="Хариуцагч"><select name="primary_assignee_id" required>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></Field>
            <Field label="Дуусах"><input name="due_date" type="date" required /></Field>
            <Field label="Эрэмбэ"><select name="priority"><option value="medium">Дунд</option><option value="low">Бага</option><option value="high">Өндөр</option><option value="urgent">Яаралтай</option></select></Field>
            <Field label="Цаг"><input name="estimated_hours" type="number" min="0" step="0.5" defaultValue="4" /></Field>
            <button className="btn" type="submit">Хадгалах</button>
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
      toast("Шинэчлэгдлээ.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <Drawer title={task.title} onClose={onClose}>
      <p className="muted">{task.project.brand} · {task.project.name}</p>
      <div className="toolbar">
        <Status value={task.status} />
        <span className={`priority-pill ${task.priority}`}>{priorityLabel[task.priority]}</span>
        <span>{task.due_date}</span>
      </div>
      <p>{task.description}</p>
      <p>Хариуцагч: {task.assignee.name}</p>
      <h3>Шалгах жагсаалт</h3>
      {task.checklist.map((item) => (
        <label key={item.id} className="check">
          <input
            type="checkbox"
            checked={item.is_done}
            onChange={async (event) => {
              try {
                await api(`/tasks/${task.id}/checklists/${item.id}/`, { method: "PATCH", body: { is_done: event.target.checked } });
                load();
              } catch (error) {
                catchError(error, toast);
              }
            }}
          />
          {item.title}{item.required ? " *" : ""}
        </label>
      ))}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          act(`/tasks/${task.id}/checklists/`, { title: check });
          setCheck("");
        }}
      >
        <input value={check} onChange={(event) => setCheck(event.target.value)} placeholder="Шинэ мөр" />
        <button className="btn ghost" type="submit">Нэмэх</button>
      </form>
      {task.subtasks.length > 0 && <div>{task.subtasks.map((row) => <p key={row.id}>{row.title} · {taskStatus[row.status]}</p>)}</div>}
      <div className="toolbar">
        {(task.status === "todo" || task.status === "revision") && (
          <button className="btn" onClick={() => act(`/tasks/${task.id}/start/`)}>Эхлүүлэх</button>
        )}
        {(task.status === "in_progress" || task.status === "revision") && (
          <button className="btn copper" onClick={() => act(`/tasks/${task.id}/submit-review/`)}>Хяналтад илгээх</button>
        )}
      </div>
      <h3>Сэтгэгдэл</h3>
      {task.comments.map((row) => (
        <p key={row.id}><b>{row.author.name}:</b> {row.body}</p>
      ))}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          act(`/tasks/${task.id}/comments/`, { body: comment });
          setComment("");
        }}
      >
        <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Сэтгэгдэл" />
        <button className="btn" type="submit">Илгээх</button>
      </form>
      {me?.permissions.manage && <p className="muted">Дууссан төлөвт зөвхөн баталгаажуулалтаар орно.</p>}
    </Drawer>
  );
}
