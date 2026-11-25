import { FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { changePassword } from "../lib/auth";
import { catchError, useApp } from "../App";
import { Field } from "../ui";

export function SettingsPage() {
  const { me, toast, refresh } = useApp();
  const [org, setOrg] = useState<Record<string, string> | null>(null);
  const [requests, setRequests] = useState<{ id: string; status: string; name: string; email: string }[]>([]);
  const [audit, setAudit] = useState<{ id: string; action: string; message: string; actor: string; created_at: string }[]>([]);
  const [backups, setBackups] = useState<{ id: string; created_at: string; path: string }[]>([]);

  useEffect(() => {
    api<Record<string, string>>("/settings/organization/").then(setOrg);
    if (me?.permissions.audit) {
      api<{ results: typeof requests }>("/settings/registration-requests/").then((data) => setRequests(data.results));
      api<{ results: typeof audit }>("/settings/audit-logs/").then((data) => setAudit(data.results));
      api<{ results: typeof backups }>("/settings/backups/").then((data) => setBackups(data.results));
    }
  }, [me]);

  async function saveOrg(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      setOrg(await api("/settings/organization/", { method: "PATCH", body: Object.fromEntries(form.entries()) }));
      toast("Байгууллага шинэчлэгдлээ.");
    } catch (error) { catchError(error, toast); }
  }

  async function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await changePassword(Object.fromEntries(form.entries()));
      toast("Нууц үг солигдлоо.");
    } catch (error) { catchError(error, toast); }
  }

  if (!org || !me) return <div className="page">Ачаалж байна…</div>;
  return (
    <div className="page">
      <div className="page-head"><div><p className="muted">{me.organization.timezone} · {me.organization.currency}</p><h1>Тохиргоо</h1></div></div>
      <div className="grid-2">
        <form className="card" onSubmit={saveOrg} style={{ display: "grid", gap: 8 }}>
          <h2>Байгууллага</h2>
          {!me.permissions.org_settings && <p className="muted">Зөвхөн CEO болон Super Admin засна.</p>}
          <Field label="Нэр"><input name="name" defaultValue={org.name} disabled={!me.permissions.org_settings} /></Field>
          <Field label="Имэйл"><input name="email" defaultValue={org.email} disabled={!me.permissions.org_settings} /></Field>
          <Field label="Утас"><input name="phone" defaultValue={org.phone} disabled={!me.permissions.org_settings} /></Field>
          <Field label="Хаяг"><input name="address" defaultValue={org.address} disabled={!me.permissions.org_settings} /></Field>
          {me.permissions.org_settings && <button className="btn" type="submit">Хадгалах</button>}
        </form>
        <form className="card" onSubmit={password} style={{ display: "grid", gap: 8 }}>
          <h2>Нууц үг</h2>
          <Field label="Одоогийн"><input name="current_password" type="password" required /></Field>
          <Field label="Шинэ"><input name="password" type="password" minLength={12} required /></Field>
          <Field label="Давтах"><input name="password_confirm" type="password" minLength={12} required /></Field>
          <button className="btn" type="submit">Солих</button>
          <p className="muted">Энэ орчинд TOTP 2FA холбогдоогүй. Нууц үг Argon2id, 12+ тэмдэгт.</p>
        </form>
      </div>
      {me.permissions.audit && (
        <>
          <article className="card">
            <div className="page-head"><h2>Бүртгэлийн хүсэлт</h2>
              <button className="btn ghost" onClick={async () => {
                try {
                  await api("/settings/backups/", { method: "POST", body: {} });
                  toast("Нөөцлөлт үүслээ.");
                  setBackups((await api<{ results: typeof backups }>("/settings/backups/")).results);
                } catch (error) { catchError(error, toast); }
              }}>Нөөцлөх</button>
            </div>
            {requests.filter((row) => row.status === "pending").length === 0 && <p className="muted">Хүлээгдэж буй хүсэлт алга.</p>}
            {requests.filter((row) => row.status === "pending").map((row) => (
              <p key={row.id}>{row.name} · {row.email}
                <button className="btn" onClick={async () => {
                  await api(`/settings/registration-requests/${row.id}/approve/`, { method: "POST", body: { role: "employee" } });
                  toast("Ажилтан эрхээр зөвшөөрлөө.");
                  refresh();
                  setRequests((await api<{ results: typeof requests }>("/settings/registration-requests/")).results);
                }}>Ажилтан</button>
                <button className="btn ghost" onClick={async () => {
                  await api(`/settings/registration-requests/${row.id}/reject/`, { method: "POST", body: { reason: "Одоогоор баг дүүрсэн." } });
                  setRequests((await api<{ results: typeof requests }>("/settings/registration-requests/")).results);
                }}>Татгалзах</button>
              </p>
            ))}
            <h3>Нөөц</h3>
            {backups.map((row) => <p key={row.id} className="muted">{row.created_at.slice(0, 16)} · {row.path}</p>)}
          </article>
          <article className="card table-wrap">
            <h2>Audit</h2>
            <table>
              <tbody>
                {audit.map((row) => <tr key={row.id}><td>{row.created_at.slice(0, 16).replace("T", " ")}</td><td>{row.actor}</td><td>{row.action}</td><td>{row.message}</td></tr>)}
              </tbody>
            </table>
          </article>
        </>
      )}
    </div>
  );
}
