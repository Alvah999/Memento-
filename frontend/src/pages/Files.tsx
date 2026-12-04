import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, Grid3X3, List, MoreHorizontal, Pencil, Search, Trash2 } from "lucide-react";
import { useBrand } from "../brand";
import {
  createExternalLink,
  deleteAttachment,
  downloadAttachment,
  listAttachments,
  listDirectoryClients,
  listProjects,
  previewAttachment,
  renameAttachment,
  shareAttachment,
  type AttachmentListRow,
} from "../lib/data";
import { mn } from "../lib/mn";
import { catchError, useApp } from "../App";
import { canManage } from "../lib/authz";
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

function fileTypeBucket(row: FileRow): string {
  const mime = (row.mime || "").toLowerCase();
  const name = row.name.toLowerCase();
  if (row.kind === "link") return "link";
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/.test(name)) return "image";
  if (mime.includes("pdf") || name.endsWith(".pdf")) return "pdf";
  if (mime.includes("sheet") || mime.includes("excel") || /\.(xlsx?|csv)$/.test(name)) return "sheet";
  if (mime.includes("word") || /\.(docx?|rtf)$/.test(name)) return "doc";
  if (mime.startsWith("video/") || /\.(mp4|mov|webm)$/.test(name)) return "video";
  return "other";
}

