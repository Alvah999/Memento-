import { ApiError, ensureCsrf, getCsrfToken } from "../../api";
import { dataBackend } from "../../lib/supabase/client";
import { supabaseUploadAttachment } from "../../lib/supabase/mutations";

export type UploadResult = {
  id: string;
  name: string;
  size?: number;
  mime?: string;
  kind?: string;
};

export function formatBytes(bytes: number) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export function fileKey(file: File) {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

/** Dual-run Materials upload with progress (Django XHR or Supabase storage). */
export function uploadAttachmentWithProgress(
  file: File,
  options: {
    name: string;
    projectId?: string | null;
    taskId?: string | null;
    signal?: AbortSignal;
    onProgress: (percent: number) => void;
  },
): Promise<UploadResult> {
  if (dataBackend() === "supabase") {
    return supabaseUploadAttachment(file, options).then((row) => ({
      id: String(row.id),
      name: String(row.name || options.name),
      size: row.size,
      mime: row.mime,
      kind: row.kind,
    }));
  }

  return new Promise(async (resolve, reject) => {
    try {
      await ensureCsrf();
      const form = new FormData();
      form.append("file", file);
      form.append("name", options.name);
      if (options.projectId) form.append("project_id", options.projectId);
      if (options.taskId) form.append("task_id", options.taskId);

      const xhr = new XMLHttpRequest();
      const onAbort = () => {
        xhr.abort();
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (options.signal) {
        if (options.signal.aborted) {
          onAbort();
          return;
        }
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
      xhr.open("POST", "/api/v1/attachments/upload/");
      xhr.withCredentials = true;
      xhr.setRequestHeader("X-CSRFToken", getCsrfToken());
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || event.total <= 0) return;
        options.onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      };
      xhr.onerror = () => reject(new ApiError(0, "Хүсэлт амжилтгүй."));
      xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
      xhr.onload = () => {
        const type = xhr.getResponseHeader("content-type") || "";
        let data: (UploadResult & { error?: { message?: string } }) | null = null;
        if (type.includes("application/json")) {
          try {
            data = JSON.parse(xhr.responseText);
          } catch {
            data = null;
          }
        }
        if (xhr.status >= 200 && xhr.status < 300 && data?.id) {
          options.onProgress(100);
          resolve({
            id: String(data.id),
            name: String(data.name || options.name),
            size: data.size,
            mime: data.mime,
            kind: data.kind,
          });
          return;
        }
        reject(new ApiError(xhr.status, data?.error?.message || "Алдаа гарлаа."));
      };
      xhr.send(form);
    } catch (error) {
      reject(error);
    }
  });
}
