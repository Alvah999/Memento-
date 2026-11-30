import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Palette } from "lucide-react";

export type MementosTheme = "memento_light" | "midnight" | "pure_white" | "lavender" | "system";
const THEMES: { id: MementosTheme; label: string }[] = [
  { id: "memento_light", label: "Memento Light" },
  { id: "midnight", label: "Midnight" },
  { id: "pure_white", label: "Pure White" },
  { id: "lavender", label: "Lavender" },
  { id: "system", label: "Системийн" },
];
const STORAGE_KEY = "mementos.appearance.theme";
const ACCENT_KEY = "mementos.appearance.accent";
const DEFAULT_ACCENT = "#7C5CE6";

type AppearanceValue = {
  theme: MementosTheme;
  setTheme: (theme: MementosTheme) => void;
  accent: string;
  setAccent: (accent: string) => void;
  resolvedTheme: Exclude<MementosTheme, "system">;
};

const Ctx = createContext<AppearanceValue | null>(null);

function savedTheme(): MementosTheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const found = THEMES.find((entry) => entry.id === stored);
    return found?.id || "memento_light";
  } catch {
    return "memento_light";
  }
}

function savedAccent(): string {
  try {
    return localStorage.getItem(ACCENT_KEY) || DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

function resolveTheme(theme: MementosTheme): Exclude<MementosTheme, "system"> {
  if (theme !== "system") return theme;
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "midnight";
  }
  return "memento_light";
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<MementosTheme>(savedTheme);
  const [accent, setAccent] = useState(savedAccent);
  const [resolvedTheme, setResolvedTheme] = useState<Exclude<MementosTheme, "system">>(() => resolveTheme(savedTheme()));

  useEffect(() => {
    const apply = () => setResolvedTheme(resolveTheme(theme));
    apply();
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.mementosTheme = resolvedTheme;
    document.documentElement.style.setProperty("--purple", accent);
    document.documentElement.style.setProperty("--purple-deep", accent);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      localStorage.setItem(ACCENT_KEY, accent);
    } catch {
      /* Private session. */
    }
  }, [theme, accent, resolvedTheme]);

  const value = useMemo(
    () => ({ theme, setTheme, accent, setAccent, resolvedTheme }),
    [theme, accent, resolvedTheme],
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
  return (
    <label className="mementos-theme-switcher" title="Дэлгэцийн загвар">
      <Palette size={17} aria-hidden="true" />
      <select
        aria-label="Дэлгэцийн загвар"
        value={theme}
        onChange={(event) => setTheme(event.target.value as MementosTheme)}
      >
        {THEMES.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export { THEMES };
