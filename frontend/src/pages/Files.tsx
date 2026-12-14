import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, Pencil, Share2, Trash2, FolderInput } from "lucide-react";
import { useBrand } from "../brand";
import { ApiError } from "../api";
import { dataBackend } from "../lib/supabase/client";
import {
  archiveMaterialFolder,
  createExternalLink,
  createMaterialFolder,
  deleteAttachment,
  downloadAttachment,
  listAttachments,
  listMaterialFolders,
  listPeople,
  listProjects,
  moveAttachment,
  previewAttachment,
  renameAttachment,
  renameMaterialFolder,
  shareAttachment,
  type AttachmentListRow,
} from "../lib/data";
import { useLocale } from "../lib/i18n";
import { catchError, useApp } from "../App";
import { uploadAttachmentWithProgress } from "../components/GoldenRetrieverUploader/uploadApi";
import { MaterialsView, type MaterialsLabels } from "../components/materials/MaterialsView";
import { Field, Modal } from "../ui";

type FileRow = AttachmentListRow;

function materialsLabels(locale: "mn" | "en"): MaterialsLabels {
  if (locale === "en") {
    return {
      title: "Materials",
      back: "Back",
      newFolder: "New folder",
      addFiles: "Add files",
      addLink: "Add link",
      search: "Search…",
      allFiles: "All files",
      images: "Images",
      videos: "Videos",
      pdf: "PDF",
      documents: "Documents",
      zip: "ZIP",
      sortDate: "By date",
      sortName: "By name",
      sortSize: "By size",
      sortType: "By type",
      files: "Files",
      name: "Name",
      size: "Size",
      date: "Date",
      empty: "No files.",
      drop: "Drag files here or browse",
      download: "Download",
      more: "More actions",
      folderActions: "{name} actions",
      fileCount: (n) => `${n} files`,
      downloadSelected: "Download selected",
    };
  }
  return {
    title: "Материал",
    back: "Буцах",
    newFolder: "Шинэ хавтас",
    addFiles: "Файл нэмэх",
    addLink: "Холбоос",
    search: "Хайх...",
    allFiles: "Бүх файл",
    images: "Зураг",
    videos: "Видео",
    pdf: "PDF",
    documents: "Баримт",
    zip: "ZIP",
    sortDate: "Огноогоор",
    sortName: "Нэрээр",
    sortSize: "Хэмжээгээр",
    sortType: "Төрлөөр",
    files: "Файлууд",
    name: "Нэр",
    size: "Хэмжээ",
    date: "Огноо",
    empty: "Файл байхгүй.",
    drop: "Файлаа чирж оруулах эсвэл сонгох",
    download: "Татах",
    more: "Бусад үйлдэл",
    folderActions: "{name} үйлдлүүд",
    fileCount: (n) => `${n} файл`,
    downloadSelected: "Сонгосонг татах",
  };
}

const copy = {
  mn: {
    rename: "Нэр солих",
    share: "Хуваалцах",
    move: "Зөөх",
    trash: "Хогийн сав руу зөөх",
    trashPrompt: (name: string) => `«${name}»-г хогийн сав руу зөөх үү?`,
    deletePrompt: (name: string) => `«${name}» устгах уу?`,
    inUse: "Энэ материал өөр бүртгэлд холбогдсон байна.",
    noPreview: "Урьдчилан харах боломжгүй. Татаж авна уу.",
    folderName: "Хавтасны нэр",
    archiveFolder: "Хавтас архивлах",
    renameFolder: "Хавтас нэрлэх",
    version: "Хувилбар",
    pickPerson: "Хүн сонгох",
    pickFolder: "Хавтас сонгох",
    root: "Үндсэн",
  },
  en: {
    rename: "Rename",
    share: "Share",
    move: "Move",
    trash: "Move to Trash",
    trashPrompt: (name: string) => `Move “${name}” to Trash?`,
    deletePrompt: (name: string) => `Delete “${name}”?`,
    inUse: "This material is linked to another record.",
    noPreview: "Preview unavailable. Download the file to open it.",
    folderName: "Folder name",
    archiveFolder: "Archive folder",
    renameFolder: "Rename folder",
    version: "Version",
    pickPerson: "Choose person",
    pickFolder: "Choose folder",
    root: "Root",
  },
};

