import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { FileText, Link2, Loader2, Paperclip, RotateCcw, X } from "lucide-react";
import { listAttachments, type AttachmentListRow } from "../lib/data";
import { fileKey, formatBytes, uploadAttachmentWithProgress, type UploadResult } from "./GoldenRetrieverUploader/uploadApi";

export type DeliverableRef = {
  id: string;
  name: string;
  size?: number;
  mime?: string;
  kind?: string;
  previewUrl?: string;
};

type QueueItem = {
  key: string;
  file: File;
  status: "queued" | "uploading" | "done" | "error" | "canceled";
  progress: number;
  error?: string;
  result?: DeliverableRef;
  abort?: AbortController;
  xhr?: XMLHttpRequest;
};

type Props = {
  projectId?: string | null;
  taskId?: string | null;
  value: DeliverableRef[];
  onChange: (next: DeliverableRef[]) => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
  allowExisting?: boolean;
  label?: string;
};

function isImage(mime?: string, name?: string) {
  if (mime?.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(name || "");
}

export function CompactDeliverables({
  projectId = null,
  taskId = null,
  value,
  onChange,
  onBusyChange,
  disabled = false,
  allowExisting = true,
  label = "Хавсралт",
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef(value);
  const queueRef = useRef<QueueItem[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [existing, setExisting] = useState<AttachmentListRow[]>([]);
  const [existingQuery, setExistingQuery] = useState("");
  const busy = queue.some((item) => item.status === "uploading" || item.status === "queued");

  valueRef.current = value;
  queueRef.current = queue;

  const selectedIds = useMemo(() => new Set(value.map((row) => row.id)), [value]);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    return () => {
      for (const row of queueRef.current) {
        row.abort?.abort();
        row.xhr?.abort();
      }
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  useEffect(() => {
    if (!pickerOpen) return;
    listAttachments()
      .then((rows) => {
        const scoped = rows.filter((row) => {
          if (row.kind === "link") return false;
          if (projectId && row.project_id && row.project_id !== projectId) return false;
          return true;
        });
        setExisting(scoped);
      })
      .catch(() => setExisting([]));
  }, [pickerOpen, projectId]);

  function upsertValue(row: DeliverableRef) {
    if (valueRef.current.some((item) => item.id === row.id)) return;
    const next = [...valueRef.current, row];
    valueRef.current = next;
    onChange(next);
  }

  function removeValue(id: string) {
    const next = valueRef.current.filter((row) => row.id !== id);
    valueRef.current = next;
    onChange(next);
  }

  async function runUpload(item: QueueItem) {
    const controller = new AbortController();
    setQueue((prev) =>
      prev.map((row) =>
        row.key === item.key
          ? { ...row, status: "uploading", progress: 1, error: undefined, abort: controller }
          : row,
      ),
    );
    try {
      const result = await uploadAttachmentWithProgress(item.file, {
        name: item.file.name,
        projectId,
        taskId,
        signal: controller.signal,
        onProgress: (percent) => {
          setQueue((prev) =>
            prev.map((row) => (row.key === item.key ? { ...row, progress: percent } : row)),
          );
        },
      });
      const ref: DeliverableRef = {
        id: result.id,
        name: result.name,
        size: result.size,
        mime: result.mime,
        kind: result.kind,
        previewUrl: isImage(result.mime, result.name) ? URL.createObjectURL(item.file) : undefined,
      };
      setQueue((prev) =>
        prev.map((row) =>
          row.key === item.key ? { ...row, status: "done", progress: 100, result: ref } : row,
        ),
      );
      upsertValue(ref);
    } catch (error) {
      if (controller.signal.aborted) {
        setQueue((prev) =>
          prev.map((row) => (row.key === item.key ? { ...row, status: "canceled", progress: 0 } : row)),
        );
        return;
      }
      const message = error instanceof Error ? error.message : "Алдаа гарлаа.";
      setQueue((prev) =>
        prev.map((row) =>
          row.key === item.key ? { ...row, status: "error", error: message, progress: 0 } : row,
        ),
      );
    }
  }

  function enqueue(files: FileList | File[]) {
    if (disabled) return;
    const next: QueueItem[] = [];
    for (const file of Array.from(files)) {
      const key = fileKey(file);
      if (queue.some((row) => row.key === key && row.status !== "canceled" && row.status !== "error")) continue;
      next.push({ key, file, status: "queued", progress: 0 });
    }
    if (!next.length) return;
    setQueue((prev) => [...prev, ...next]);
    for (const item of next) void runUpload(item);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer.files?.length) enqueue(event.dataTransfer.files);
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files?.length) enqueue(event.target.files);
    event.target.value = "";
  }

  function cancelItem(key: string) {
    setQueue((prev) => {
      const target = prev.find((row) => row.key === key);
      target?.abort?.abort();
      target?.xhr?.abort();
      return prev.map((row) =>
        row.key === key ? { ...row, status: "canceled", progress: 0 } : row,
      );
    });
  }

  function retryItem(item: QueueItem) {
    void runUpload({ ...item, status: "queued", progress: 0, error: undefined });
  }

  const filteredExisting = useMemo(() => {
    const q = existingQuery.trim().toLowerCase();
    if (!q) return existing;
    return existing.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        (row.project_name || "").toLowerCase().includes(q) ||
        (row.uploader?.name || "").toLowerCase().includes(q),
    );
  }, [existing, existingQuery]);

  return (
    <div className="compact-deliverables">
      <div className="compact-deliverables-head">
        <strong>{label}</strong>
        {busy ? <Loader2 size={14} className="spin" aria-label="Байршуулж байна" /> : null}
      </div>

      <div
        className={`compact-deliverables-drop${dragOver ? " is-over" : ""}${disabled ? " is-disabled" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        onClick={() => !disabled && inputRef.current?.click()}
        role="button"
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        aria-disabled={disabled}
      >
        <Paperclip size={16} aria-hidden="true" />
        <span>Чирж авчрах эсвэл сонгох</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          disabled={disabled}
          onChange={onPick}
        />
      </div>

      {allowExisting && !disabled ? (
        <button type="button" className="btn ghost compact-deliverables-existing" onClick={() => setPickerOpen((v) => !v)}>
          <Link2 size={14} aria-hidden="true" /> Одоо байгаа файл
        </button>
      ) : null}

      {pickerOpen ? (
        <div className="compact-deliverables-picker">
          <input
            value={existingQuery}
            onChange={(event) => setExistingQuery(event.target.value)}
            placeholder="Хайх…"
            aria-label="Одоо байгаа файл хайх"
          />
          <ul>
            {filteredExisting.map((row) => {
              const selected = selectedIds.has(row.id);
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    className={selected ? "is-selected" : undefined}
                    disabled={selected}
                    onClick={() =>
                      upsertValue({
                        id: row.id,
                        name: row.name,
                        mime: row.mime,
                        size: row.size,
                        kind: row.kind,
                      })
                    }
                  >
                    <FileText size={14} aria-hidden="true" />
                    <span title={row.name}>{row.name}</span>
                  </button>
                </li>
              );
            })}
            {filteredExisting.length === 0 ? <li className="muted">Файл олдсонгүй</li> : null}
          </ul>
        </div>
      ) : null}

      {(value.length > 0 || queue.some((row) => row.status !== "done")) && (
        <ul className="compact-deliverables-list">
          {value.map((row) => (
            <li key={row.id} className="compact-deliverables-item">
              {row.previewUrl ? (
                <img src={row.previewUrl} alt="" className="compact-deliverables-thumb" />
              ) : (
                <span className="compact-deliverables-icon" aria-hidden="true">
                  <FileText size={14} />
                </span>
              )}
              <div className="compact-deliverables-meta">
                <strong title={row.name}>{row.name}</strong>
                <span className="muted">{row.size ? formatBytes(row.size) : row.mime || "файл"}</span>
              </div>
              {!disabled ? (
                <button type="button" className="btn ghost" aria-label="Хасах" onClick={() => removeValue(row.id)}>
                  <X size={14} />
                </button>
              ) : null}
            </li>
          ))}
          {queue
            .filter((row) => row.status !== "done")
            .map((row) => (
              <li key={row.key} className="compact-deliverables-item is-queue">
                <span className="compact-deliverables-icon" aria-hidden="true">
                  <FileText size={14} />
                </span>
                <div className="compact-deliverables-meta">
                  <strong title={row.file.name}>{row.file.name}</strong>
                  {row.status === "uploading" || row.status === "queued" ? (
                    <div className="compact-deliverables-progress" aria-valuenow={row.progress} role="progressbar">
                      <span style={{ width: `${row.progress}%` }} />
                    </div>
                  ) : null}
                  {row.status === "error" ? <span className="mementos-form-error">{row.error}</span> : null}
                  {row.status === "canceled" ? <span className="muted">Цуцлагдсан</span> : null}
                </div>
                {row.status === "uploading" || row.status === "queued" ? (
                  <button type="button" className="btn ghost" aria-label="Цуцлах" onClick={() => cancelItem(row.key)}>
                    <X size={14} />
                  </button>
                ) : null}
                {row.status === "error" || row.status === "canceled" ? (
                  <button type="button" className="btn ghost" aria-label="Дахин оролдох" onClick={() => retryItem(row)}>
                    <RotateCcw size={14} />
                  </button>
                ) : null}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

export function deliverableIds(rows: DeliverableRef[]): string[] {
  return rows.map((row) => row.id);
}
