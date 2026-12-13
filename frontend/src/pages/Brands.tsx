import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { mnt } from "../api";
import { useBrand } from "../brand";
import { createBrand, getBrandDetail, listBrands, listDirectoryPeople } from "../lib/data";
import { brandStatus, mn } from "../lib/mn";
import { catchError, useApp } from "../App";
import { isCeoEquivalent } from "../lib/authz";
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
  const { matches, setBrandId, refreshBrands } = useBrand();
  const [rows, setRows] = useState<Brand[]>([]);
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const listed = await listBrands();
      setRows(
        listed.map((row) => ({
          id: row.id,
          name: row.name,
          status: row.status || "active",
          color: row.color || "#7148D8",
          manager: row.manager || { name: "—", id: "" },
          project_count: row.project_count ?? 0,
        })),
      );
    } catch (reason) {
      setRows([]);
      setError(reason instanceof Error ? reason.message : mn.toast.error);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const visible = useMemo(() => rows.filter((row) => matches(row.name)), [rows, matches]);
  useEffect(() => {
    if (open) void listDirectoryPeople()
      .then((rows) => setPeople(rows.filter((row) => !row.role || ["super_admin", "ceo", "manager"].includes(row.role))))
      .catch((reason) => catchError(reason, toast));
  }, [open, toast]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const created = await createBrand({
        name: String(form.get("name") || ""),
        description: String(form.get("description") || ""),
        color: String(form.get("color") || "#7148D8"),
        client_name: String(form.get("client_name") || ""),
        email: String(form.get("email") || ""),
        phone: String(form.get("phone") || ""),
        primary_manager_id: String(form.get("primary_manager_id") || ""),
      });
      setOpen(false);
      toast(mn.toast.saved);
      refreshBrands();
      if (created?.id) setBrandId(created.id);
      await load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{mn.nav.brand}</h1>
        {isCeoEquivalent(me) ? (
          <button className="btn copper" onClick={() => setOpen(true)}>
            {mn.action.addBrand}
          </button>
        ) : null}
      </div>
      {loading ? <div className="card empty" role="status">{mn.toast.loading}</div> : null}
      {error ? (
        <div className="card mementos-form-error" role="alert">
          {error}
          <button className="btn ghost" type="button" onClick={() => void load()}>
            Дахин оролдох
          </button>
        </div>
      ) : null}
      {!loading && !error && (
        <div className="cards">
          {visible.map((row) => (
            <Link key={row.id} to={`/brands/${row.id}`} className="card brand-card">
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <div className="swatch" style={{ background: row.color }} />
                <Status value={row.status} map={brandStatus} />
              </div>
              <div>
                <h2>{row.name}</h2>
                <p className="muted">
                  {row.manager.name} · {row.project_count} төсөл
                </p>
              </div>
            </Link>
          ))}
          {visible.length === 0 && <div className="card empty">Брэнд алга</div>}
        </div>
      )}
      {open && (
        <Modal title={mn.action.addBrand} onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <Field label={mn.field.name}>
              <input name="name" required maxLength={80} />
            </Field>
            <Field label="Харилцагч">
              <input name="client_name" required />
            </Field>
            <Field label={mn.field.email}>
              <input name="email" type="email" />
            </Field>
            <Field label={mn.field.phone}>
              <input name="phone" />
            </Field>
            <Field label={mn.field.manager}>
              <select name="primary_manager_id" required>
                {people.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={mn.field.description}>
              <textarea name="description" />
            </Field>
            <button className="btn" type="submit">
              {mn.action.save}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function BrandDetailPage() {
  const { id } = useParams();
  const [brand, setBrand] = useState<Brand | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setBrand(null);
    setError("");
    getBrandDetail(String(id))
      .then((row) => {
        if (!cancelled) setBrand(row as Brand);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : mn.toast.error);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (error) {
    return (
      <div className="page">
        <div className="card mementos-form-error" role="alert">
          {error}
        </div>
      </div>
    );
  }
  if (!brand) return <div className="page" role="status">{mn.toast.loading}</div>;
  return (
    <div className="page">
      <div className="mementos-project-links">
        <Link to="/brands">{mn.action.back} · {mn.nav.brand}</Link>
        <Link to="/projects">{mn.nav.projects}</Link>
      </div>
      <div className="page-head">
        <h1>{brand.name}</h1>
        <Status value={brand.status} map={brandStatus} />
      </div>
      <section className="grid-2">
        <article className="card">
          {brand.description ? <p>{brand.description}</p> : null}
          <p>{brand.manager.name}</p>
          {brand.contacts_hidden ? null : (
            <p>
              {brand.client_name} · {brand.contact_email} · {brand.contact_phone}
            </p>
          )}
        </article>
        <article className="card">
          <h2>{mn.nav.projects}</h2>
          {(brand.projects || []).map((project) => (
            <p key={project.id}>
              <Link to={`/projects/${project.id}`}>{project.name}</Link>· {project.progress}%
              {project.finance ? ` · ${mnt(project.finance.receivable)}` : ""}
            </p>
          ))}
          {(brand.projects || []).length === 0 && <p className="empty">{mn.empty.projects}</p>}
        </article>
      </section>
    </div>
  );
}
