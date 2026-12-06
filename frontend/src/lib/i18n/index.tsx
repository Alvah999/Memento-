import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { en } from "./en";
import { mn } from "./mn";
import { getMessages, translate, type MessagePath, type Messages } from "./translate";
import type { Language, Locale } from "./types";

export type { Language, Locale, MessagePath, Messages };
export type { DictionaryShape } from "./types";
export { en, mn, translate };

export const STORAGE_KEY = "mementos.locale";

type LocaleValue = {
  locale: Language;
  setLocale: (locale: Language) => void;
  t: (path: MessagePath | string, params?: Record<string, string | number>) => string;
  messages: Messages;
};

const Ctx = createContext<LocaleValue | null>(null);

function readStoredLocale(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "mn") return stored;
  } catch {
    /* Private / blocked storage. */
  }
  return "mn";
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Language>(readStoredLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.setAttribute("data-lang", locale);
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      /* Private / blocked storage. */
    }
  }, [locale]);

  const setLocale = useCallback((next: Language) => {
    setLocaleState(next === "en" ? "en" : "mn");
  }, []);

  const messages = getMessages(locale);

  const t = useCallback(
    (path: MessagePath | string, params?: Record<string, string | number>) =>
      translate(locale, path, params),
    [locale],
  );

  const value = useMemo(
    () => ({ locale, setLocale, t, messages }),
    [locale, setLocale, t, messages],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocale() {
  const value = useContext(Ctx);
  if (!value) throw new Error("LocaleProvider missing");
  return value;
}

/** Shorthand: returns only the translator. */
export function useT() {
  return useLocale().t;
}
