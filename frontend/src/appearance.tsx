import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, Moon, Palette, Sun } from "lucide-react";
import {
  ACCENT_ORDER,
  ACCENT_PALETTES,
  THEME_PREVIEWS,
  applyAccentTokens,
  type AccentColorId,
  type ThemePreviewId,
} from "./lib/designTokens";
import { useT } from "./lib/i18n";

/** Persisted surface theme — Light / Dark / Lavender, with legacy System preferences. */
export type MementosTheme = ThemePreviewId | "system";

/** @deprecated Prefer MementosTheme — kept for callers that still pass light/dark. */
export type ColorMode = "light" | "dark" | "system";

const SURFACE_ORDER: ThemePreviewId[] = ["classic", "midnight", "lavender"];
const STORAGE_KEY = "mementos.appearance.theme";
const ACCENT_KEY = "mementos.appearance.accentId";
const LEGACY_ACCENT_KEY = "mementos.appearance.accent";
const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

const LEGACY_THEME_MAP: Record<string, MementosTheme> = {
  white: "classic",
  pink: "classic",
  sage: "classic",
  warm_sand: "classic",
  ocean: "classic",
  purple: "lavender",
  dark: "midnight",
  light: "classic",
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
  if (!stored) return "classic";
  const migrated = LEGACY_THEME_MAP[stored] ?? stored;
  if (migrated === "system") return "system";
  if (SURFACE_ORDER.includes(migrated as ThemePreviewId)) return migrated as ThemePreviewId;
  return "classic";
}

function savedTheme(): MementosTheme {
  try {
    return normalizeTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "classic";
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
  if (typeof window !== "undefined" && window.matchMedia(SYSTEM_DARK_QUERY).matches) {
    return "midnight";
  }
  return "classic";
}

function subscribeToSystemTheme(onChange: () => void) {
  const media = window.matchMedia(SYSTEM_DARK_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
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
  const canvas = getComputedStyle(root).getPropertyValue("--bg-canvas").trim();
  if (canvas) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", canvas);
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<MementosTheme>(savedTheme);
  const [accentId, setAccentIdState] = useState<AccentColorId>(savedAccentId);
  const systemTheme = useSyncExternalStore(subscribeToSystemTheme, () => resolveTheme("system"));
  const resolvedTheme = theme === "system" ? systemTheme : theme;

  useLayoutEffect(() => {
    applyResolved(resolvedTheme);
    applyAccentTokens(accentId);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      localStorage.setItem(ACCENT_KEY, accentId);
      localStorage.removeItem(LEGACY_ACCENT_KEY);
    } catch {
      /* Private session. */
    }
  }, [theme, accentId, resolvedTheme]);

  function setTheme(next: MementosTheme | ColorMode) {
    setThemeState(normalizeTheme(next));
  }

  function setMode(next: ColorMode) {
    setTheme(next);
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

const THEME_ICONS = { classic: Sun, midnight: Moon, lavender: Palette } as const;

export function AppearanceSwitcher({ size = "compact" }: { size?: "compact" | "comfortable" }) {
  const { resolvedTheme, setTheme } = useAppearance();
  const t = useT();
  const root = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const CurrentIcon = THEME_ICONS[resolvedTheme];

  function closeAndFocus() {
    if (root.current) root.current.open = false;
    trigger.current?.focus();
  }

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const selector = root.current;
      if (selector?.open && !selector.contains(event.target as Node)) selector.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  return (
    <details ref={root} className={`ui-theme-selector ${size}`}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          event.currentTarget.open = false;
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && root.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          closeAndFocus();
        }
      }}>
      <summary ref={trigger} className="ui-theme-trigger" aria-label={t("theme.colorMode")} title={t(`theme.${resolvedTheme}`)}>
        <CurrentIcon size={18} strokeWidth={1.8} aria-hidden="true" />
      </summary>
      <div className="ui-theme-menu">
        {SURFACE_ORDER.map((id) => {
          const Icon = THEME_ICONS[id];
          return (
            <button key={id} type="button" className="ui-theme-option" aria-pressed={resolvedTheme === id}
              onClick={() => { setTheme(id); closeAndFocus(); }}>
              <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>{t(`theme.${id}`)}</span>
              {resolvedTheme === id && <Check size={15} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </details>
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
