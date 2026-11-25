import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, mnt, payLabel, projectStatus } from "../api";
import { useBrand } from "../brand";
import { listProjects } from "../lib/data";
import { catchError, useApp } from "../App";
import { DateRange, EmptyState, Field, Modal, PageHeader, Segmented, Skeleton, Status } from "../ui";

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

const VIEW_OPTIONS = [
  { value: "table" as const, label: "Table" },
  { value: "board" as const, label: "Board" },
  { value: "gantt" as const, label: "Gantt" },
];

export function ProjectsPage() {
  const { me, toast } = useApp();
  const { matches, brand, isAll } = useBrand();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Project[] | null>(null);
  const [view, setView] = useState<(typeof VIEW_OPTIONS)[number]["value"]>("table");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [conflicts, setConflicts] = useState<{ kind: string; left: { title: string }; right: { title: string } }[]>([]);

  async function load() {
    setRows((await listProjects()) as Project[]);
  }

  useEffect(() => {
    load().catch((error) => catchError(error, toast));
  }, [toast]);

  useEffect(() => {
    const now = new Date();
    const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const params = new URLSearchParams({ granularity: "month", anchor });
    if (!isAll) params.set("brand", brand);
    api<{ conflicts: { kind: string; left: { title: string }; right: { title: string } }[] }>(`/workload/?${params}`)
      .then((data) => setConflicts(data.conflicts.filter((row) => row.kind === "project_concurrency").slice(0, 5)))
      .catch(() => undefined);
  }, [brand, isAll]);

  const visible = useMemo(() => {
    const base = (rows || []).filter((row) => matches(row.brand.name));
    if (!search.trim()) return base;
    const q = search.toLowerCase();
    return base.filter((row) => row.name.toLowerCase().includes(q) || row.brand.name.toLowerCase().includes(q) || row.manager.name.toLowerCase().includes(q));
  }, [rows, matches, search]);

  const span = useMemo(() => {
    const dates = visible.flatMap((row) => [row.start_date, row.due_date]).map((value) => new Date(value).getTime());
    if (!dates.length) return { min: Date.now(), max: Date.now() + 1 };
    return { min: Math.min(...dates), max: Math.max(...dates) };
  }, [visible]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const member_ids = form.getAll("member_ids").map(String);
    const body = Object.fromEntries(form.entries());
    delete body.member_ids;
    try {
      await api("/projects/", { method: "POST", body: { ...body, member_ids } });
      setOpen(false);
      toast("Төсөл үүслээ.");
      load();
    } catch (error) {
      catchError(error, toast);
    }
  }

  if (!rows) {
    return (
      <div className="page">
        <PageHeader title="Төсөл" lede="Нэг брэнд, нэг үндсэн менежер" />
        <Skeleton rows={6} />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader title="Төсөл" lede="Нэг брэнд, нэг үндсэн менежер">
        <Segmented value={view} options={VIEW_OPTIONS} onChange={setView} ariaLabel="Project views" />
        {me?.permissions.manage && (
          <button
            className="btn copper"
            onClick={async () => {
              const listed = (await api<{ results: { id: string; name: string }[] }>("/brands/")).results;
              setBrands(listed.filter((row) => matches(row.name)));
              setPeople((await api<{ people: { id: string; name: string }[] }>("/directory/")).people);
              setOpen(true);
            }}
          >
            Төсөл үүсгэх
          </button>
        )}
      </PageHeader>

      {conflicts.length > 0 && (
        <div className="conflict-banner">
          <h3>PRJ — Project schedule conflicts</h3>
          {conflicts.map((row, index) => (
            <p key={index} className="muted">{row.left.title} ↔ {row.right.title}</p>
          ))}
        </div>
      )}

      <div className="filter-bar">
        <input
          placeholder="Search projects…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search projects"
        />
      </div>

      {view === "table" && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Төсөл</th>
                <th>Брэнд</th>
                <th>Төлөв</th>
                <th>Хугацаа</th>
                <th>Явц</th>
                <th>Менежер</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="click" onClick={() => navigate(`/projects/${row.id}`)}>
                  <td>{row.name}{row.archived ? " · архив" : ""}</td>
                  <td>{row.brand.name}</td>
                  <td><Status value={row.status} map={projectStatus} /></td>
                  <td><DateRange start={row.start_date} end={row.due_date} /></td>
                  <td>
                    <span className="progress-inline">
                      <span className="barline"><span style={{ width: `${Math.min(row.progress, 100)}%` }} /></span>
                      {row.progress}%
                    </span>
                  </td>
                  <td>{row.manager.name}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState title="Энэ брэндийн төсөл алга." hint="Create a project or change brand filter." />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {view === "board" && (
        <div className="kanban">
          {Object.keys(projectStatus).map((status) => {
            const column = visible.filter((row) => row.status === status);
            return (
              <section key={status} className="col">
                <div className="kanban-col-head">
                  <strong>{projectStatus[status]}</strong>
                  <span className="count">{column.length}</span>
                </div>
                {column.map((row) => (
                  <Link key={row.id} to={`/projects/${row.id}`} className="project-card">
                    <Status value={row.status} map={projectStatus} />
                    <h3>{row.name}</h3>
                    <p className="muted">{row.brand.name} · {row.manager.name}</p>
                    <span className="progress-inline">
                      <span className="barline"><span style={{ width: `${Math.min(row.progress, 100)}%` }} /></span>
                      {row.progress}%
                    </span>
                  </Link>
                ))}
                {column.length === 0 && <p className="muted">No projects</p>}
              </section>
            );
          })}
        </div>
      )}

      {view === "gantt" && (
        <div className="card gantt">
          {visible.map((row) => {
            const start = new Date(row.start_date).getTime();
            const end = new Date(row.due_date).getTime();
            const width = Math.max(4, ((end - start) / (span.max - span.min || 1)) * 100);
            const left = ((start - span.min) / (span.max - span.min || 1)) * 100;
            return (
              <div className="gantt-row" key={row.id}>
                <button className="btn ghost" type="button" onClick={() => navigate(`/projects/${row.id}`)}>
                  {row.name}
                </button>
                <div className="track">
                  <div className="bar" style={{ left: `${left}%`, width: `${width}%` }} />
                </div>
              </div>
            );
          })}
          {visible.length === 0 && <EmptyState title="Энэ брэндийн төсөл алга." />}
        </div>
      )}

      {open && (
        <Modal title="Шинэ төсөл" onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label="Брэнд">
              <select name="brand_id" required>
                {brands.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Нэр"><input name="name" required /></Field>
            <Field label="Менежер">
              <select name="primary_manager_id" required>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>{person.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Баг">
              <div className="checks">
                {people.map((person) => (
                  <label key={person.id}><input type="checkbox" name="member_ids" value={person.id} /> {person.name}</label>
                ))}
              </div>
            </Field>
            <Field label="Эхлэх"><input name="start_date" type="date" required /></Field>
            <Field label="Дуусах"><input name="due_date" type="date" required /></Field>
            <Field label="Гэрээний үнэ"><input name="contract_amount" type="number" min="1" placeholder="1000000" /></Field>
            <Field label="Тайлбар"><textarea name="description" /></Field>
            <button className="btn" type="submit">Хадгалах</button>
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

  async function load() {
    setProject(await api<Project>(`/projects/${id}/`));
  }

  useEffect(() => {
    if (me?.permissions.manage) {
      api<{ people: { id: string; name: string }[] }>("/directory/").then((data) => setPeople(data.people));
    }
  }, [me?.permissions.manage]);

  useEffect(() => {
    load().catch((error) => catchError(error, toast));
  }, [id, toast]);

  if (!project) {
    return (
      <div className="page">
        <Skeleton rows={6} />
      </div>
    );
  }

  async function act(action: string) {
    if (!project) return;
    try {
      await api(`/projects/${project.id}/${action}/`, { method: "POST", body: {} });
      toast("Төслийн төлөв шинэчлэгдлээ.");
      load();
    } catch (error) {
      catchError(error, toast);
    }
  }

  return (
    <div className="page">
      <PageHeader title={project.name} lede={project.brand.name}>
        <Status value={project.status} map={projectStatus} />
      </PageHeader>
      {project.limited ? (
        <div className="card">Ерөнхий мэдээлэл. Дэлгэрэнгүй зөвхөн төслийн гишүүнд нээлттэй.</div>
      ) : (
        <>
          <section className="kpis">
            <article className="stat-card"><span className="muted">Явц</span><b>{project.progress}%</b></article>
            <article className="stat-card">
              <span className="muted">Хугацаа</span>
              <b style={{ fontSize: 18 }}>{project.start_date}</b>
              <span className="muted">{project.due_date}</span>
            </article>
            {project.finance && (
              <article className="stat-card">
                <span className="muted">Авлага</span>
                <b style={{ fontSize: 28 }}>{mnt(project.finance.receivable)}</b>
                <span className="muted">{payLabel[project.finance.payment_status]}</span>
              </article>
            )}
            {project.finance && (
              <article className="stat-card">
                <span className="muted">Тооцоолсон ашиг</span>
                <b style={{ fontSize: 28 }}>{mnt(project.finance.profit)}</b>
                <span className="muted">Зардал {mnt(project.finance.expense)}</span>
              </article>
            )}
          </section>
          <section className="grid-2">
            <article className="list-panel">
              <h2>Ажил</h2>
              <div className="table-wrap">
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
                      <tr>
                        <td colSpan={4}><EmptyState title="No tasks yet" /></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </article>
            <article className="list-panel">
              <h2>Баг</h2>
              {(project.members || []).map((member) => (
                <p key={member.id} className="row" style={{ textTransform: "none", letterSpacing: 0, fontWeight: 500 }}>
                  {member.name} · {member.project_role}
                </p>
              ))}
              {me?.permissions.manage && people.some((person) => !(project.members || []).some((member) => member.id === person.id)) && (
                <form
                  className="composer"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    try {
                      await api(`/projects/${project.id}/members/`, { method: "POST", body: { user_id: form.get("user_id") } });
                      toast("Гишүүн нэмэгдлээ.");
                      load();
                    } catch (error) {
                      catchError(error, toast);
                    }
                  }}
                >
                  <select name="user_id" required>
                    {people
                      .filter((person) => !(project.members || []).some((member) => member.id === person.id))
                      .map((person) => (
                        <option key={person.id} value={person.id}>{person.name}</option>
                      ))}
                  </select>
                  <button className="btn" type="submit">Нэмэх</button>
                </form>
              )}
              <p className="muted">{project.description}</p>
              <div className="toolbar" style={{ marginTop: 12 }}>
                {me?.permissions.manage && project.status === "planned" && <button className="btn" onClick={() => act("start")}>Эхлүүлэх</button>}
                {me?.permissions.manage && project.status === "in_progress" && <button className="btn pine" onClick={() => act("complete")}>Дуусгах</button>}
                {me?.role === "super_admin" || me?.role === "ceo" ? <button className="btn ghost" onClick={() => act("archive")}>Архивлах</button> : null}
                <Link to="/chats">Чат руу</Link>
              </div>
            </article>
          </section>
        </>
      )}
    </div>
  );
}
