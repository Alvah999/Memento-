/** Supported UI locales. Mongolian is the product default. */
export type Language = "mn" | "en";
/** @deprecated Prefer Language — kept for existing imports. */
export type Locale = Language;

/**
 * Deep string-shaped mirror of a dictionary. Enforces matching keys across
 * locales without forcing English strings to equal Mongolian values.
 */
export type DictionaryShape<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? DictionaryShape<U>[]
    : T extends object
      ? { [K in keyof T]: DictionaryShape<T[K]> }
      : T;