export function FilesPage() {
  const { me, toast } = useApp();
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
  const [typeFilter, setTypeFilter] = useState("all");
  const [uploaderFilter, setUploaderFilter] = useState("all");
  const [projectSelect, setProjectSelect] = useState(projectIdParam || "");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; name: string; url: string; mime?: string } | null>(null);
  const [renameFor, setRenameFor] = useState<FileRow | null>(null);
  const [renameValue, setRenameValue] = useState("");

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
          setProjectSelect(projectIdParam);
          return;
        }
        if (projectFilter) {
          const match = listed.find((row) => row.name.toLowerCase() === projectFilter.toLowerCase());
          setUploadProjectId(match?.id || null);
          setProjectSelect(match?.id || "");
        }
      })
      .catch(() => undefined);
  }, [projectFilter, projectIdParam]);

  const uploaders = useMemo(() => {
    const names = new Set<string>();
    for (const row of rows) {
      if (row.uploader?.name) names.add(row.uploader.name);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const visible = useMemo(() => {
    const brandScoped = rows.filter((row) => isAll || matches(row.brand_name));
    const projectScoped = projectSelect
      ? brandScoped.filter((row) => row.project_id === projectSelect)
      : projectFilter
        ? brandScoped.filter((row) => (row.project_name || "").toLowerCase() === projectFilter.toLowerCase())
        : brandScoped;
    const typeScoped =
      typeFilter === "all" ? projectScoped : projectScoped.filter((row) => fileTypeBucket(row) === typeFilter);
    const uploaderScoped =
      uploaderFilter === "all"
        ? typeScoped
        : typeScoped.filter((row) => (row.uploader?.name || "") === uploaderFilter);
    const q = query.trim().toLowerCase();
    if (!q) return uploaderScoped;
    return uploaderScoped.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        (row.project_name || "").toLowerCase().includes(q) ||
        (row.uploader?.name || "").toLowerCase().includes(q) ||
        (row.brand_name || "").toLowerCase().includes(q),
    );
  }, [rows, matches, isAll, projectFilter, projectSelect, query, typeFilter, uploaderFilter]);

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

  async function openPreview(row: FileRow) {
    try {
      if (row.kind === "link") {
        window.open(row.url, "_blank", "noopener,noreferrer");
        return;
      }
      const signed = await previewAttachment(row.id);
      setPreview({ id: row.id, name: row.name, url: signed.url, mime: signed.mime || row.mime });
      setMenuFor(null);
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onRename() {
    if (!renameFor) return;
    try {
      await renameAttachment(renameFor.id, renameValue.trim());
      setRenameFor(null);
      toast(mn.toast.saved);
      void load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onDelete(row: FileRow) {
    if (!window.confirm(`«${row.name}» устгах уу?`)) return;
    try {
      await deleteAttachment(row.id);
      setMenuFor(null);
      toast(mn.toast.saved);
      void load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  function FileMenu({ row }: { row: FileRow }) {
    const open = menuFor === row.id;
    return (
      <div className="file-menu">
        <button
          type="button"
          className="btn ghost"
          aria-label="Цэс"
          aria-expanded={open}
          onClick={() => setMenuFor(open ? null : row.id)}
        >
          <MoreHorizontal size={16} />
        </button>
        {open ? (
          <div className="file-menu-pop" role="menu">
            <button type="button" role="menuitem" onClick={() => openPreview(row)}>
              <Eye size={14} /> Урьдчилан харах
            </button>
            {row.kind !== "link" ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => downloadAttachment(row.id, row.name).catch((err) => catchError(err, toast))}
              >
                {mn.action.download}
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRenameFor(row);
                setRenameValue(row.name);
                setMenuFor(null);
              }}
            >
              <Pencil size={14} /> Нэр солих
            </button>
            <button type="button" role="menuitem" className="danger" onClick={() => onDelete(row)}>
              <Trash2 size={14} /> Устгах
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{mn.nav.materials}</h1>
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
        <select value={projectSelect} onChange={(event) => setProjectSelect(event.target.value)} aria-label="Төсөл шүүх">
          <option value="">Бүх төсөл</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </select>
        <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Төрөл">
          <option value="all">Бүх төрөл</option>
          <option value="image">Зураг</option>
          <option value="pdf">PDF</option>
          <option value="doc">Баримт</option>
          <option value="sheet">Хүснэгт</option>
          <option value="video">Видео</option>
          <option value="link">Холбоос</option>
          <option value="other">Бусад</option>
        </select>
        <select value={uploaderFilter} onChange={(event) => setUploaderFilter(event.target.value)} aria-label="Байршуулагч">
          <option value="all">Бүх хүн</option>
          {uploaders.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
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
              <div className="mementos-material-icon" aria-hidden="true">{row.kind === "link" ? "↗" : fileTypeBucket(row) === "image" ? "▣" : "📄"}</div>
              <FileNameLabel name={row.name} />
              <span className="muted" title={row.project_name || undefined}>{row.project_name || "—"}</span>
              <span className="muted" title={row.uploader?.name || undefined}>{row.uploader?.name || "—"}</span>
              <div className="mementos-material-actions">
                <button type="button" className="btn ghost" onClick={() => openPreview(row)}>
                  Урьдчилан
                </button>
                <FileMenu row={row} />
              </div>
            </article>
          ))}
          {visible.length === 0 && <div className="empty">{mn.empty.materials}</div>}
        </div>
      )}

      {!loading && !error && view === "list" && (
        <div className="card table-wrap table-scroll">
          <table className="table" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th>{mn.field.name}</th>
                <th>{mn.nav.projects}</th>
                <th>Брэнд</th>
                <th>Хэн</th>
                <th>{mn.action.share}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td>
                    <button type="button" className="btn ghost" title={row.name} onClick={() => openPreview(row)}>
                      <FileNameLabel name={row.name} />
                    </button>
                  </td>
                  <td className="truncate-1" title={row.project_name || undefined}>{row.project_name}</td>
                  <td className="truncate-1" title={row.brand_name || undefined}>{row.brand_name || "—"}</td>
                  <td className="truncate-1" title={row.uploader.name}>{row.uploader.name}</td>
                  <td>
                    {row.shared.map((user) => user.name).join(", ") || "—"}
                    {canManage(me) &&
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
                  <td><FileMenu row={row} /></td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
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

      {renameFor && (
        <Modal title="Нэр солих" onClose={() => setRenameFor(null)}>
          <Field label={mn.field.name}>
            <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} required />
          </Field>
          <button className="btn" type="button" onClick={() => void onRename()}>{mn.action.save}</button>
        </Modal>
      )}

      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(null)}>
          <div className="file-preview">
            {(preview.mime || "").startsWith("image/") ? (
              <img src={preview.url} alt={preview.name} />
            ) : (preview.mime || "").includes("pdf") ? (
              <iframe title={preview.name} src={preview.url} />
            ) : (
              <p className="muted">Урьдчилан харах боломжгүй. Татаж авна уу.</p>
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
