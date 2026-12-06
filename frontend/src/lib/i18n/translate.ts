import { en } from "./en";
import { mn } from "./mn";
import type { DictionaryShape, Language } from "./types";

/** Locale catalogs share structure; string values may differ by language. */
export type Messages = DictionaryShape<typeof mn>;

type MessageLeaf = string;
type DotPath<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends MessageLeaf
    ? Prefix extends ""
      ? K
      : `${Prefix}.${K}`
    : DotPath<T[K], Prefix extends "" ? K : `${Prefix}.${K}`>;
}[keyof T & string];

export type MessagePath = DotPath<typeof mn>;

const catalogs: Record<Language, Messages> = {
  mn,
  en,
};

function resolvePath(messages: Messages, path: string): string | undefined {
  const parts = path.split(".");
  let cursor: unknown = messages;
  for (const part of parts) {
    if (cursor == null || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === "string" ? cursor : undefined;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    params[key] === undefined || params[key] === null ? `{${key}}` : String(params[key]),
  );
}

/**
 * Resolve a nested key for the active locale.
 * Missing MN falls back to EN; missing EN falls back to MN; else returns the path.
 */
export function translate(
  locale: Language,
  path: MessagePath | string,
  params?: Record<string, string | number>,
): string {
  const primary = resolvePath(catalogs[locale], path);
  if (primary) return interpolate(primary, params);
  const fallbackLocale: Language = locale === "mn" ? "en" : "mn";
  const fallback = resolvePath(catalogs[fallbackLocale], path);
  if (fallback) return interpolate(fallback, params);
  return path;
}

export function getMessages(locale: Language): Messages {
  return catalogs[locale];
}
