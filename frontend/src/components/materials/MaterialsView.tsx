import { useRef, useState } from "react";
import {
  Folder,
  FolderPlus,
  Upload,
  Search,
  LayoutGrid,
  List,
  FileText,
  Image,
  Video,
  FileArchive,
  File,
  MoreHorizontal,
  Download,
  ArrowLeft,
  Link2,
} from "lucide-react";
import "./materials-view.css";

export type Material = {
  id: string;
  name: string;
  type: string;
  size: number;
  updatedAt: string;
  version?: number;
  kind?: string;
  projectName?: string | null;
};

export type MaterialFolder = {
  id: string;
  name: string;
  count: number;
};

export type MaterialsLabels = {
  title: string;
  back: string;
  newFolder: string;
  addFiles: string;
  addLink: string;
  search: string;
  allFiles: string;
  images: string;
  videos: string;
  pdf: string;
  documents: string;
  zip: string;
  sortDate: string;
  sortName: string;
  sortSize: string;
  sortType: string;
  files: string;
  name: string;
  size: string;
  date: string;
  empty: string;
  drop: string;
  download: string;
  more: string;
  folderActions: string;
  fileCount: (n: number) => string;
  downloadSelected: string;
};

type Props = {
  labels: MaterialsLabels;
  folders: MaterialFolder[];
  files: Material[];
  showFolders?: boolean;
  onOpenFolder: (id: string) => void;
  onCreateFolder: () => void;
  onUpload: (files: FileList) => void;
  onPreview: (id: string) => void;
  onDownload: (id: string) => void;
  onFileMenu: (id: string) => void;
  onFolderMenu: (id: string) => void;
  onBack?: () => void;
  onAddLink?: () => void;
  onDownloadMany?: (ids: string[]) => void;
};

function FileIcon({ type, kind }: { type: string; kind?: string }) {
  if (kind === "link") return <Link2 className="file-icon blue" />;
  if (type.startsWith("image/")) return <Image className="file-icon purple" />;
  if (type.startsWith("video/")) return <Video className="file-icon blue" />;
  if (type.includes("pdf")) return <FileText className="file-icon red" />;
  if (type.includes("zip") || type.includes("compressed")) return <FileArchive className="file-icon amber" />;
  if (type.includes("document") || type.includes("word") || type.includes("sheet") || type.includes("excel")) {
    return <FileText className="file-icon blue" />;
  }
  return <File className="file-icon" />;
}

function formatSize(bytes: number) {
  if (!bytes) return "—";
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function formatDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ulaanbaatar",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date(value))
    .filter((part) => ["year", "month", "day"].includes(part.type))
    .sort(
      (a, b) =>
        ["year", "month", "day"].indexOf(a.type) - ["year", "month", "day"].indexOf(b.type),
    )
    .map((part) => part.value)
    .join(".");
}

