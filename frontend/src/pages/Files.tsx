import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, Grid3X3, List, MoreHorizontal, Pencil, Search, Trash2 } from "lucide-react";
import { useBrand } from "../brand";
import { ApiError } from "../api";
import { dataBackend } from "../lib/supabase/client";
import {
  createExternalLink,
  deleteAttachment,
  downloadAttachment,
  listAttachments,
  listProjects,
  previewAttachment,
  renameAttachment,
  type AttachmentListRow,
} from "../lib/data";
import { useLocale } from "../lib/i18n";
import { catchError, useApp } from "../App";
import { GoldenRetrieverUploader } from "../components/GoldenRetrieverUploader";
import { Field, Modal } from "../ui";

type FileRow = AttachmentListRow;
const materialLabels = {
  mn: { rename: "Нэр солих", search: "Материал хайх", allProjects: "Бүх төсөл", type: "Төрөл", allTypes: "Бүх төрөл",
    image: "Зураг", doc: "Баримт", sheet: "Хүснэгт", video: "Видео", link: "Холбоос", other: "Бусад",
    uploader: "Байршуулагч", allPeople: "Бүх хүн", view: "Харах хэлбэр", grid: "Зургийн цомог", list: "Жагсаалт",
    noPreview: "Урьдчилан харах боломжгүй. Татаж авна уу.", deletePrompt: (name: string) => `«${name}» устгах уу?`,
    trash: "Хогийн сав руу зөөх", trashPrompt: (name: string) => `«${name}»-г хогийн сав руу зөөх үү?`,
    inUse: "Энэ материал өөр бүртгэлд холбогдсон байна." },
  en: { rename: "Rename", search: "Search materials", allProjects: "All projects", type: "Type", allTypes: "All types",
    image: "Image", doc: "Document", sheet: "Spreadsheet", video: "Video", link: "Link", other: "Other",
    uploader: "Uploader", allPeople: "Everyone", view: "View", grid: "Gallery", list: "List",
    noPreview: "Preview unavailable. Download the file to open it.", deletePrompt: (name: string) => `Delete “${name}”?`,
    trash: "Move to Trash", trashPrompt: (name: string) => `Move “${name}” to Trash?`,
    inUse: "This material is linked to another record." },
};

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
  const { locale, t } = useLocale();
  const copy = materialLabels[locale];
  const { brands, matchesId } = useBrand();
  const native = dataBackend() === "supabase";
  const [params] = useSearchParams();
  const projectFilter = params.get("project") || "";
  const projectIdParam = params.get("projectId") || "";
  const [rows, setRows] = useState<FileRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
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
      setError(reason instanceof Error ? reason.message : t("toast.error"));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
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
    const brandScoped = rows.filter((row) => matchesId(row.brand_id));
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
  }, [rows, matchesId, projectFilter, projectSelect, query, typeFilter, uploaderFilter]);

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
      toast(t("toast.saved"));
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
      toast(t("toast.saved"));
      void load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onDelete(row: FileRow) {
    if (!window.confirm((native ? copy.trashPrompt : copy.deletePrompt)(row.name))) return;
    try {
      await deleteAttachment(row.id);
      setMenuFor(null);
      toast(t("toast.saved"));
      void load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "material_in_use") toast(copy.inUse, true);
      else catchError(err, toast);
    }
  }

  function FileMenu({ row }: { row: FileRow }) {
    const open = menuFor === row.id;
    const canEdit = me?.role === "super_admin" || me?.role === "ceo" ||
      me?.id === row.uploader.id ||
      (me?.role === "manager" && brands.some(({ id }) => id === row.brand_id));
    return (
      <div className="file-menu">
        <button
          type="button"
          className="btn ghost"
          aria-label={t("nav.menu")}
          aria-expanded={open}
          onClick={() => setMenuFor(open ? null : row.id)}
        >
          <MoreHorizontal size={16} />
        </button>
        {open ? (
          <div className="file-menu-pop" role="menu">
            <button type="button" role="menuitem" onClick={() => openPreview(row)}>
              <Eye size={14} /> {t("action.preview")}
            </button>
            {row.kind !== "link" ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => downloadAttachment(row.id, row.name).catch((err) => catchError(err, toast))}
              >
                {t("action.download")}
              </button>
            ) : null}
            {canEdit && <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRenameFor(row);
                setRenameValue(row.name);
                setMenuFor(null);
              }}
            >
              <Pencil size={14} /> {copy.rename}
            </button>}
            {canEdit && (!native || !row.task_id) && <button type="button" role="menuitem" className="danger" onClick={() => onDelete(row)}>
              <Trash2 size={14} /> {native ? copy.trash : t("action.delete")}
            </button>}
          </div>
        ) : null}
      </div>
    );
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
          {t("action.addLink")}
        </button>
      </div>

      <div className="card">
        <label className="field" style={{ marginBottom: 12 }}>
          <span>{t("field.project")}</span>
          <select
            value={uploadProjectId || ""}
            onChange={(event) => setUploadProjectId(event.target.value || null)}
            aria-label={t("field.project")}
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
            placeholder={copy.search}
            aria-label={copy.search}
          />
        </label>
        <select value={projectSelect} onChange={(event) => setProjectSelect(event.target.value)} aria-label={t("field.project")}>
          <option value="">{copy.allProjects}</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </select>
        <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label={copy.type}>
          <option value="all">{copy.allTypes}</option>
          <option value="image">{copy.image}</option>
          <option value="pdf">PDF</option>
          <option value="doc">{copy.doc}</option>
          <option value="sheet">{copy.sheet}</option>
          <option value="video">{copy.video}</option>
          <option value="link">{copy.link}</option>
          <option value="other">{copy.other}</option>
        </select>
        <select value={uploaderFilter} onChange={(event) => setUploaderFilter(event.target.value)} aria-label={copy.uploader}>
          <option value="all">{copy.allPeople}</option>
          {uploaders.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
        <div className="mementos-view-toggle" role="group" aria-label={copy.view}>
          <button type="button" className={view === "grid" ? "active" : ""} aria-label={copy.grid} aria-pressed={view === "grid"} onClick={() => setView("grid")}>
            <Grid3X3 size={16} />
          </button>
          <button type="button" className={view === "list" ? "active" : ""} aria-label={copy.list} aria-pressed={view === "list"} onClick={() => setView("list")}>
            <List size={16} />
          </button>
        </div>
      </div>

      {loading ? <div className="card empty" role="status">{t("toast.loading")}</div> : null}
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
                  {t("action.preview")}
                </button>
                <FileMenu row={row} />
              </div>
            </article>
          ))}
          {visible.length === 0 && <div className="empty">{t("empty.materials")}</div>}
        </div>
      )}

      {!loading && !error && view === "list" && (
        <div className="card table-wrap table-scroll">
          <table className="table" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th>{t("field.name")}</th>
                <th>{t("nav.projects")}</th>
                <th>{t("field.brand")}</th>
                <th>{copy.uploader}</th>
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
                  <td><FileMenu row={row} /></td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty">
                    {t("empty.materials")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <Modal title={t("action.addLink")} onClose={() => setOpen(false)}>
          <form onSubmit={addLink} style={{ display: "grid", gap: 10 }}>
            <Field label={t("field.name")}>
              <input name="name" required />
            </Field>
            <Field label={t("field.url")}>
              <input name="url" type="url" required placeholder="https://" />
            </Field>
            <Field label={t("field.project")}>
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
              {t("action.save")}
            </button>
          </form>
        </Modal>
      )}

      {renameFor && (
        <Modal title={copy.rename} onClose={() => setRenameFor(null)}>
          <Field label={t("field.name")}>
            <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} required />
          </Field>
          <button className="btn" type="button" onClick={() => void onRename()}>{t("action.save")}</button>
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
              <p className="muted">{copy.noPreview}</p>
            )}
            <button
              className="btn"
              type="button"
              onClick={() => downloadAttachment(preview.id, preview.name).catch((err) => catchError(err, toast))}
            >
              {t("action.download")}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
