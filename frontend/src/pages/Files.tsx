import { FormEvent, useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../api";
import { useBrand } from "../brand";
import { deleteAttachment, downloadAttachment, listAttachments, listProjects, type AttachmentListRow } from "../lib/data";
import { catchError, useApp } from "../App";
import { GoldenRetrieverUploader } from "../components/GoldenRetrieverUploader";
import { Field, Modal, PageHeader } from "../ui";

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

  async function load() {
    setRows(await listAttachments());
  }

  useEffect(() => {
    load();
    api<{ clients: ClientOption[] }>("/directory/")
      .then((data) => setClients(data.clients))
      .catch(() => undefined);
  }, []);

  const visible = useMemo(
    () => rows.filter((row) => isAll || matches(row.brand_name)),
    [rows, matches, isAll],
  );

  async function addLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/attachments/external-link/", { method: "POST", body: Object.fromEntries(form.entries()) });
      setOpen(false);
      toast("Холбоос нэмэгдлээ.");
      load();
    } catch (error) {
      catchError(error, toast);
    }
  }

  async function removeFile(row: FileRow) {
    if (!window.confirm(`«${row.name}»-г устгах уу?`)) return;
    try {
      await deleteAttachment(row.id);
      toast("Материал устгагдлаа.");
      await load();
    } catch (error) {
      catchError(error, toast);
    }
  }

  return (
    <div className="page page-wide">
      <PageHeader title="Материал" lede="50 MB хүртэл · HTTPS холбоос">
        <button
          className="btn copper"
          onClick={async () => {
            setProjects(await listProjects());
            setOpen(true);
          }}
        >
          Холбоос
        </button>
      </PageHeader>

      <div className="card gr-shell">
        <GoldenRetrieverUploader
          onUploaded={() => {
            void load();
          }}
          onToast={(text, bad) => toast(text, bad)}
        />
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Нэр</th>
              <th>Төсөл</th>
              <th>Хэн</th>
              <th>Хуваалт</th>
              <th aria-label="Үйлдэл" />
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.kind === "link" ? (
                    <a href={row.url} target="_blank" rel="noreferrer">
                      {row.name}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => downloadAttachment(row.id, row.name).catch((error) => catchError(error, toast))}
                    >
                      {row.name}
                    </button>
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
                        {clients
                          .filter((client) => row.brand_id && client.brand_ids.includes(row.brand_id))
                          .map((client) => (
                            <option key={client.id} value={client.id}>
                              {client.name}
                            </option>
                          ))}
                      </select>
                      <button
                        className="btn ghost"
                        type="button"
                        onClick={async () => {
                          const userId = pick[row.id];
                          if (!userId) {
                            toast("Харилцагчаа сонгоно уу.");
                            return;
                          }
                          try {
                            await api(`/attachments/${row.id}/share/`, { method: "POST", body: { user_id: userId } });
                            toast("Харилцагчид хуваалцлаа.");
                            load();
                          } catch (error) {
                            catchError(error, toast);
                          }
                        }}
                      >
                        Хуваалцах
                      </button>
                    </>
                  )}
                </td>
                <td>
                  <button
                    type="button"
                    className="btn ghost icon-only"
                    aria-label={`${row.name} устгах`}
                    title="Устгах"
                    onClick={() => void removeFile(row)}
                  >
                    <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} className="empty">
                  Энэ брэндийн материал алга.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {open && (
        <Modal title="Гадаад холбоос" onClose={() => setOpen(false)}>
          <form onSubmit={addLink} style={{ display: "grid", gap: 10 }}>
            <Field label="Нэр">
              <input name="name" required />
            </Field>
            <Field label="HTTPS">
              <input name="url" type="url" required placeholder="https://" />
            </Field>
            <Field label="Төсөл">
              <select name="project_id">
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </Field>
            <button className="btn" type="submit">
              Нэмэх
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