export function FilesPage() {
  const { me, toast } = useApp();
  const { locale, t } = useLocale();
  const labels = materialsLabels(locale);
  const text = copy[locale];
  const { brandId, brands, matchesId } = useBrand();
  const native = dataBackend() === "supabase";
  const [params] = useSearchParams();
  const projectIdParam = params.get("projectId") || "";
  const [rows, setRows] = useState<FileRow[]>([]);
  const [folders, setFolders] = useState<
    { id: string; name: string; brand_id: string; project_id: string | null; file_count: number }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [projects, setProjects] = useState<{ id: string; name: string; brand_id?: string }[]>([]);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [folderMenuFor, setFolderMenuFor] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; name: string; url: string; mime?: string; version?: number } | null>(
    null,
  );
  const [renameFor, setRenameFor] = useState<FileRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [folderCreateOpen, setFolderCreateOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderRename, setFolderRename] = useState<{ id: string; name: string } | null>(null);
  const [shareFor, setShareFor] = useState<FileRow | null>(null);
  const [shareUserId, setShareUserId] = useState("");
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [moveFor, setMoveFor] = useState<FileRow | null>(null);
  const [moveFolderId, setMoveFolderId] = useState("");
  const [uploading, setUploading] = useState(false);

  const activeBrandId = useMemo(() => {
    if (brandId && brandId !== "all") return brandId;
    return brands.find((row) => row.id !== "all")?.id || "";
  }, [brandId, brands]);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [attachments, folderRows, projectRows] = await Promise.all([
        listAttachments(),
        native ? listMaterialFolders(activeBrandId || null) : Promise.resolve([]),
        listProjects().catch(() => []),
      ]);
      setRows(attachments);
      setFolders(
        (folderRows || []).map((row) => ({
          id: String(row.id),
          name: String(row.name),
          brand_id: String(row.brand_id),
          project_id: row.project_id ? String(row.project_id) : null,
          file_count: Number(row.file_count || 0),
        })),
      );
      setProjects(
        projectRows.map((row) => ({
          id: row.id,
          name: row.name,
          brand_id: (row as { brand_id?: string }).brand_id || (row as { brand?: { id?: string } }).brand?.id,
        })),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("toast.error"));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [activeBrandId, projectIdParam]);

  useEffect(() => {
    listPeople()
      .then((data) =>
        setPeople(
          (data.results || []).map((person) => ({
            id: person.id,
            name: person.name || "—",
          })),
        ),
      )
      .catch(() => setPeople([]));
  }, []);

  const brandRows = useMemo(() => rows.filter((row) => matchesId(row.brand_id)), [rows, matchesId]);

  const visibleFolders = useMemo(
    () =>
      folders
        .filter((folder) => matchesId(folder.brand_id))
        .filter((folder) => !projectIdParam || folder.project_id === projectIdParam)
        .map((folder) => ({ id: folder.id, name: folder.name, count: folder.file_count })),
    [folders, matchesId, projectIdParam],
  );

  const visibleFiles = useMemo(() => {
    let scoped = brandRows;
    if (projectIdParam) scoped = scoped.filter((row) => row.project_id === projectIdParam);
    if (folderId) scoped = scoped.filter((row) => row.folder_id === folderId);
    else scoped = scoped.filter((row) => !row.folder_id);
    return scoped.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.mime || row.kind || "application/octet-stream",
      size: row.size || 0,
      updatedAt: row.created_at,
      version: row.version,
      kind: row.kind,
      projectName: row.project_name,
    }));
  }, [brandRows, folderId, projectIdParam]);

  const activeFolder = folders.find((folder) => folder.id === folderId) || null;

  async function onUpload(fileList: FileList) {
    if (!fileList.length) return;
    setUploading(true);
    try {
      for (const file of Array.from(fileList)) {
        const uploaded = await uploadAttachmentWithProgress(file, {
          name: file.name,
          projectId: activeFolder?.project_id || projectIdParam || null,
          onProgress: () => undefined,
        });
        if (folderId) {
          await moveAttachment(uploaded.id, folderId, activeFolder?.project_id || projectIdParam || null);
        }
      }
      toast(t("toast.saved"));
      await load();
    } catch (err) {
      catchError(err, toast);
    } finally {
      setUploading(false);
    }
  }

  async function openPreview(id: string) {
    const row = rows.find((item) => item.id === id);
    if (!row) return;
    try {
      if (row.kind === "link") {
        window.open(row.url, "_blank", "noopener,noreferrer");
        return;
      }
      const signed = await previewAttachment(row.id);
      setPreview({
        id: row.id,
        name: row.name,
        url: signed.url,
        mime: signed.mime || row.mime,
        version: row.version,
      });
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
      await load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onDelete(row: FileRow) {
    if (!window.confirm((native ? text.trashPrompt : text.deletePrompt)(row.name))) return;
    try {
      await deleteAttachment(row.id);
      setMenuFor(null);
      toast(t("toast.saved"));
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "material_in_use") toast(text.inUse, true);
      else catchError(err, toast);
    }
  }

  async function onCreateFolder() {
    if (!activeBrandId || !folderName.trim()) return;
    try {
      await createMaterialFolder(activeBrandId, folderName.trim(), projectIdParam || null);
      setFolderCreateOpen(false);
      setFolderName("");
      toast(t("toast.saved"));
      await load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onRenameFolder() {
    if (!folderRename) return;
    try {
      await renameMaterialFolder(folderRename.id, folderRename.name.trim());
      setFolderRename(null);
      toast(t("toast.saved"));
      await load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onArchiveFolder(id: string) {
    try {
      await archiveMaterialFolder(id, true);
      if (folderId === id) setFolderId(null);
      setFolderMenuFor(null);
      toast(t("toast.saved"));
      await load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onShare() {
    if (!shareFor || !shareUserId) return;
    try {
      await shareAttachment(shareFor.id, shareUserId);
      setShareFor(null);
      setShareUserId("");
      toast(t("toast.saved"));
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function onMove() {
    if (!moveFor) return;
    try {
      const target = moveFolderId || null;
      const folder = folders.find((row) => row.id === target);
      await moveAttachment(moveFor.id, target, folder?.project_id || moveFor.project_id);
      setMoveFor(null);
      setMoveFolderId("");
      toast(t("toast.saved"));
      await load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  async function addLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await createExternalLink({
        name: String(form.get("name") || ""),
        url: String(form.get("url") || ""),
        projectId: String(form.get("project_id") || "") || projectIdParam || activeFolder?.project_id || null,
        description: String(form.get("description") || ""),
      });
      setLinkOpen(false);
      toast(t("toast.saved"));
      await load();
    } catch (err) {
      catchError(err, toast);
    }
  }

  const menuRow = rows.find((row) => row.id === menuFor) || null;
  const canEditMenu =
    menuRow &&
    (me?.role === "super_admin" ||
      me?.role === "ceo" ||
      me?.id === menuRow.uploader.id ||
      (me?.role === "manager" && brands.some(({ id }) => id === menuRow.brand_id)));

  return (
    <div className="page">
      {loading ? (
        <div className="card empty" role="status">
          {t("toast.loading")}
        </div>
      ) : null}
      {error ? (
        <div className="card mementos-form-error" role="alert">
          {error}
        </div>
      ) : null}
      {uploading ? (
        <p className="muted" role="status">
          {t("toast.loading")}
        </p>
      ) : null}

      {!loading && !error ? (
        <MaterialsView
          labels={labels}
          folders={visibleFolders}
          files={visibleFiles}
          showFolders={!folderId}
          onBack={folderId ? () => setFolderId(null) : undefined}
          onOpenFolder={(id) => setFolderId(id)}
          onCreateFolder={() => setFolderCreateOpen(true)}
          onUpload={(files) => void onUpload(files)}
          onPreview={(id) => void openPreview(id)}
          onDownload={(id) => {
            const row = rows.find((item) => item.id === id);
            if (!row || row.kind === "link") return;
            void downloadAttachment(row.id, row.name).catch((err) => catchError(err, toast));
          }}
          onDownloadMany={(ids) => {
            void (async () => {
              for (const id of ids) {
                const row = rows.find((item) => item.id === id);
                if (!row || row.kind === "link") continue;
                await downloadAttachment(row.id, row.name).catch((err) => catchError(err, toast));
              }
            })();
          }}
          onFileMenu={(id) => setMenuFor((current) => (current === id ? null : id))}
          onFolderMenu={(id) => setFolderMenuFor((current) => (current === id ? null : id))}
          onAddLink={() => setLinkOpen(true)}
        />
      ) : null}

      {menuRow && menuFor ? (
        <Modal title={menuRow.name} onClose={() => setMenuFor(null)}>
          <div className="file-menu-pop materials-action-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => void openPreview(menuRow.id)}>
              <Eye size={14} /> {t("action.preview")}
            </button>
            {menuRow.kind !== "link" ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => downloadAttachment(menuRow.id, menuRow.name).catch((err) => catchError(err, toast))}
              >
                {t("action.download")}
              </button>
            ) : null}
            {canEditMenu ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setRenameFor(menuRow);
                  setRenameValue(menuRow.name);
                  setMenuFor(null);
                }}
              >
                <Pencil size={14} /> {text.rename}
              </button>
            ) : null}
            {canEditMenu ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShareFor(menuRow);
                  setMenuFor(null);
                }}
              >
                <Share2 size={14} /> {text.share}
              </button>
            ) : null}
            {canEditMenu ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoveFor(menuRow);
                  setMoveFolderId(menuRow.folder_id || "");
                  setMenuFor(null);
                }}
              >
                <FolderInput size={14} /> {text.move}
              </button>
            ) : null}
            {menuRow.version ? (
              <span className="muted" style={{ padding: "6px 10px", display: "block" }}>
                {text.version}: {menuRow.version}
              </span>
            ) : null}
            {canEditMenu && (!native || !menuRow.task_id) ? (
              <button type="button" role="menuitem" className="danger" onClick={() => void onDelete(menuRow)}>
                <Trash2 size={14} /> {native ? text.trash : t("action.delete")}
              </button>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {folderMenuFor ? (
        <Modal title={folders.find((row) => row.id === folderMenuFor)?.name || labels.title} onClose={() => setFolderMenuFor(null)}>
          <div className="file-menu-pop materials-action-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const folder = folders.find((row) => row.id === folderMenuFor);
                if (!folder) return;
                setFolderRename({ id: folder.id, name: folder.name });
                setFolderMenuFor(null);
              }}
            >
              {text.renameFolder}
            </button>
            <button type="button" role="menuitem" className="danger" onClick={() => void onArchiveFolder(folderMenuFor)}>
              {text.archiveFolder}
            </button>
          </div>
        </Modal>
      ) : null}

      {linkOpen && (
        <Modal title={t("action.addLink")} onClose={() => setLinkOpen(false)}>
          <form onSubmit={addLink} style={{ display: "grid", gap: 10 }}>
            <Field label={t("field.name")}>
              <input name="name" required />
            </Field>
            <Field label={t("field.url")}>
              <input name="url" type="url" required placeholder="https://" />
            </Field>
            <Field label={t("field.project")}>
              <select name="project_id" defaultValue={projectIdParam || activeFolder?.project_id || ""}>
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

      {folderCreateOpen && (
        <Modal title={labels.newFolder} onClose={() => setFolderCreateOpen(false)}>
          <Field label={text.folderName}>
            <input value={folderName} onChange={(event) => setFolderName(event.target.value)} required />
          </Field>
          <button className="btn" type="button" disabled={!activeBrandId || !folderName.trim()} onClick={() => void onCreateFolder()}>
            {t("action.save")}
          </button>
        </Modal>
      )}

      {folderRename && (
        <Modal title={text.renameFolder} onClose={() => setFolderRename(null)}>
          <Field label={text.folderName}>
            <input
              value={folderRename.name}
              onChange={(event) => setFolderRename({ ...folderRename, name: event.target.value })}
              required
            />
          </Field>
          <button className="btn" type="button" onClick={() => void onRenameFolder()}>
            {t("action.save")}
          </button>
        </Modal>
      )}

      {renameFor && (
        <Modal title={text.rename} onClose={() => setRenameFor(null)}>
          <Field label={t("field.name")}>
            <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} required />
          </Field>
          <button className="btn" type="button" onClick={() => void onRename()}>
            {t("action.save")}
          </button>
        </Modal>
      )}

      {shareFor && (
        <Modal title={text.share} onClose={() => setShareFor(null)}>
          <Field label={text.pickPerson}>
            <select value={shareUserId} onChange={(event) => setShareUserId(event.target.value)}>
              <option value="">—</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </Field>
          <button className="btn" type="button" disabled={!shareUserId} onClick={() => void onShare()}>
            {t("action.save")}
          </button>
        </Modal>
      )}

      {moveFor && (
        <Modal title={text.move} onClose={() => setMoveFor(null)}>
          <Field label={text.pickFolder}>
            <select value={moveFolderId} onChange={(event) => setMoveFolderId(event.target.value)}>
              <option value="">{text.root}</option>
              {visibleFolders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
          </Field>
          <button className="btn" type="button" onClick={() => void onMove()}>
            {t("action.save")}
          </button>
        </Modal>
      )}

      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(null)}>
          <div className="file-preview">
            <button type="button" className="btn ghost" style={{ position: "absolute", right: 12, top: 12 }} onClick={() => setPreview(null)} aria-label="X">
              X
            </button>
            {(preview.mime || "").startsWith("image/") ? (
              <img src={preview.url} alt={preview.name} />
            ) : (preview.mime || "").includes("pdf") || preview.name.toLowerCase().endsWith(".pdf") ? (
              <iframe title={preview.name} src={preview.url} />
            ) : (preview.mime || "").startsWith("video/") ? (
              <video src={preview.url} controls style={{ width: "100%", maxHeight: "70vh" }} />
            ) : (
              <p className="muted">{text.noPreview}</p>
            )}
            {preview.version ? (
              <p className="muted">
                {text.version}: {preview.version}
              </p>
            ) : null}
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
