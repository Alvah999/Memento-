import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";

export const BRAND_OPTIONS = ["All Brands", "VENTURA", "MOGUL+", "MOGUL", "BLUSH", "VIRTU"] as const;
export type BrandOption = (typeof BRAND_OPTIONS)[number];

const STORAGE_KEY = "memento.selectedBrand";

type BrandState = {
  brand: BrandOption;
  setBrand: (value: BrandOption) => void;
  isAll: boolean;
  matches: (name?: string | null) => boolean;
};

const BrandCtx = createContext<BrandState | null>(null);

function readStored(): BrandOption {
  const value = localStorage.getItem(STORAGE_KEY);
  return (BRAND_OPTIONS as readonly string[]).includes(value || "") ? (value as BrandOption) : "All Brands";
}

export function BrandProvider({ children }: { children: ReactNode }) {
  const [brand, setBrandState] = useState<BrandOption>(() => readStored());
  const setBrand = (value: BrandOption) => {
    setBrandState(value);
    localStorage.setItem(STORAGE_KEY, value);
  };
  const value = useMemo(
    () => ({
      brand,
      setBrand,
      isAll: brand === "All Brands",
      matches: (name?: string | null) => brand === "All Brands" || (name || "").trim().toLowerCase() === brand.toLowerCase(),
    }),
    [brand],
  );
  return <BrandCtx.Provider value={value}>{children}</BrandCtx.Provider>;
}

export function useBrand() {
  const value = useContext(BrandCtx);
  if (!value) throw new Error("brand");
  return value;
}

export function BrandSwitcher() {
  const { brand, setBrand } = useBrand();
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
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
      >
        <span>{brand === "All Brands" ? "Бүх брэнд" : brand}</span>
        <svg className="chevron" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M3.2 5.2 7 9l3.8-3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul className="brand-menu" role="listbox">
          {BRAND_OPTIONS.map((option) => {
            const selected = option === brand;
            return (
              <li key={option}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={selected ? "selected" : ""}
                  onClick={() => {
                    setBrand(option);
                    setOpen(false);
                  }}
                >
                  <span>{option === "All Brands" ? "Бүх брэнд" : option}</span>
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
