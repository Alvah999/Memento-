export type Me = {
  id: string;
  email: string;
  name: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: string;
  organization: { id: string; name: string; currency: string; timezone: string };
  permissions: {
    finance: boolean;
    approve: boolean;
    manage: boolean;
    org_settings: boolean;
    audit: boolean;
    client: boolean;
  };
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Prefer same-origin `/api` (frontend/vercel.json rewrite → memento-os-api) on MEMENTO
 * Vercel hosts so session cookies stay first-party and browsers skip cross-origin CORS.
 * Set VITE_FORCE_API_BASE=1 to force VITE_API_BASE (legacy cross-origin).
 * Local Vite uses vite.config.ts proxy when the base is empty.
 */
function resolveApiBase(): string {
  const configured = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") || "";
  const force = (import.meta.env.VITE_FORCE_API_BASE as string | undefined) === "1";
  if (force) return configured;
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    // Same-origin /api only on this team's MEMENTO SPA hosts (not claimable memento-os-*.vercel.app).
    if (
      host !== "memento-os.vercel.app" &&
      host.startsWith("memento-") &&
      !host.startsWith("memento-os-api-") &&
      host.endsWith("-aaminkhuslen-gmailcoms-projects.vercel.app")
    ) {
      return "";
    }
  }
  return configured;
}

/** Cached from /auth/csrf/ body — required when csrftoken cookie is on another origin. */
let cachedCsrf = "";

function apiUrl(path: string) {
  return `${resolveApiBase()}/api/v1${path}`;
}

function csrfToken() {
  if (cachedCsrf) return cachedCsrf;
  const match = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function clearCsrfCache() {
  cachedCsrf = "";
}

/** Paths that rotate the Django CSRF secret — refresh the body-token cache afterwards. */
function rotatesCsrf(path: string) {
  return (
    path.startsWith("/auth/login") ||
    path.startsWith("/auth/logout") ||
    path.includes("/password") ||
    path.startsWith("/auth/register")
  );
}

export async function ensureCsrf(force = false) {
  if (!force && cachedCsrf) return;
  const response = await fetch(apiUrl("/auth/csrf/"), { credentials: "include" });
  if (!response.ok) return;
  const data = (await response.json().catch(() => null)) as { csrfToken?: string } | null;
  if (data?.csrfToken) cachedCsrf = data.csrfToken;
}

export async function api<T>(path: string, options: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const method = options.method || "GET";
  if (method !== "GET") {
    if (!csrfToken()) await ensureCsrf();
    headers["X-CSRFToken"] = csrfToken();
  }
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await fetch(apiUrl(path), { method, credentials: "include", headers, body });
  if (response.status === 204) {
    if (rotatesCsrf(path)) {
      clearCsrfCache();
      await ensureCsrf(true);
    }
    return undefined as T;
  }
  const type = response.headers.get("content-type") || "";
  if (!type.includes("application/json")) {
    if (!response.ok) throw new ApiError(response.status, "Хүсэлт амжилтгүй.");
    return response as unknown as T;
  }
  const data = await response.json();
  if (!response.ok) throw new ApiError(response.status, data.error?.message || "Алдаа гарлаа.");
  // login()/logout() rotate the CSRF cookie; re-fetch body token for cross-origin SPA.
  if (rotatesCsrf(path)) {
    clearCsrfCache();
    await ensureCsrf(true);
  }
  return data as T;
}

export async function download(path: string, filename: string) {
  const response = await fetch(apiUrl(path), { credentials: "include" });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.error?.message || "Таталт амжилтгүй.");
  }
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export const taskStatus: Record<string, string> = {
  todo: "Хийх",
  in_progress: "Хийгдэж буй",
  in_review: "Хяналтад",
  revision: "Засварт",
  done: "Дууссан",
};

export const projectStatus: Record<string, string> = {
  planned: "Төлөвлөж буй",
  in_progress: "Хэрэгжиж буй",
  done: "Дууссан",
};

export const brandStatus: Record<string, string> = {
  active: "Идэвхтэй",
  paused: "Түр зогссон",
  completed: "Дууссан",
  archived: "Архив",
  planned: "Төлөвлөсөн",
};

export const priorityLabel: Record<string, string> = {
  low: "Бага",
  medium: "Дунд",
  high: "Өндөр",
  urgent: "Яаралтай",
};

export const roleLabel: Record<string, string> = {
  super_admin: "Super Admin",
  ceo: "CEO",
  manager: "Менежер",
  employee: "Ажилтан",
  client: "Харилцагч",
};

export const payLabel: Record<string, string> = {
  unpaid: "Төлөөгүй",
  partial: "Хэсэгчлэн төлсөн",
  paid: "Бүрэн төлсөн",
};

export function mnt(value: string | number) {
  return `${new Intl.NumberFormat("mn-MN").format(Number(value))} ₮`;
}
