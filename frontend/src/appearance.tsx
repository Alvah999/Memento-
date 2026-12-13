import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ACCENT_ORDER,
  ACCENT_PALETTES,
  THEME_PREVIEWS,
  applyAccentTokens,
  type AccentColorId,
  type ThemePreviewId,
} from "./lib/designTokens";
import { useT } from "./lib/i18n";

/** Persisted surface theme — Classic / Lavender / Sage / Warm Sand / Ocean / Midnight (+ System). */
export type MementosTheme = ThemePreviewId | "system";

/** @deprecated Prefer MementosTheme — kept for callers that still pass light/dark. */
export type ColorMode = "light" | "dark" | "system";

const SURFACE_ORDER: ThemePreviewId[] = ["classic", "lavender", "sage", "warm_sand", "ocean", "midnight"];
const STORAGE_KEY = "mementos.appearance.theme";
const ACCENT_KEY = "mementos.appearance.accentId";
const LEGACY_ACCENT_KEY = "mementos.appearance.accent";

const LEGACY_THEME_MAP: Record<string, MementosTheme> = {
  white: "classic",
  pink: "warm_sand",
  purple: "lavender",
  dark: "midnight",
  light: "lavender",
  pure_white: "classic",
  memento_light: "lavender",
};

type AppearanceValue = {
  theme: MementosTheme;
  setTheme: (theme: MementosTheme | ColorMode) => void;
  /** Alias of theme for older Light/Dark consumers. */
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

function normalizeTheme(stored: string | null): MementosTheme {
  if (!stored) return "lavender";
  const migrated = LEGACY_THEME_MAP[stored] ?? stored;
  if (migrated === "system") return "system";
  if (SURFACE_ORDER.includes(migrated as ThemePreviewId)) return migrated as ThemePreviewId;
  return "lavender";
}

function savedTheme(): MementosTheme {
  try {
    return normalizeTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "lavender";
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

export function resolveTheme(theme: MementosTheme): ThemePreviewId {
  if (theme !== "system") return theme;
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "midnight";
  }
  return "lavender";
}

function themeToMode(theme: MementosTheme, resolved: ThemePreviewId): ColorMode {
  if (theme === "system") return "system";
  return THEME_PREVIEWS[resolved].isDark ? "dark" : "light";
}

function applyResolved(resolvedTheme: ThemePreviewId) {
  const root = document.documentElement;
  root.dataset.mementosTheme = resolvedTheme;
  root.dataset.theme = resolvedTheme;
  root.classList.toggle("dark", THEME_PREVIEWS[resolvedTheme].isDark);
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<MementosTheme>(savedTheme);
  const [accentId, setAccentIdState] = useState<AccentColorId>(savedAccentId);
  const [resolvedTheme, setResolvedTheme] = useState<ThemePreviewId>(() => resolveTheme(savedTheme()));

  useEffect(() => {
    const apply = () => setResolvedTheme(resolveTheme(theme));
    apply();
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    applyResolved(resolvedTheme);
    applyAccentTokens(resolvedTheme, accentId);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      localStorage.setItem(ACCENT_KEY, accentId);
      localStorage.removeItem(LEGACY_ACCENT_KEY);
    } catch {
      /* Private session. */
    }
  }, [theme, accentId, resolvedTheme]);

  function setTheme(next: MementosTheme | ColorMode) {
    if (next === "light") {
      setThemeState("lavender");
      return;
    }
    if (next === "dark") {
      setThemeState("midnight");
      return;
    }
    if (next === "system") {
      setThemeState("system");
      return;
    }
    setThemeState(normalizeTheme(next));
  }

  function setMode(next: ColorMode) {
    if (next === "light") setThemeState("lavender");
    else if (next === "dark") setThemeState("midnight");
    else setThemeState(next);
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
  const mode = themeToMode(theme, resolvedTheme);

  const value = useMemo(
    () => ({
      theme,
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
    [theme, mode, accentId, resolvedTheme, isDark],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppearance() {
  const value = useContext(Ctx);
  if (!value) throw new Error("AppearanceProvider missing");
  return value;
}

const THEME_LABEL_KEYS: Record<
  ThemePreviewId,
  "theme.classic" | "theme.midnight" | "theme.lavender" | "theme.sage" | "theme.warm_sand" | "theme.ocean"
> = {
  classic: "theme.classic",
  midnight: "theme.midnight",
  lavender: "theme.lavender",
  sage: "theme.sage",
  warm_sand: "theme.warm_sand",
  ocean: "theme.ocean",
};

/** Compact header control + comfortable Settings cards for surface themes. */
export function AppearanceSwitcher({ size = "compact" }: { size?: "compact" | "comfortable" }) {
  const { theme, setTheme, resolvedTheme } = useAppearance();
  const t = useT();
  const selected = theme === "system" ? resolvedTheme : theme;

  if (size === "comfortable") {
    return (
      <div className="mementos-theme-grid" role="radiogroup" aria-label={t("theme.colorMode")}>
        {SURFACE_ORDER.map((id) => {
          const preview = THEME_PREVIEWS[id];
          const label = t(THEME_LABEL_KEYS[id]);
          const active = selected === id && theme !== "system";
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`mementos-theme-card${active ? " active" : ""}`}
              onClick={() => setTheme(id)}
            >
              <span
                className="mementos-theme-swatch"
                style={{
                  background: `linear-gradient(135deg, ${preview.previewBg} 0%, ${preview.previewSurface} 55%, ${preview.previewBorder} 100%)`,
                }}
                aria-hidden="true"
              />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="theme-mode-switch" role="radiogroup" aria-label={t("theme.colorMode")}>
      {SURFACE_ORDER.map((id) => {
        const preview = THEME_PREVIEWS[id];
        const label = t(THEME_LABEL_KEYS[id]);
        const active = selected === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            className={active ? "is-selected" : undefined}
            onClick={() => setTheme(id)}
          >
            <span
              className="theme-mode-swatch"
              style={{ background: preview.previewSurface, boxShadow: `inset 0 0 0 1px ${preview.previewBorder}` }}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}

/** Accent swatch row — same state as the rest of the app. */
export function AccentSwitcher() {
  const { accentId, setAccentId } = useAppearance();
  const t = useT();
  return (
    <div className="mementos-accent-row" role="listbox" aria-label={t("theme.accent")}>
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

export { ACCENT_PALETTES, ACCENT_ORDER, THEME_PREVIEWS, SURFACE_ORDER };
export const THEMES = SURFACE_ORDER.map((id) => ({ id, label: THEME_PREVIEWS[id].label }));
