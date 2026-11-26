import { FormEvent, useEffect, useMemo, useState } from "react";
import { useBrand } from "../brand";
import {
  createExternalLink,
  downloadAttachment,
  listAttachments,
  listDirectoryClients,
  listProjects,
  shareAttachment,
  type AttachmentListRow,
} from "../lib/data";
import { mn } from "../lib/mn";
import { catchError, useApp } from "../App";
import { GoldenRetrieverUploader } from "../components/GoldenRetrieverUploader";
import { Field, Modal } from "../ui";

type FileRow = AttachmentListRow;
type ClientOption = { id: string; name: string; brand_ids: string[] };

export function FilesPage() {
  const { me, toast } = useApp();
  const { matches, isAll } = useBrand();
  const [rows, setRows] = useState<FileRow[]>([]);
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  async function load() { setRows(await listAttachments()); }
  useEffect(() => {
    load();
    listDirectoryClients()
      .then((clients) => setClients(clients as ClientOption[]))
      .catch(() => undefined);
  }, []);
  const visible = useMemo(() => rows.filter((row) => isAll || matches(row.brand_name)), [rows, matches, isAll]);

  async function addLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await createExternalLink({
        name: String(form.get("name") || ""),
        url: String(form.get("url") || ""),
        projectId: String(form.get("project_id") || "") || null,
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
        <h1>{mn.nav.materials}</h1>
        <button className="btn copper" onClick={async () => { setProjects(await listProjects()); setOpen(true); }}>{mn.action.addLink}</button>
      </div>
      <div className="card">
        <GoldenRetrieverUploader
          onUploaded={() => {
            toast(mn.toast.uploaded);
            void load();
          }}
          onToast={(text, bad) => toast(text, bad)}
        />
      </div>
      <div className="card table-wrap">
        <table>
          <thead><tr><th>{mn.field.name}</th><th>{mn.nav.projects}</th><th>Хэн</th><th>{mn.action.share}</th></tr></thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.kind === "link" ? (
                    <a href={row.url} target="_blank" rel="noreferrer">{row.name}</a>
                  ) : (
                    <button type="button" className="btn ghost" onClick={() => downloadAttachment(row.id, row.name).catch((error) => catchError(error, toast))}>{row.name}</button>
                  )}
                </td>
                <td>{row.project_name}</td>
                <td>{row.uploader.name}</td>
                <td>
                  {row.shared.map((user) => user.name).join(", ") || "—"}
                  {me?.permissions.manage && clients.some((client) => row.brand_id && client.brand_ids.includes(row.brand_id)) && (
                    <>
                      <select value={pick[row.id] || ""} onChange={(event) => setPick({ ...pick, [row.id]: event.target.value })} aria-label="Харилцагч">
                        <option value="">Харилцагч</option>
                        {clients.filter((client) => row.brand_id && client.brand_ids.includes(row.brand_id)).map((client) => (
                          <option key={client.id} value={client.id}>{client.name}</option>
                        ))}
                      </select>
                      <button className="btn ghost" type="button" onClick={async () => {
                        const userId = pick[row.id];
                        if (!userId) {
                          toast("Харилцагч сонгоно уу.", true);
                          return;
                        }
                        try {
                          await shareAttachment(row.id, userId);
                          toast(mn.toast.shared);
                          load();
                        } catch (error) { catchError(error, toast); }
                      }}>{mn.action.share}</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {visible.length === 0 && <tr><td colSpan={4} className="empty">{mn.empty.materials}</td></tr>}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title={mn.action.addLink} onClose={() => setOpen(false)}>
          <form onSubmit={addLink} style={{ display: "grid", gap: 10 }}>
            <Field label={mn.field.name}><input name="name" required /></Field>
            <Field label={mn.field.url}><input name="url" type="url" required placeholder="https://" /></Field>
            <Field label={mn.field.project}>
              <select name="project_id">
                <option value="">—</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </Field>
            <button className="btn" type="submit">{mn.action.save}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
