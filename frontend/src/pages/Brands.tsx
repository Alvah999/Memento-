import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, brandStatus, mnt } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";
import { Field, Modal, Status } from "../ui";

type Brand = {
  id: string;
  name: string;
  status: string;
  color: string;
  description?: string;
  manager: { name: string; id: string };
  project_count: number;
  client_name?: string;
  contact_email?: string;
  contact_phone?: string;
  contacts_hidden?: boolean;
  projects?: { id: string; name: string; status: string; progress: number; finance: { receivable: string; profit: string } | null }[];
};

export function BrandsPage() {
  const { me, toast } = useApp();
  const { matches } = useBrand();
  const [rows, setRows] = useState<Brand[]>([]);
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  async function load() {
    const data = await api<{ results: Brand[] }>("/brands/");
    setRows(data.results);
  }
  useEffect(() => { load(); }, []);
  const visible = useMemo(() => rows.filter((row) => matches(row.name)), [rows, matches]);
  useEffect(() => {
    if (open) api<{ people: { id: string; name: string }[] }>("/directory/").then((data) => setPeople(data.people));
  }, [open]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/brands/", { method: "POST", body: Object.fromEntries(form.entries()) });
      setOpen(false);
      toast("Брэнд үүслээ.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div><p className="muted">Байгууллага → брэнд</p><h1>Брэнд</h1></div>
        {me?.role === "super_admin" || me?.role === "ceo" ? <button className="btn copper" onClick={() => setOpen(true)}>Брэнд үүсгэх</button> : null}
      </div>
      <div className="cards">
        {visible.map((row) => (
          <Link key={row.id} to={`/brands/${row.id}`} className="card brand-card">
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <div className="swatch" style={{ background: row.color }} />
              <Status value={row.status} map={brandStatus} />
            </div>
            <div>
              <h2>{row.name}</h2>
              <p className="muted">{row.manager.name} · {row.project_count} төсөл</p>
            </div>
          </Link>
        ))}
        {visible.length === 0 && <div className="card empty">Энэ брэндийн жагсаалт хоосон.</div>}
      </div>
      {open && (
        <Modal title="Шинэ брэнд" onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label="Нэр"><input name="name" required /></Field>
            <Field label="Харилцагч"><input name="client_name" required /></Field>
            <Field label="Имэйл"><input name="email" type="email" /></Field>
            <Field label="Утас"><input name="phone" /></Field>
            <Field label="Менежер">
              <select name="primary_manager_id" required>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>
            </Field>
            <Field label="Тайлбар"><textarea name="description" /></Field>
            <button className="btn" type="submit">Хадгалах</button>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function BrandDetailPage() {
  const { id } = useParams();
  const [brand, setBrand] = useState<Brand | null>(null);
  useEffect(() => { api<Brand>(`/brands/${id}/`).then(setBrand); }, [id]);
  if (!brand) return <div className="page">Ачаалж байна…</div>;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="muted">Брэнд</p>
          <h1>{brand.name}</h1>
        </div>
        <Status value={brand.status} map={brandStatus} />
      </div>
      <section className="grid-2">
        <article className="card">
          <p>{brand.description}</p>
          <p className="muted">Менежер: {brand.manager.name}</p>
          {brand.contacts_hidden ? <p className="muted">Харилцагчийн холбоо барих мэдээлэл энэ эрхэд харагдахгүй.</p> : (
            <p>Харилцагч: {brand.client_name} · {brand.contact_email} · {brand.contact_phone}</p>
          )}
        </article>
        <article className="card">
          <h2>Төслүүд</h2>
          {(brand.projects || []).map((project) => (
            <p key={project.id}><Link to={`/projects/${project.id}`}>{project.name}</Link> · {project.progress}% {project.finance ? `· авлага ${mnt(project.finance.receivable)}` : ""}</p>
          ))}
        </article>
      </section>
    </div>
  );
}
