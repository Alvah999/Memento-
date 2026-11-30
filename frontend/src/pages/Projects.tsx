import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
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
import { catchError, useApp } from "../App";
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

export function ProjectsPage() {
  const { me, toast } = useApp();
  const { matches, brand, isAll } = useBrand();
  const [rows, setRows] = useState<Project[]>([]);
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [conflicts, setConflicts] = useState<{ kind: string; left: { title: string }; right: { title: string } }[]>([]);
  async function load() {
    setRows((await listProjects()) as Project[]);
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
  const visible = useMemo(() => rows.filter((row) => matches(row.brand.name)), [rows, matches]);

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
        <h1>{mn.nav.projects}</h1>
        <div className="mementos-page-actions"><Link to="/brands" className="btn ghost">Брэндүүд</Link>
        {me?.permissions.manage && <button className="btn copper" onClick={async () => {
          const listed = await listBrands();
          setBrands(listed.filter((row) => matches(row.name)));
          setPeople(await listDirectoryPeople());
          setOpen(true);
        }}>{mn.action.addProject}</button>}</div>
      </div>
      {conflicts.length > 0 && (
        <div className="conflict-banner" role="status">
          {conflicts.map((row, index) => (
            <p key={index}>{row.left.title} ↔ {row.right.title} · {conflictKind[row.kind] || row.kind}</p>
          ))}
        </div>
      )}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>{mn.nav.projects}</th><th>{mn.nav.brand}</th><th>Төлөв</th><th>Хугацаа</th><th>{mn.label.progress}</th><th>{mn.field.manager}</th></tr></thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td><Link to={`/projects/${row.id}`}>{row.name}</Link>{row.archived ? ` · ${mn.label.archived}` : ""}</td>
                <td>{row.brand.name}</td>
                <td><Status value={row.status} map={projectStatus} /></td>
                <td>{row.start_date} – {row.due_date}</td>
                <td>{row.progress}%</td>
                <td>{row.manager.name}</td>
              </tr>
            ))}
            {visible.length === 0 && <tr><td colSpan={6} className="empty">{mn.empty.projects}</td></tr>}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title={mn.action.addProject} onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label={mn.field.brand}><select name="brand_id" required>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></Field>
            <Field label={mn.field.name}><input name="name" required /></Field>
            <Field label={mn.field.manager}><select name="primary_manager_id" required>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></Field>
            <Field label={mn.label.members}>
              <div className="checks">
                {people.map((person) => (
                  <label key={person.id}><input type="checkbox" name="member_ids" value={person.id} /> {person.name}</label>
                ))}
              </div>
            </Field>
            <Field label={mn.field.start}><input name="start_date" type="date" required /></Field>
            <Field label={mn.field.due}><input name="due_date" type="date" required /></Field>
            <Field label={mn.label.contract}><input name="contract_amount" type="number" min="1" /></Field>
            <Field label={mn.field.description}><textarea name="description" /></Field>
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
  async function load() { setProject((await getProjectDetail(String(id))) as Project); }
  useEffect(() => {
    if (me?.permissions.manage) listDirectoryPeople().then(setPeople);
  }, [me?.permissions.manage]);
  useEffect(() => { load(); }, [id]);
  if (!project) return <div className="page" role="status">{mn.toast.loading}</div>;

  async function act(action: "start" | "complete" | "archive") {
    if (!project) return;
    try {
      await runProjectAction(project.id, action);
      toast(mn.toast.saved);
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="mementos-project-links">
        <Link to="/projects">{mn.action.back} · {mn.nav.projects}</Link>
        <Link to={`/files?projectId=${encodeURIComponent(project.id)}&project=${encodeURIComponent(project.name)}`}>{mn.nav.materials}</Link>
        <Link to="/chats">{mn.nav.chat}</Link>
      </div>
      <div className="page-head">
        <div>
          <p className="muted">{project.brand.name}</p>
          <h1>{project.name}</h1>
        </div>
        <Status value={project.status} map={projectStatus} />
      </div>
      {project.limited ? <div className="card">Гишүүнд нээлттэй.</div> : (
        <>
          <section className="kpis">
            <article className="card kpi"><span className="muted">{mn.label.progress}</span><b>{project.progress}%</b></article>
            <article className="card kpi"><span className="muted">{mn.field.start}</span><b style={{ fontSize: 18 }}>{project.start_date}</b><span className="muted">{project.due_date}</span></article>
            {project.finance && <article className="card kpi"><span className="muted">{mn.label.receivable}</span><b style={{ fontSize: 28 }}>{mnt(project.finance.receivable)}</b><span className="muted">{payLabel[project.finance.payment_status]}</span></article>}
            {project.finance && <article className="card kpi"><span className="muted">{mn.label.profit}</span><b style={{ fontSize: 28 }}>{mnt(project.finance.profit)}</b><span className="muted">{mnt(project.finance.expense)}</span></article>}
          </section>
          <section className="grid-2">
            <article className="card">
              <h2>{mn.nav.tasks}</h2>
              <table>
                <tbody>
                  {(project.tasks || []).map((task) => (
                    <tr key={task.id}><td><Link to={`/tasks?task=${task.id}`}>{task.title}</Link></td><td><Status value={task.status} /></td><td>{task.assignee.name}</td><td>{task.due_date}</td></tr>
                  ))}
                </tbody>
              </table>
            </article>
            <article className="card">
              <h2>{mn.label.members}</h2>
              {(project.members || []).map((member) => <p key={member.id}>{member.name}</p>)}
              {me?.permissions.manage && people.some((person) => !(project.members || []).some((member) => member.id === person.id)) && (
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
              {project.description ? <p>{project.description}</p> : null}
              <div className="toolbar" style={{ marginTop: 12 }}>
                {me?.permissions.manage && project.status === "planned" && <button className="btn" onClick={() => act("start")}>{mn.action.start}</button>}
                {me?.permissions.manage && project.status === "in_progress" && <button className="btn pine" onClick={() => act("complete")}>{mn.action.complete}</button>}
                {me?.role === "super_admin" || me?.role === "ceo" ? <button className="btn ghost" onClick={() => act("archive")}>{mn.action.archive}</button> : null}
                <Link to="/chats">{mn.nav.chat}</Link>
                <Link to={`/files?projectId=${encodeURIComponent(project.id)}&project=${encodeURIComponent(project.name)}`}>{mn.nav.materials}</Link>
              </div>
            </article>
          </section>
        </>
      )}
    </div>
  );
}
