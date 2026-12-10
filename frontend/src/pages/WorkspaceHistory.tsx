import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { useBrand } from "../brand";
import { useLocale } from "../lib/i18n";
import { dataBackend, getSupabase } from "../lib/supabase/client";
import { mapSupabaseError } from "../lib/supabase/errors";
import { callRpc } from "../lib/supabase/rpc";

type TrashRow = { id: string; name: string; trashed_at: string };
type AuditRow = { id: string; action: string; message: string; actor?: string; created_at: string };
const PAGE_SIZE = 50;

const labels = {
  mn: {
    restore: "Сэргээх", trashEmpty: "Хогийн сав хоосон байна.", auditEmpty: "Үйлдлийн бүртгэл алга.",
    recent: "Дараагийн хуудас", previous: "Өмнөх хуудас", retry: "Дахин оролдох",
    unavailable: "Энэ файлын эх хувь олдсонгүй.", trashed: "Хогийн сав руу зөөсөн",
    restored: "Сэргээсэн", restoreError: "Файлыг сэргээж чадсангүй.",
  },
  en: {
    restore: "Restore", trashEmpty: "Trash is empty.", auditEmpty: "No audit entries.",
    recent: "Next page", previous: "Previous page", retry: "Try again",
    unavailable: "The original file is unavailable.", trashed: "Moved to Trash",
    restored: "Restored", restoreError: "Could not restore the file.",
  },
};

function displayDate(value: string, lang: "en" | "mn") {
  return new Intl.DateTimeFormat(lang, {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ulaanbaatar",
  }).format(new Date(value));
}

export function MaterialTrashPage() {
  const { locale: lang, t } = useLocale();
  const words = labels[lang];
  const { brandId, loading: brandsLoading } = useBrand();
  const [rows, setRows] = useState<TrashRow[]>([]);
  const [loadedBrand, setLoadedBrand] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [retry, setRetry] = useState(0);
  const genericError = t("toast.error");

  useEffect(() => {
    if (brandsLoading) return;
    let active = true;
    setError("");
    setLoadedBrand("");
    void callRpc<TrashRow[]>("rpc_list_material_trash", { p_brand_id: brandId === "all" ? null : brandId })
      .then((data) => {
        if (active) {
          setRows(data);
          setLoadedBrand(brandId);
        }
      })
      .catch(() => { if (active) setError(genericError); });
    return () => { active = false; };
  }, [brandId, brandsLoading, genericError, retry]);

  async function restore(row: TrashRow) {
    setStatus("");
    setError("");
    setPending(row.id);
    try {
      await callRpc("rpc_restore_material", { p_attachment_id: row.id });
      setRows((current) => current.filter(({ id }) => id !== row.id));
      setStatus(words.restored);
    } catch (reason) {
      setError(reason instanceof ApiError && reason.code === "material_unavailable" ? words.unavailable : words.restoreError);
    } finally {
      setPending(null);
    }
  }

  const ready = !brandsLoading && loadedBrand === brandId;
  return <div className="page">
    <div className="page-head"><h1>{t("nav.trash")}</h1></div>
    <section className="card">
      {error && <div className="mementos-form-error" role="alert">
        {error} {!ready && <button className="btn ghost" onClick={() => setRetry((value) => value + 1)}>{words.retry}</button>}
      </div>}
      {status && <p role="status">{status}</p>}
      {!ready && !error && <p role="status">{t("toast.loading")}</p>}
      {ready && rows.length === 0 && <p className="empty">{words.trashEmpty}</p>}
      {ready && rows.map((row) => <div className="notification-row" key={row.id}>
        <strong>{row.name}</strong>
        <span className="muted"> · {displayDate(row.trashed_at, lang)} </span>
        <button type="button" className="btn ghost" disabled={pending !== null} onClick={() => void restore(row)}>
          {pending === row.id ? t("toast.loading") : words.restore}
        </button>
      </div>)}
    </section>
  </div>;
}

export function AuditHistoryPage() {
  const { locale: lang, t } = useLocale();
  const words = labels[lang];
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    async function load() {
      if (dataBackend() !== "supabase") {
        return (await api<{ results: AuditRow[] }>("/settings/audit-logs/")).results;
      }
      const { data, error: failure } = await getSupabase().from("audit_logs")
        .select("id, action, message, created_at, profiles:actor_id(first_name, last_name)")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
      if (failure) mapSupabaseError(failure);
      const entries = (data || []) as (AuditRow & { profiles: { first_name: string; last_name: string } | null })[];
      return entries.map(({ profiles, ...entry }) => ({
        ...entry, actor: profiles ? `${profiles.first_name || ""} ${profiles.last_name || ""}`.trim() : undefined,
      }));
    }
    void load()
      .then((data) => { if (active) setRows(data); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, retry]);

  return <div className="page">
    <div className="page-head"><h1>{t("nav.auditHistory")}</h1></div>
    <section className="card">
      {loading && <p role="status">{t("toast.loading")}</p>}
      {error && <div className="mementos-form-error" role="alert">
        {t("toast.error")} <button className="btn ghost" onClick={() => setRetry((value) => value + 1)}>{words.retry}</button>
      </div>}
      {!loading && !error && rows.length === 0 && <p className="empty">{words.auditEmpty}</p>}
      {!loading && !error && rows.slice(0, PAGE_SIZE).map((row) => <div className="notification-row" key={row.id}>
        <strong>{row.action === "material_trashed" ? words.trashed : row.action === "material_restored" ? words.restored : row.action}</strong>
        <span> · {row.message}</span>
        <span className="muted"> · {displayDate(row.created_at, lang)}{row.actor ? ` · ${row.actor}` : ""}</span>
      </div>)}
      {page > 0 && <button className="btn ghost" disabled={loading} onClick={() => setPage((value) => value - 1)}>{words.previous}</button>}
      {rows.length > PAGE_SIZE && dataBackend() === "supabase" && <button className="btn ghost" disabled={loading || error} onClick={() => setPage((value) => value + 1)}>{words.recent}</button>}
    </section>
  </div>;
}