export function MaterialsView(props: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"list" | "grid">("list");
  const [sort, setSort] = useState("date");
  const [filter, setFilter] = useState("all");
  const [dragging, setDragging] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const labels = props.labels;
  const query = search.trim().toLowerCase();
  const showFolders = props.showFolders !== false;

  const folders = props.folders.filter((folder) => folder.name.toLowerCase().includes(query));

  const files = props.files
    .filter((file) => file.name.toLowerCase().includes(query))
    .filter((file) => {
      if (filter === "all") return true;
      if (filter === "document") {
        return (
          file.type.includes("document") ||
          file.type.includes("word") ||
          file.type.includes("sheet") ||
          file.type.includes("excel") ||
          /\.(docx?|xlsx?|csv|rtf)$/i.test(file.name)
        );
      }
      return file.type.includes(filter) || (filter === "pdf" && file.name.toLowerCase().endsWith(".pdf"));
    })
    .sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "size") return b.size - a.size;
      if (sort === "type") return (a.type || "").localeCompare(b.type || "") || a.name.localeCompare(b.name);
      return Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || "");
    });

  function toggleSelect(id: string) {
    setSelected((ids) => (ids.includes(id) ? ids.filter((row) => row !== id) : [...ids, id]));
  }

  return (
    <section className="materials">
      <header className="materials-header">
        <div className="materials-heading">
          {props.onBack ? (
            <button type="button" className="mi-icon" onClick={props.onBack} aria-label={labels.back}>
              <ArrowLeft size={18} />
            </button>
          ) : null}
          <h1>{labels.title}</h1>
        </div>

        <div className="materials-actions">
          {props.onAddLink ? (
            <button type="button" className="mi-button" onClick={props.onAddLink}>
              <Link2 size={17} />
              {labels.addLink}
            </button>
          ) : null}
          <button type="button" className="mi-button" onClick={props.onCreateFolder}>
            <FolderPlus size={17} />
            {labels.newFolder}
          </button>
          <button type="button" className="mi-button primary" onClick={() => input.current?.click()}>
            <Upload size={17} />
            {labels.addFiles}
          </button>
        </div>

        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files?.length) props.onUpload(event.target.files);
            event.target.value = "";
          }}
        />
      </header>

      <div className="materials-toolbar">
        <label className="mi-search">
          <Search size={17} />
          <input
            placeholder={labels.search}
            aria-label={labels.search}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>

        <select value={filter} aria-label={labels.allFiles} onChange={(event) => setFilter(event.target.value)}>
          <option value="all">{labels.allFiles}</option>
          <option value="image">{labels.images}</option>
          <option value="video">{labels.videos}</option>
          <option value="pdf">{labels.pdf}</option>
          <option value="document">{labels.documents}</option>
          <option value="zip">{labels.zip}</option>
        </select>

        <select value={sort} aria-label={labels.sortDate} onChange={(event) => setSort(event.target.value)}>
          <option value="date">{labels.sortDate}</option>
          <option value="name">{labels.sortName}</option>
          <option value="size">{labels.sortSize}</option>
          <option value="type">{labels.sortType}</option>
        </select>

        <div className="mi-view-switch">
          <button
            type="button"
            className={view === "grid" ? "active" : ""}
            aria-label="Grid"
            aria-pressed={view === "grid"}
            onClick={() => setView("grid")}
          >
            <LayoutGrid size={18} />
          </button>
          <button
            type="button"
            className={view === "list" ? "active" : ""}
            aria-label="List"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
          >
            <List size={18} />
          </button>
        </div>
      </div>

      {selected.length > 0 && props.onDownloadMany ? (
        <div className="mi-bulk">
          <button type="button" className="mi-button" onClick={() => props.onDownloadMany?.(selected)}>
            <Download size={16} />
            {labels.downloadSelected} ({selected.length})
          </button>
        </div>
      ) : null}

      {showFolders ? (
        <div className="materials-folders">
          {folders.map((folder) => (
            <article className="mi-folder" key={folder.id}>
              <button type="button" className="mi-folder-main" onClick={() => props.onOpenFolder(folder.id)}>
                <Folder size={32} className="folder-icon" />
                <strong>{folder.name}</strong>
                <small>{labels.fileCount(folder.count)}</small>
              </button>
              <button
                type="button"
                className="mi-icon mi-menu"
                aria-label={labels.folderActions.replace("{name}", folder.name)}
                onClick={() => props.onFolderMenu(folder.id)}
              >
                <MoreHorizontal size={18} />
              </button>
            </article>
          ))}
        </div>
      ) : null}

      <div className="materials-file-heading">
        <h2>{labels.files}</h2>
        <span>{files.length}</span>
      </div>

      <div className={`materials-files ${view}`}>
        {view === "list" ? (
          <div className="mi-table-head">
            <span />
            <span>{labels.name}</span>
            <span>{labels.size}</span>
            <span>{labels.date}</span>
            <span />
          </div>
        ) : null}

        {files.map((file) => (
          <article className={`mi-file${selected.includes(file.id) ? " selected" : ""}`} key={file.id}>
            <input
              type="checkbox"
              checked={selected.includes(file.id)}
              aria-label={file.name}
              onChange={() => toggleSelect(file.id)}
            />
            <button type="button" className="mi-file-name" onClick={() => props.onPreview(file.id)}>
              <FileIcon type={file.type} kind={file.kind} />
              <span className="mi-file-copy">
                <strong title={file.name}>
                  {file.name}
                  {file.version && file.version > 1 ? <span className="mi-version">v{file.version}</span> : null}
                </strong>
                {file.projectName ? <small className="mi-project">{file.projectName}</small> : null}
              </span>
            </button>
            <span className="mi-meta">{formatSize(file.size)}</span>
            <span className="mi-meta">{formatDate(file.updatedAt)}</span>
            <div className="mi-file-actions">
              <button type="button" className="mi-icon" aria-label={labels.download} onClick={() => props.onDownload(file.id)}>
                <Download size={16} />
              </button>
              <button type="button" className="mi-icon" aria-label={labels.more} onClick={() => props.onFileMenu(file.id)}>
                <MoreHorizontal size={18} />
              </button>
            </div>
          </article>
        ))}

        {!files.length ? <p className="mi-empty">{labels.empty}</p> : null}
      </div>

      <button
        type="button"
        className={`mi-dropzone${dragging ? " dragging" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length) props.onUpload(event.dataTransfer.files);
        }}
      >
        <Upload size={24} />
        {labels.drop}
      </button>
    </section>
  );
}
