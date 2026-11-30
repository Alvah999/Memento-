import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Palette } from "lucide-react";

export type MementosTheme = "memento_light" | "midnight" | "pure_white" | "lavender";
const THEMES: { id: MementosTheme; label: string }[] = [
  { id: "memento_light", label: "Memento Light" },
  { id: "midnight", label: "Midnight" },
  { id: "pure_white", label: "Pure White" },
  { id: "lavender", label: "Lavender" },
];
const STORAGE_KEY = "mementos.appearance.theme";
type AppearanceValue = { theme: MementosTheme; setTheme: (theme: MementosTheme) => void };
const Ctx = createContext<AppearanceValue | null>(null);

function savedTheme(): MementosTheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const found = THEMES.find((entry) => entry.id === stored);
    return found?.id || "memento_light";
  } catch { return "memento_light"; }
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<MementosTheme>(savedTheme);
  useEffect(() => {
    document.documentElement.dataset.mementosTheme = theme;
    try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* Private session. */ }
  }, [theme]);
  const value = useMemo(() => ({ theme, setTheme }), [theme]);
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
      <select aria-label="Дэлгэцийн загвар" value={theme} onChange={(event) => setTheme(event.target.value as MementosTheme)}>
        {THEMES.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
      </select>
    </label>
  );
}
