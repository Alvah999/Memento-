import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api";
import { createBrand } from "./lib/data";
import { dataBackend, supabaseListBrands } from "./lib/supabase";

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
  refreshBrands: () => void;
};

const BrandCtx = createContext<BrandState | null>(null);

function readStoredId(): string {
  return localStorage.getItem(STORAGE_KEY) || "all";
}

export function BrandProvider({
  children,
  authUserId,
}: {
  children: ReactNode;
  /** Reloads brand list when the signed-in user changes (login/logout). */
  authUserId: string | null;
}) {
  const [brands, setBrands] = useState<BrandChoice[]>([ALL]);
  const [brandId, setBrandIdState] = useState<string>(() => readStoredId());
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshBrands = useCallback(() => setRefreshKey((n) => n + 1), []);

  const setBrandId = useCallback((id: string) => {
    setBrandIdState(id);
    localStorage.setItem(STORAGE_KEY, id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!authUserId) {
        setBrands([ALL]);
        setBrandIdState("all");
        setLoading(false);
        return;
      }
      setLoading(true);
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
        setBrandIdState((current) => (next.some((row) => row.id === current) ? current : "all"));
      } catch {
        if (!cancelled) setBrands([ALL]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authUserId, refreshKey]);

  const selected = brands.find((row) => row.id === brandId) || ALL;

  const value = useMemo<BrandState>(
    () => ({
      brand: selected.name,
      brandId: selected.id,
      brands,
      setBrandId,
      setBrand: (name: string) => {
        const found = brands.find((row) => row.name === name);
        setBrandId(found?.id || "all");
      },
      isAll: selected.id === "all",
      matches: (name?: string | null) => selected.id === "all" || (name || "").trim().toLowerCase() === selected.name.toLowerCase(),
      matchesId: (id?: string | null) => selected.id === "all" || (!!id && id === selected.id),
      loading,
      refreshBrands,
    }),
    [selected, brands, setBrandId, loading, refreshBrands],
  );

  return <BrandCtx.Provider value={value}>{children}</BrandCtx.Provider>;
}

export function useBrand() {
  const value = useContext(BrandCtx);
  if (!value) throw new Error("brand");
  return value;
}

export function BrandSwitcher() {
  const { brand, brandId, brands, setBrandId, loading } = useBrand();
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
          setOpen((value) => !value);
        }}
      >
        <span>{brand}</span>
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
                  <span>{option.name}</span>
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
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "").trim();
    if (!name) return;
    setBusy(true);
    setError("");
    setSuccess("");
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
      setSuccess("Брэнд үүслээ.");
      window.setTimeout(() => setOpen(false), 450);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Брэнд үүсгэж чадсангүй.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="mementos-brand-add" title="Брэнд нэмэх" aria-label="Брэнд нэмэх" onClick={() => setOpen(true)}>+</button>
      {open && createPortal(
        <div className="modal-back" onMouseDown={() => !busy && setOpen(false)}>
          <form className="modal mementos-create-brand" aria-label="Шинэ брэнд" onMouseDown={(event) => event.stopPropagation()} onSubmit={submit}>
            <div className="page-head"><h2>Брэнд нэмэх</h2><button className="btn ghost" type="button" onClick={() => setOpen(false)}>Хаах</button></div>
            <label className="field"><span>Брэндийн нэр *</span><input name="name" required autoFocus maxLength={80} placeholder="Шинэ брэнд" /></label>
            <details><summary>Нэмэлт мэдээлэл</summary>
              <div className="mementos-extra-fields">
                <label className="field"><span>Брэндийн өнгө</span><input name="color" type="color" defaultValue="#7C5CE6" /></label>
                <label className="field"><span>Тайлбар</span><textarea name="description" /></label>
                <label className="field"><span>Харилцагч</span><input name="client_name" /></label>
                <label className="field"><span>Имэйл</span><input name="email" type="email" /></label>
                <label className="field"><span>Утас</span><input name="phone" /></label>
              </div>
            </details>
            {error && <p role="alert" className="mementos-form-error">{error}</p>}
            {success && <p role="status" className="mementos-form-success">{success}</p>}
            <button className="btn" type="submit" disabled={busy}>{busy ? "Үүсгэж байна..." : "Брэнд үүсгэх"}</button>
          </form>
        </div>,
        document.body,
      )}
    </>
  );
}
