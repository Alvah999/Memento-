import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useBrand } from "../brand";
import { listCrmBrands, listDirectoryClients, type CrmBrandRow, type DirectoryClient } from "../lib/data";
import { catchError, useApp } from "../App";

export function CrmPage() {
  const { toast } = useApp();
  const { brand, matches, isAll } = useBrand();
  const [brands, setBrands] = useState<CrmBrandRow[]>([]);
  const [clients, setClients] = useState<DirectoryClient[]>([]);

  useEffect(() => {
    Promise.all([listCrmBrands(), listDirectoryClients()])
      .then(([brandRows, clientRows]) => {
        setBrands(brandRows);
        setClients(clientRows);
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
            <thead>
              <tr>
                <th>Брэнд</th>
                <th>Харилцагч</th>
                <th>Холбоо</th>
                <th>Төлөв</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link to={`/brands/${row.id}`}>{row.name}</Link>
                  </td>
                  <td>{row.contacts_hidden ? "Нууцлагдсан" : row.client_name || "—"}</td>
                  <td>
                    {row.contacts_hidden
                      ? "—"
                      : `${row.contact_email || "—"}${row.contact_phone ? ` · ${row.contact_phone}` : ""}`}
                  </td>
                  <td>{row.status}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="empty">
                    Энэ брэндийн CRM мөр алга.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </article>
        <article className="card table-wrap">
          <h2>Портал хэрэглэгч</h2>
          <table>
            <thead>
              <tr>
                <th>Нэр</th>
                <th>Имэйл</th>
              </tr>
            </thead>
            <tbody>
              {visibleClients.map((client) => (
                <tr key={client.id}>
                  <td>{client.name}</td>
                  <td>{client.email || "—"}</td>
                </tr>
              ))}
              {visibleClients.length === 0 && (
                <tr>
                  <td colSpan={2} className="empty">
                    Харилцагч алга.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </article>
      </section>
    </div>
  );
}
