import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { dataBackend, supabaseListBrands } from "./lib/supabase";

export type BrandChoice = { id: string; name: string };

const ALL: BrandChoice = { id: "all", name: "All Brands" };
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
  }, [authUserId]);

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
    }),
    [selected, brands, setBrandId, loading],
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
