import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  ACCENT_ORDER,
  ACCENT_PALETTES,
  THEME_PREVIEWS,
  applyAccentTokens,
  type AccentColorId,
  type ThemePreviewId,
} from "./lib/designTokens";
import { useT } from "./lib/i18n";

/** User-facing color mode (segmented control). Light resolves to brand purple surfaces. */
export type ColorMode = "light" | "dark" | "system";

/** @deprecated Prefer ColorMode — kept for existing Settings / storage migration. */
export type MementosTheme = ColorMode | ThemePreviewId;

const MODE_STORAGE_KEY = "mementos.appearance.theme";
const ACCENT_KEY = "mementos.appearance.accentId";
const LEGACY_ACCENT_KEY = "mementos.appearance.accent";

function normalizeMode(stored: string | null): ColorMode {
  if (!stored) return "light";
  if (stored === "system") return "system";
  if (stored === "dark" || stored === "midnight") return "dark";
  if (
    stored === "light" ||
    stored === "white" ||
    stored === "pink" ||
    stored === "purple" ||
    stored === "lavender" ||
    stored === "memento_light" ||
    stored === "pure_white"
  ) {
    return "light";
  }
  return "light";
}

type AppearanceValue = {
  theme: ColorMode;
  setTheme: (theme: MementosTheme) => void;
  mode: ColorMode;
  setMode: (mode: ColorMode) => void;
  accentId: AccentColorId;
  setAccentId: (accent: AccentColorId) => void;
  accent: string;
  setAccent: (accent: string) => void;
  resolvedTheme: ThemePreviewId;
  isDark: boolean;
};

const Ctx = createContext<AppearanceValue | null>(null);

function savedMode(): ColorMode {
  try {
    return normalizeMode(localStorage.getItem(MODE_STORAGE_KEY));
  } catch {
    return "light";
  }
}

function savedAccentId(): AccentColorId {
  try {
    const stored = localStorage.getItem(ACCENT_KEY) as AccentColorId | null;
    if (stored && ACCENT_PALETTES[stored]) return stored;
    const legacy = localStorage.getItem(LEGACY_ACCENT_KEY);
    if (legacy) {
      const match = (Object.keys(ACCENT_PALETTES) as AccentColorId[]).find(
        (id) => ACCENT_PALETTES[id].accent.toLowerCase() === legacy.toLowerCase(),
      );
      if (match) return match;
    }
  } catch {
    /* Private session. */
  }
  return "lavender";
}

/** Light → approved purple brand canvas; dark → dark canvas. Accent is independent. */
export function resolveTheme(mode: ColorMode): ThemePreviewId {
  if (mode === "dark") return "dark";
  if (mode === "light") return "purple";
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "purple";
}

function applyResolved(resolvedTheme: ThemePreviewId) {
  const root = document.documentElement;
  root.dataset.mementosTheme = resolvedTheme;
  root.dataset.theme = resolvedTheme;
  root.classList.toggle("dark", THEME_PREVIEWS[resolvedTheme].isDark);
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ColorMode>(savedMode);
  const [accentId, setAccentIdState] = useState<AccentColorId>(savedAccentId);
  const [resolvedTheme, setResolvedTheme] = useState<ThemePreviewId>(() => resolveTheme(savedMode()));

  useEffect(() => {
    const apply = () => setResolvedTheme(resolveTheme(mode));
    apply();
    if (mode !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [mode]);

  useEffect(() => {
    applyResolved(resolvedTheme);
    applyAccentTokens(resolvedTheme, accentId);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
      localStorage.setItem(ACCENT_KEY, accentId);
      localStorage.removeItem(LEGACY_ACCENT_KEY);
    } catch {
      /* Private session. */
    }
  }, [mode, accentId, resolvedTheme]);

  function setMode(next: ColorMode) {
    setModeState(next);
  }

  function setTheme(next: MementosTheme) {
    if (next === "light" || next === "dark" || next === "system") {
      setMode(next);
      return;
    }
    setMode("light");
  }

  function setAccentId(next: AccentColorId) {
    setAccentIdState(ACCENT_PALETTES[next] ? next : "lavender");
  }

  function setAccent(next: string) {
    const match = (Object.keys(ACCENT_PALETTES) as AccentColorId[]).find(
      (id) => ACCENT_PALETTES[id].accent.toLowerCase() === next.toLowerCase(),
    );
    setAccentId(match || "lavender");
  }

  const isDark = THEME_PREVIEWS[resolvedTheme].isDark;

  const value = useMemo(
    () => ({
      theme: mode,
      setTheme,
      mode,
      setMode,
      accentId,
      setAccentId,
      accent: ACCENT_PALETTES[accentId].accent,
      setAccent,
      resolvedTheme,
      isDark,
    }),
    [mode, accentId, resolvedTheme, isDark],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppearance() {
  const value = useContext(Ctx);
  if (!value) throw new Error("AppearanceProvider missing");
  return value;
}

const MODE_OPTIONS: { id: ColorMode; icon: typeof Sun; labelKey: "theme.light" | "theme.dark" | "theme.system" }[] = [
  { id: "light", icon: Sun, labelKey: "theme.light" },
  { id: "dark", icon: Moon, labelKey: "theme.dark" },
  { id: "system", icon: Monitor, labelKey: "theme.system" },
];

/** Compact Light / Dark / System control — shared by header and Settings. */
export function AppearanceSwitcher({ size = "compact" }: { size?: "compact" | "comfortable" }) {
  const { mode, setMode } = useAppearance();
  const t = useT();
  return (
    <div
      className={`theme-mode-switch${size === "comfortable" ? " is-comfortable" : ""}`}
      role="radiogroup"
      aria-label={t("theme.colorMode")}
    >
      {MODE_OPTIONS.map(({ id, icon: Icon, labelKey }) => {
        const selected = mode === id;
        const label = t(labelKey);
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            className={selected ? "is-selected" : undefined}
            onClick={() => setMode(id)}
          >
            <Icon size={size === "comfortable" ? 18 : 16} strokeWidth={1.9} aria-hidden="true" />
            {size === "comfortable" ? <span>{label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Accent swatch row — same state as the rest of the app. */
export function AccentSwitcher() {
  const { accentId, setAccentId } = useAppearance();
  return (
    <div className="mementos-accent-row" role="listbox" aria-label="Accent color">
      {ACCENT_ORDER.map((id) => {
        const palette = ACCENT_PALETTES[id];
        return (
          <button
            key={id}
            type="button"
            role="option"
            title={palette.label}
            aria-label={palette.label}
            aria-selected={accentId === id}
            className={`mementos-accent-dot${accentId === id ? " active" : ""}`}
            style={{ background: palette.swatch }}
            onClick={() => setAccentId(id)}
          />
        );
      })}
    </div>
  );
}

export { ACCENT_PALETTES, ACCENT_ORDER, THEME_PREVIEWS };
export const THEMES = MODE_OPTIONS.map((entry) => ({ id: entry.id, label: entry.id }));
