import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api";
import { createBrand } from "./lib/data";
import { dataBackend, supabaseListBrands } from "./lib/supabase";
import { useLocale } from "./lib/i18n";

export type BrandChoice = { id: string; name: string };

const ALL: BrandChoice = { id: "all", name: "Бүгд" };
const STORAGE_KEY = "memento.selectedBrandId";

type BrandState = {
  /** Selected brand display name (legacy filters use names). */
  brand: string;
  brandId: string;
  brands: BrandChoice[];
  setBrandId: (id: string) => void;
  /** @deprecated Prefer setBrandId — kept for typed switcher labels */
  setBrand: (name: string) => void;
  isAll: boolean;
  /** Match by brand name (existing pages). */
  matches: (name?: string | null) => boolean;
  /** Match by brand UUID when available. */
  matchesId: (id?: string | null) => boolean;
  loading: boolean;
  loadFailed: boolean;
  refreshBrands: () => void;
};

const BrandCtx = createContext<BrandState | null>(null);

function readStoredId(userId: string | null): string {
  if (!userId) return "all";
  try {
    return localStorage.getItem(`${STORAGE_KEY}.${userId}`) || localStorage.getItem(STORAGE_KEY) || "all";
  } catch {
    return "all";
  }
}

export function BrandProvider({
  children,
  authUserId,
  workspaceReady = true,
}: {
  children: ReactNode;
  /** Reloads brand list when the signed-in user changes (login/logout). */
  authUserId: string | null;
  /** False while MFA enrollment/assurance is still required — skip protected brand reads. */
  workspaceReady?: boolean;
}) {
  const [brands, setBrands] = useState<BrandChoice[]>([ALL]);
  const [brandId, setBrandIdState] = useState<string>(() => readStoredId(authUserId));
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const previousUser = useRef(authUserId);
  const refreshBrands = useCallback(() => setRefreshKey((n) => n + 1), []);

  const setBrandId = useCallback((id: string) => {
    setBrandIdState(id);
    if (authUserId) {
      try { localStorage.setItem(`${STORAGE_KEY}.${authUserId}`, id); } catch { /* Browser storage may be disabled. */ }
    }
  }, [authUserId]);

  useEffect(() => {
    let cancelled = false;
    if (previousUser.current !== authUserId) {
      previousUser.current = authUserId;
      setBrandIdState(readStoredId(authUserId));
    }
    (async () => {
      if (!authUserId || !workspaceReady) {
        setBrands([ALL]);
        if (!authUserId) setBrandIdState("all");
        setLoadedFor(null);
        setLoading(false);
        setLoadFailed(false);
        return;
      }
      setLoading(true);
      setLoadFailed(false);
      try {
        let rows: BrandChoice[] = [];
        if (dataBackend() === "supabase") {
          rows = await supabaseListBrands();
        } else {
          const data = await api<{ results: { id: string; name: string }[] }>("/brands/");
          rows = (data.results || []).map((row) => ({ id: row.id, name: row.name }));
        }
        if (cancelled) return;
        const next = [ALL, ...rows];
        setBrands(next);
        setLoadedFor(authUserId);
        setBrandIdState((current) => (next.some((row) => row.id === current) ? current : "all"));
      } catch {
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authUserId, refreshKey, workspaceReady]);

  const available = loadedFor === authUserId ? brands : [ALL];
  const selected = available.find((row) => row.id === brandId) || ALL;

  const value = useMemo<BrandState>(
    () => ({
      brand: selected.name,
      brandId: selected.id,
      brands: available,
      setBrandId,
      setBrand: (name: string) => {
        const found = available.find((row) => row.name === name);
        setBrandId(found?.id || "all");
      },
      isAll: selected.id === "all",
      matches: (name?: string | null) => selected.id === "all" || (name || "").trim().toLowerCase() === selected.name.toLowerCase(),
      matchesId: (id?: string | null) => selected.id === "all" || (!!id && id === selected.id),
      loading,
      loadFailed,
      refreshBrands,
    }),
    [selected, available, setBrandId, loading, loadFailed, refreshBrands],
  );

  return <BrandCtx.Provider value={value}>{children}</BrandCtx.Provider>;
}

export function useBrand() {
  const value = useContext(BrandCtx);
  if (!value) throw new Error("brand");
  return value;
}

export function BrandSwitcher() {
  const { brand, brandId, brands, setBrandId, loading, loadFailed, refreshBrands } = useBrand();
  const { locale, t } = useLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("click", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={`brand-switcher ${open ? "open" : ""}`} ref={root}>
      <button
        type="button"
        className="brand-toggle"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={loading}
        onClick={(event) => {
          event.stopPropagation();
          if (loadFailed) refreshBrands();
          else setOpen((value) => !value);
        }}
      >
        <span>{loadFailed ? t("settings.retry") : brandId === "all" && locale === "en" ? "All brands" : brand}</span>
        <svg className="chevron" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3.2 5.2 7 9l3.8-3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul className="brand-menu" role="listbox">
          {brands.map((option) => {
            const selected = option.id === brandId;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-brand-id={option.id}
                  className={selected ? "selected" : ""}
                  onClick={() => {
                    setBrandId(option.id);
                    setOpen(false);
                  }}
                >
                  <span>{option.id === "all" && locale === "en" ? "All brands" : option.name}</span>
                  {selected && (
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                      <path d="M2.5 7.2 5.4 10l6-6.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Legacy export for any leftover imports */
export const BRAND_OPTIONS = ["All Brands"] as const;
export type BrandOption = string;


/** Uses the existing protected create-brand endpoint: no demo records or privileged keys. */
export function BrandCreateButton() {
  const { setBrandId, refreshBrands } = useBrand();
  const { locale, t } = useLocale();
  const words = locale === "en"
    ? { title: "Add brand", name: "Brand name", extras: "Additional details", color: "Brand color", customer: "Customer", create: "Create brand", close: "Close" }
    : { title: "Брэнд нэмэх", name: "Брэндийн нэр", extras: "Нэмэлт мэдээлэл", color: "Брэндийн өнгө", customer: "Харилцагч", create: "Брэнд үүсгэх", close: "Хаах" };
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "").trim();
    if (!name) { setError(t("toast.error")); return; }
    setBusy(true);
    setError("");
    try {
      const created = await createBrand({
        name,
        color: String(form.get("color") || "#7C5CE6"),
        description: String(form.get("description") || ""),
        client_name: String(form.get("client_name") || ""),
        email: String(form.get("email") || ""),
        phone: String(form.get("phone") || ""),
      });
      refreshBrands();
      if (created?.id) setBrandId(created.id);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("toast.error"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="mementos-brand-add" title={words.title} aria-label={words.title} onClick={() => { setError(""); setOpen(true); }}>+</button>
      {open && createPortal(
        <div className="modal-back" onMouseDown={() => !busy && setOpen(false)}>
          <form className="modal mementos-create-brand" aria-label={words.title} onMouseDown={(event) => event.stopPropagation()} onSubmit={submit}>
            <div className="page-head"><h2>{words.title}</h2><button className="btn ghost" type="button" disabled={busy} onClick={() => setOpen(false)}>{words.close}</button></div>
            <label className="field"><span>{words.name}</span><input name="name" required autoFocus maxLength={80} /></label>
            <details><summary>{words.extras}</summary>
              <div className="mementos-extra-fields">
                <label className="field"><span>{words.color}</span><input name="color" type="color" defaultValue="#7C5CE6" /></label>
                <label className="field"><span>{t("field.description")}</span><textarea name="description" /></label>
                <label className="field"><span>{words.customer}</span><input name="client_name" /></label>
                <label className="field"><span>{t("field.email")}</span><input name="email" type="email" /></label>
                <label className="field"><span>{t("field.phone")}</span><input name="phone" /></label>
              </div>
            </details>
            {error && <p role="alert" className="mementos-form-error">{error}</p>}
            <button className="btn" type="submit" disabled={busy}>{busy ? t("toast.loading") : words.create}</button>
          </form>
        </div>,
        document.body,
      )}
    </>
  );
}
