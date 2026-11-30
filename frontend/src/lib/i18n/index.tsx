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
import type { Locale, Messages } from "./types";

export type { Locale, Messages };
export { en, mn };

export const STORAGE_KEY = "mementos.locale";

const catalogs: Record<Locale, Messages> = { mn, en };

type MessageLeaf = string;
type DotPath<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends MessageLeaf
    ? Prefix extends ""
      ? K
      : `${Prefix}.${K}`
    : DotPath<T[K], Prefix extends "" ? K : `${Prefix}.${K}`>;
}[keyof T & string];

export type MessagePath = DotPath<Messages>;

type LocaleValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (path: MessagePath | string) => string;
  messages: Messages;
};

const Ctx = createContext<LocaleValue | null>(null);

function readStoredLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "mn") return stored;
  } catch {
    /* Private / blocked storage. */
  }
  return "mn";
}

function resolvePath(messages: Messages, path: string): string {
  const parts = path.split(".");
  let cursor: unknown = messages;
  for (const part of parts) {
    if (cursor == null || typeof cursor !== "object") return path;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === "string" ? cursor : path;
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readStoredLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      /* Private / blocked storage. */
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next === "en" ? "en" : "mn");
  }, []);

  const messages = catalogs[locale];

  const t = useCallback(
    (path: MessagePath | string) => resolvePath(messages, path),
    [messages],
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
