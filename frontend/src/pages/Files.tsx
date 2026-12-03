import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Grid3X3, List, Search } from "lucide-react";
import { useBrand } from "../brand";
import {
  createExternalLink,
  downloadAttachment,
  listAttachments,
  listDirectoryClients,
  listProjects,
  previewAttachment,
  shareAttachment,
  type AttachmentListRow,
} from "../lib/data";
import { mn } from "../lib/mn";
import { useT } from "../lib/i18n";
import { catchError, useApp } from "../App";
import { GoldenRetrieverUploader } from "../components/GoldenRetrieverUploader";
import { Field, Modal } from "../ui";

type FileRow = AttachmentListRow;
type ClientOption = { id: string; name: string; brand_ids: string[] };

function FileNameLabel({ name }: { name: string }) {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) {
    return <strong className="filename-truncate" title={name}>{name}</strong>;
  }
  return (
    <strong className="filename-split" title={name}>
      <span className="filename-base">{name.slice(0, dot)}</span>
      <span className="filename-ext">{name.slice(dot)}</span>
    </strong>
  );
}

export function FilesPage() {
  const { me, toast } = useApp();
  const t = useT();
  const { matches, isAll } = useBrand();
  const [params] = useSearchParams();
  const projectFilter = params.get("project") || "";
  const projectIdParam = params.get("projectId") || "";
  const [rows, setRows] = useState<FileRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [uploadProjectId, setUploadProjectId] = useState<string | null>(projectIdParam || null);
  const [preview, setPreview] = useState<{
    id: string;
    name: string;
    url: string;
    mime?: string;
    revoke?: () => void;
  } | null>(null);
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const previewRequest = useRef(0);

  function closePreview() {
    previewRequest.current += 1;
    previewRef.current?.revoke?.();
    setPreview(null);
  }

  async function openPreview(row: FileRow) {
    if (row.kind === "link") {
      window.open(row.url, "_blank", "noopener,noreferrer");
      return;
    }
    const request = ++previewRequest.current;
    try {
      const signed = await previewAttachment(row.id);
      if (request !== previewRequest.current) {
        signed.revoke?.();
        return;
      }
      previewRef.current?.revoke?.();
      setPreview({
        id: row.id,
        name: row.name,
        url: signed.url,
        mime: signed.mime || row.mime,
        revoke: signed.revoke,
      });
    } catch (err) {
      if (request !== previewRequest.current) return;
      catchError(err, toast);
    }
  }

  useEffect(() => {
    return () => {
      previewRequest.current += 1;
      previewRef.current?.revoke?.();
    };
  }, []);

  async function load() {
    setLoading(true);
    setError("");
    try {
      setRows(await listAttachments());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : mn.toast.error);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    listDirectoryClients()
      .then((clients) => setClients(clients as ClientOption[]))
      .catch(() => undefined);
    listProjects()
      .then((listed) => {
        setProjects(listed.map((row) => ({ id: row.id, name: row.name })));
        if (projectIdParam) {
          setUploadProjectId(projectIdParam);
          return;
        }
        if (projectFilter) {
          const match = listed.find((row) => row.name.toLowerCase() === projectFilter.toLowerCase());
          setUploadProjectId(match?.id || null);
        }
      })
      .catch(() => undefined);
  }, [projectFilter, projectIdParam]);

  const visible = useMemo(() => {
    const brandScoped = rows.filter((row) => isAll || matches(row.brand_name));
    const projectScoped = projectIdParam
      ? brandScoped.filter((row) => row.project_id === projectIdParam)
      : projectFilter
        ? brandScoped.filter((row) => (row.project_name || "").toLowerCase() === projectFilter.toLowerCase())
        : brandScoped;
    const q = query.trim().toLowerCase();
    if (!q) return projectScoped;
    return projectScoped.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        (row.project_name || "").toLowerCase().includes(q) ||
        (row.uploader?.name || "").toLowerCase().includes(q),
    );
  }, [rows, matches, isAll, projectFilter, query]);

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
      void load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t("nav.materials")}</h1>
          {projectFilter ? <p className="muted">{projectFilter}</p> : null}
        </div>
        <button
          className="btn copper"
          onClick={async () => {
            setProjects(await listProjects());
            setOpen(true);
          }}
        >
          {mn.action.addLink}
        </button>
      </div>

      <div className="card">
        <label className="field" style={{ marginBottom: 12 }}>
          <span>{mn.field.project}</span>
          <select
            value={uploadProjectId || ""}
            onChange={(event) => setUploadProjectId(event.target.value || null)}
            aria-label={mn.field.project}
          >
            <option value="">—</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <GoldenRetrieverUploader
          projectId={uploadProjectId}
          onUploaded={() => {
            toast(mn.toast.uploaded);
            void load();
          }}
          onToast={(text, bad) => toast(text, bad)}
        />
      </div>

      <div className="mementos-materials-toolbar">
        <label className="mementos-search-field">
          <Search size={16} aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Материал хайх…"
            aria-label="Материал хайх"
          />
        </label>
        <div className="mementos-view-toggle" role="group" aria-label="Харах хэлбэр">
          <button type="button" className={view === "grid" ? "active" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")}>
            <Grid3X3 size={16} />
          </button>
          <button type="button" className={view === "list" ? "active" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>
            <List size={16} />
          </button>
        </div>
      </div>

      {loading ? <div className="card empty" role="status">{mn.toast.loading}</div> : null}
      {error ? <div className="card mementos-form-error" role="alert">{error}</div> : null}

      {!loading && !error && view === "grid" && (
        <div className="mementos-materials-grid">
          {visible.map((row) => (
            <article key={row.id} className="mementos-material-card">
              <div className="mementos-material-icon" aria-hidden="true">{row.kind === "link" ? "↗" : "📄"}</div>
              <FileNameLabel name={row.name} />
              <span className="muted" title={row.project_name || undefined}>{row.project_name || "—"}</span>
              <span className="muted" title={row.uploader?.name || undefined}>{row.uploader?.name || "—"}</span>
              <div className="mementos-material-actions">
                {row.kind === "link" ? (
                  <a href={row.url} target="_blank" rel="noreferrer" className="btn ghost">
                    {t("action.preview")}
                  </a>
                ) : (
                  <>
                    <button type="button" className="btn ghost" onClick={() => void openPreview(row)}>
                      {t("action.preview")}
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => downloadAttachment(row.id, row.name).catch((err) => catchError(err, toast))}
                    >
                      {mn.action.download}
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
          {visible.length === 0 && <div className="empty">{mn.empty.materials}</div>}
        </div>
      )}

      {!loading && !error && view === "list" && (
        <div className="card table-wrap table-scroll">
          <table className="table" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th>{mn.field.name}</th>
                <th>{mn.nav.projects}</th>
                <th>Хэн</th>
                <th>{mn.action.share}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.kind === "link" ? (
                      <a href={row.url} target="_blank" rel="noreferrer" title={row.name} className="filename-truncate" style={{ display: "inline-block", maxWidth: "32ch" }}>
                        {row.name}
                      </a>
                    ) : (
                      <button type="button" className="btn ghost" title={row.name} onClick={() => void openPreview(row)}>
                        <FileNameLabel name={row.name} />
                      </button>
                    )}
                  </td>
                  <td className="truncate-1" title={row.project_name || undefined}>{row.project_name}</td>
                  <td className="truncate-1" title={row.uploader.name}>{row.uploader.name}</td>
                  <td>
                    {row.shared.map((user) => user.name).join(", ") || "—"}
                    {me?.permissions.manage &&
                      clients.some((client) => row.brand_id && client.brand_ids.includes(row.brand_id)) && (
                        <>
                          <select
                            value={pick[row.id] || ""}
                            onChange={(event) => setPick({ ...pick, [row.id]: event.target.value })}
                            aria-label="Харилцагч"
                          >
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
                                toast("Харилцагч сонгоно уу.", true);
                                return;
                              }
                              try {
                                await shareAttachment(row.id, userId);
                                toast(mn.toast.shared);
                                void load();
                              } catch (err) {
                                catchError(err, toast);
                              }
                            }}
                          >
                            {mn.action.share}
                          </button>
                        </>
                      )}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={4} className="empty">
                    {mn.empty.materials}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <Modal title={mn.action.addLink} onClose={() => setOpen(false)}>
          <form onSubmit={addLink} style={{ display: "grid", gap: 10 }}>
            <Field label={mn.field.name}>
              <input name="name" required />
            </Field>
            <Field label={mn.field.url}>
              <input name="url" type="url" required placeholder="https://" />
            </Field>
            <Field label={mn.field.project}>
              <select name="project_id">
                <option value="">—</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </Field>
            <button className="btn" type="submit">
              {mn.action.save}
            </button>
          </form>
        </Modal>
      )}

      {preview && (
        <Modal title={preview.name} onClose={closePreview}>
          <div className="file-preview">
            {(preview.mime || "").startsWith("image/") ? (
              <img src={preview.url} alt={preview.name} />
            ) : (preview.mime || "").includes("pdf") ? (
              <iframe title={preview.name} src={preview.url} />
            ) : (
              <p className="muted">{t("materials.previewUnavailable")}</p>
            )}
            <button
              className="btn"
              type="button"
              onClick={() => downloadAttachment(preview.id, preview.name).catch((err) => catchError(err, toast))}
            >
              {mn.action.download}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
