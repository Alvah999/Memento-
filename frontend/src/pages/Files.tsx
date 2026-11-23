import { FormEvent, useEffect, useMemo, useState } from "react";
import { api, download } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";
import { Field, Modal } from "../ui";

type FileRow = { id: string; name: string; kind: string; url: string; brand_id: string | null; brand_name: string | null; project_name: string | null; uploader: { name: string }; created_at: string; shared: { id: string; name: string }[] };
type ClientOption = { id: string; name: string; brand_ids: string[] };

export function FilesPage() {
  const { me, toast } = useApp();
  const { matches, isAll } = useBrand();
  const [rows, setRows] = useState<FileRow[]>([]);
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  async function load() { setRows((await api<{ results: FileRow[] }>("/attachments/")).results); }
  useEffect(() => { load(); api<{ clients: ClientOption[] }>("/directory/").then((data) => setClients(data.clients)); }, []);
  const visible = useMemo(() => rows.filter((row) => isAll || matches(row.brand_name)), [rows, matches, isAll]);

  async function addLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/attachments/external-link/", { method: "POST", body: Object.fromEntries(form.entries()) });
      setOpen(false);
      toast("Холбоос нэмэгдлээ.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await api("/attachments/upload/", { method: "POST", form });
      formElement.reset();
      toast("Файл орлоо.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div><p className="muted">50 MB хүртэл · HTTPS холбоос</p><h1>Материал</h1></div>
        <button className="btn copper" onClick={async () => { setProjects((await api<{ results: { id: string; name: string }[] }>("/projects/")).results); setOpen(true); }}>Холбоос</button>
      </div>
      <form className="card composer" onSubmit={upload}>
        <input name="file" type="file" required />
        <input name="name" placeholder="Нэр" required />
        <button className="btn" type="submit">Оруулах</button>
      </form>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Нэр</th><th>Төсөл</th><th>Хэн</th><th>Хуваалт</th></tr></thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.kind === "link" ? (
                    <a href={row.url} target="_blank" rel="noreferrer">{row.name}</a>
                  ) : (
                    <button type="button" className="btn ghost" onClick={() => download(`/attachments/${row.id}/download/`, row.name).catch((error) => catchError(error, toast))}>{row.name}</button>
                  )}
                </td>
                <td>{row.project_name}</td>
                <td>{row.uploader.name}</td>
                <td>
                  {row.shared.map((user) => user.name).join(", ") || "Дотоод"}
                  {me?.permissions.manage && clients.some((client) => row.brand_id && client.brand_ids.includes(row.brand_id)) && (
                    <>
                      <select value={pick[row.id] || ""} onChange={(event) => setPick({ ...pick, [row.id]: event.target.value })}>
                        <option value="">Харилцагч</option>
                        {clients.filter((client) => row.brand_id && client.brand_ids.includes(row.brand_id)).map((client) => (
                          <option key={client.id} value={client.id}>{client.name}</option>
                        ))}
                      </select>
                      <button className="btn ghost" type="button" onClick={async () => {
                        const userId = pick[row.id];
                        if (!userId) {
                          toast("Харилцагчаа сонгоно уу.");
                          return;
                        }
                        try {
                          await api(`/attachments/${row.id}/share/`, { method: "POST", body: { user_id: userId } });
                          toast("Харилцагчид хуваалцлаа.");
                          load();
                        } catch (error) { catchError(error, toast); }
                      }}>Хуваалцах</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {visible.length === 0 && <tr><td colSpan={4} className="empty">Энэ брэндийн материал алга.</td></tr>}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title="Гадаад холбоос" onClose={() => setOpen(false)}>
          <form onSubmit={addLink} style={{ display: "grid", gap: 10 }}>
            <Field label="Нэр"><input name="name" required /></Field>
            <Field label="HTTPS"><input name="url" type="url" required placeholder="https://" /></Field>
            <Field label="Төсөл"><select name="project_id">{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></Field>
            <button className="btn" type="submit">Нэмэх</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
