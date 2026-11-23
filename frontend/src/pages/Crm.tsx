import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";

type Brand = { id: string; name: string; client_name?: string; contact_email?: string; contact_phone?: string; status: string; contacts_hidden?: boolean };
type Client = { id: string; name: string; email?: string; brand_ids: string[] };

export function CrmPage() {
  const { toast } = useApp();
  const { brand, matches, isAll } = useBrand();
  const [brands, setBrands] = useState<Brand[]>([]);
  const [clients, setClients] = useState<Client[]>([]);

  useEffect(() => {
    Promise.all([
      api<{ results: Brand[] }>("/brands/"),
      api<{ clients: Client[] }>("/directory/"),
    ])
      .then(async ([brandData, directory]) => {
        const details = await Promise.all(brandData.results.map((row) => api<Brand>(`/brands/${row.id}/`)));
        setBrands(details);
        setClients(directory.clients || []);
      })
      .catch((error) => catchError(error, toast));
  }, [toast]);

  const rows = useMemo(() => brands.filter((row) => matches(row.name)), [brands, matches, brand]);
  const brandIds = useMemo(() => new Set(rows.map((row) => row.id)), [rows]);
  const visibleClients = useMemo(
    () => (isAll ? clients : clients.filter((client) => client.brand_ids.some((id) => brandIds.has(id)))),
    [clients, isAll, brandIds],
  );

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="muted">Харилцагч ба брэнд · цалин, ирц, AI автоматжуулалт байхгүй</p>
          <h1>CRM</h1>
        </div>
      </div>
      <section className="grid-2">
        <article className="card table-wrap">
          <h2>Брэнд харилцагч</h2>
          <table>
            <thead><tr><th>Брэнд</th><th>Харилцагч</th><th>Холбоо</th><th>Төлөв</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/brands/${row.id}`}>{row.name}</Link></td>
                  <td>{row.contacts_hidden ? "Нууцлагдсан" : (row.client_name || "—")}</td>
                  <td>{row.contacts_hidden ? "—" : `${row.contact_email || "—"}${row.contact_phone ? ` · ${row.contact_phone}` : ""}`}</td>
                  <td>{row.status}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={4} className="empty">Энэ брэндийн CRM мөр алга.</td></tr>}
            </tbody>
          </table>
        </article>
        <article className="card table-wrap">
          <h2>Портал хэрэглэгч</h2>
          <table>
            <thead><tr><th>Нэр</th><th>Имэйл</th></tr></thead>
            <tbody>
              {visibleClients.map((client) => (
                <tr key={client.id}>
                  <td>{client.name}</td>
                  <td>{client.email || "—"}</td>
                </tr>
              ))}
              {visibleClients.length === 0 && <tr><td colSpan={2} className="empty">Харилцагч алга.</td></tr>}
            </tbody>
          </table>
        </article>
      </section>
    </div>
  );
}
