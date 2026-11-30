import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Palette } from "lucide-react";
import {
  ACCENT_PALETTES,
  THEME_PREVIEWS,
  type AccentColorId,
  type ThemePreviewId,
} from "./lib/designTokens";
import { useT } from "./lib/i18n";

export type MementosTheme = ThemePreviewId | "system";

const THEMES: { id: MementosTheme; label: string }[] = [
  { id: "white", label: "White" },
  { id: "pink", label: "Pink" },
  { id: "dark", label: "Dark" },
  { id: "purple", label: "Purple" },
  { id: "system", label: "Системийн" },
];

/** Map legacy theme ids persisted before the White/Pink/Dark/Purple rename. */
const LEGACY_THEME_MAP: Record<string, ThemePreviewId> = {
  pure_white: "white",
  midnight: "dark",
  lavender: "purple",
  memento_light: "purple",
};

const STORAGE_KEY = "mementos.appearance.theme";
const ACCENT_KEY = "mementos.appearance.accentId";
const LEGACY_ACCENT_KEY = "mementos.appearance.accent";

type AppearanceValue = {
  theme: MementosTheme;
  setTheme: (theme: MementosTheme) => void;
  accentId: AccentColorId;
  setAccentId: (accent: AccentColorId) => void;
  /** Hex for color inputs / legacy consumers. */
  accent: string;
  setAccent: (accent: string) => void;
  resolvedTheme: ThemePreviewId;
};

const Ctx = createContext<AppearanceValue | null>(null);

function savedTheme(): MementosTheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return "purple";
    if (stored === "system") return "system";
    const migrated = LEGACY_THEME_MAP[stored] ?? stored;
    const found = THEMES.find((entry) => entry.id === migrated);
    return (found?.id as MementosTheme) || "purple";
  } catch {
    return "purple";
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

function resolveTheme(theme: MementosTheme): ThemePreviewId {
  if (theme !== "system") return theme;
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "purple";
}

function applyAccent(resolvedTheme: ThemePreviewId, accentId: AccentColorId) {
  const root = document.documentElement;
  const palette = ACCENT_PALETTES[accentId] ?? ACCENT_PALETTES.lavender;
  const soft = THEME_PREVIEWS[resolvedTheme].isDark ? palette.accentSoftDark : palette.accentSoftLight;
  root.style.setProperty("--accent", palette.accent);
  root.style.setProperty("--accent-hover", palette.accentHover);
  root.style.setProperty("--accent-soft", soft);
  root.style.setProperty("--purple", palette.accent);
  root.style.setProperty("--purple-deep", palette.accentHover);
  root.style.setProperty("--purple-light", soft);
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<MementosTheme>(savedTheme);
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
    const root = document.documentElement;
    root.dataset.mementosTheme = resolvedTheme;
    root.dataset.theme = resolvedTheme;
    root.classList.toggle("dark", THEME_PREVIEWS[resolvedTheme].isDark);
    applyAccent(resolvedTheme, accentId);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      localStorage.setItem(ACCENT_KEY, accentId);
      localStorage.removeItem(LEGACY_ACCENT_KEY);
    } catch {
      /* Private session. */
    }
  }, [theme, accentId, resolvedTheme]);

  function setAccentId(next: AccentColorId) {
    setAccentIdState(ACCENT_PALETTES[next] ? next : "lavender");
  }

  function setAccent(next: string) {
    const match = (Object.keys(ACCENT_PALETTES) as AccentColorId[]).find(
      (id) => ACCENT_PALETTES[id].accent.toLowerCase() === next.toLowerCase(),
    );
    setAccentId(match || "lavender");
  }

  const value = useMemo(
    () => ({
      theme,
      setTheme,
      accentId,
      setAccentId,
      accent: ACCENT_PALETTES[accentId].accent,
      setAccent,
      resolvedTheme,
    }),
    [theme, accentId, resolvedTheme],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppearance() {
  const value = useContext(Ctx);
  if (!value) throw new Error("AppearanceProvider missing");
  return value;
}

export function AppearanceSwitcher() {
  const { theme, setTheme } = useAppearance();
  const t = useT();
  const themeLabels: Record<Exclude<MementosTheme, never>, string> = {
    white: t("theme.white"),
    pink: t("theme.pink"),
    dark: t("theme.dark"),
    purple: t("theme.purple"),
    system: t("theme.system"),
  };
  return (
    <label className="mementos-theme-switcher" title={t("settings.appearance")}>
      <Palette size={17} aria-hidden="true" />
      <select
        aria-label={t("settings.appearance")}
        value={theme}
        onChange={(event) => setTheme(event.target.value as MementosTheme)}
      >
        {THEMES.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {themeLabels[entry.id] || entry.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export { THEMES, ACCENT_PALETTES, THEME_PREVIEWS };
