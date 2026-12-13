/** Centralized visual tokens — theme surfaces + accent interactive colors. */

export type AccentColorId = "lavender" | "iris" | "sage" | "amber" | "rose" | "slate";

export type ThemePreviewId = "classic" | "midnight" | "lavender" | "sage" | "warm_sand" | "ocean";

export type AccentPalette = {
  id: AccentColorId;
  /** Display name: Purple, Indigo, Emerald, Orange, Rose, Slate */
  label: string;
  accent: string;
  accentHover: string;
  /** Text/icon on solid accent (buttons, selected tabs). */
  accentFg: string;
  accentSoftLight: string;
  accentSoftDark: string;
  swatch: string;
};

/**
 * Six product accents. Storage ids stay stable; labels match product naming.
 * Soft fills are tuned for readable accent-colored text on top in each mode.
 */
export const ACCENT_PALETTES: Record<AccentColorId, AccentPalette> = {
  lavender: {
    id: "lavender",
    label: "Purple",
    accent: "#7955BD",
    accentHover: "#6845A8",
    accentFg: "#FFFFFF",
    accentSoftLight: "#EEE7FA",
    accentSoftDark: "rgba(139, 108, 232, 0.22)",
    swatch: "#8B6CE8",
  },
  iris: {
    id: "iris",
    label: "Indigo",
    accent: "#545AE8",
    accentHover: "#4349D6",
    accentFg: "#FFFFFF",
    accentSoftLight: "#ECEEFE",
    accentSoftDark: "rgba(94, 100, 236, 0.22)",
    swatch: "#5E64EC",
  },
  sage: {
    id: "sage",
    label: "Emerald",
    accent: "#188664",
    accentHover: "#136E52",
    accentFg: "#FFFFFF",
    accentSoftLight: "#E8F6F1",
    accentSoftDark: "rgba(34, 154, 116, 0.22)",
    swatch: "#229A74",
  },
  amber: {
    id: "amber",
    label: "Orange",
    accent: "#C46E13",
    accentHover: "#A95C0E",
    accentFg: "#FFFFFF",
    accentSoftLight: "#FBF2E6",
    accentSoftDark: "rgba(217, 123, 24, 0.22)",
    swatch: "#D97B18",
  },
  rose: {
    id: "rose",
    label: "Rose",
    accent: "#CF3A63",
    accentHover: "#B52D53",
    accentFg: "#FFFFFF",
    accentSoftLight: "#FCECF1",
    accentSoftDark: "rgba(223, 72, 114, 0.22)",
    swatch: "#DF4872",
  },
  slate: {
    id: "slate",
    label: "Slate",
    accent: "#3F485E",
    accentHover: "#2E3648",
    accentFg: "#FFFFFF",
    accentSoftLight: "#EEF0F4",
    accentSoftDark: "rgba(148, 163, 184, 0.22)",
    swatch: "#475569",
  },
};

export const ACCENT_ORDER: AccentColorId[] = ["lavender", "iris", "sage", "amber", "rose", "slate"];

export const THEME_PREVIEWS: Record<
  ThemePreviewId,
  { label: string; previewBg: string; previewSurface: string; previewBorder: string; isDark: boolean }
> = {
  classic: {
    label: "Classic",
    previewBg: "#F4F4F6",
    previewSurface: "#FFFFFF",
    previewBorder: "#E6E6EC",
    isDark: false,
  },
  midnight: {
    label: "Midnight",
    previewBg: "#0B0C12",
    previewSurface: "#131520",
    previewBorder: "#23273A",
    isDark: true,
  },
  lavender: {
    label: "Lavender",
    previewBg: "#F8F6FC",
    previewSurface: "#FFFFFF",
    previewBorder: "#E9E3F0",
    isDark: false,
  },
  sage: {
    label: "Sage",
    previewBg: "#EEF4F0",
    previewSurface: "#FAFCFB",
    previewBorder: "#C5D9CC",
    isDark: false,
  },
  warm_sand: {
    label: "Warm Sand",
    previewBg: "#F5F0E8",
    previewSurface: "#FFFCF7",
    previewBorder: "#DDD2C2",
    isDark: false,
  },
  ocean: {
    label: "Ocean",
    previewBg: "#EEF3F8",
    previewSurface: "#FAFCFE",
    previewBorder: "#C5D5E3",
    isDark: false,
  },
};

/** Semantic status / priority — never driven by accent selection. */
export const STATUS_COLORS = {
  success: "#16A34A",
  warning: "#D97706",
  danger: "#DC2626",
  info: "#2563EB",
  pending: "#64748B",
  active: "#2563EB",
  reviewing: "#D97706",
  upgrading: "#9333EA",
  finished: "#16A34A",
  priorityUrgent: "#DC2626",
  priorityWatch: "#CA8A04",
  priorityNormal: "#16A34A",
} as const;

export function isDarkTheme(resolved: ThemePreviewId): boolean {
  return THEME_PREVIEWS[resolved]?.isDark === true;
}

/**
 * Apply accent + logo semantic variables onto :root.
 * Legacy --purple* aliases track accent so existing CSS keeps working.
 */
export function applyAccentTokens(resolvedTheme: ThemePreviewId, accentId: AccentColorId) {
  const root = document.documentElement;
  const palette = ACCENT_PALETTES[accentId] ?? ACCENT_PALETTES.lavender;
  const dark = isDarkTheme(resolvedTheme);
  const soft = dark ? palette.accentSoftDark : palette.accentSoftLight;

  root.dataset.accent = palette.id;

  root.style.setProperty("--accent", palette.accent);
  root.style.setProperty("--accent-hover", palette.accentHover);
  root.style.setProperty("--accent-soft", soft);
  root.style.setProperty("--accent-fg", palette.accentFg);
  root.style.setProperty("--accent-ring", soft);
  root.style.setProperty("--accent-swatch", palette.swatch);

  /* Legacy aliases used across styles.css / mementos-design.css */
  root.style.setProperty("--purple", palette.accent);
  root.style.setProperty("--purple-deep", palette.accentHover);
  root.style.setProperty("--purple-light", soft);

  /* Logo: exact geometry; plate/mark flip by theme; container = accent @ 15% */
  root.style.setProperty("--logo-plate", dark ? "#F4F4F8" : "#141414");
  root.style.setProperty("--logo-mark", dark ? "#141414" : "#FFFFFF");
  root.style.setProperty("--logo-container-bg", `color-mix(in srgb, ${palette.accent} 15%, transparent)`);

  /* Keep semantic status tokens stable (approved lifecycle palette). */
  root.style.setProperty("--status-success", STATUS_COLORS.finished);
  root.style.setProperty("--status-warning", STATUS_COLORS.reviewing);
  root.style.setProperty("--status-danger", STATUS_COLORS.danger);
  root.style.setProperty("--status-info", STATUS_COLORS.active);
  root.style.setProperty("--status-pending", STATUS_COLORS.pending);
  root.style.setProperty("--status-active", STATUS_COLORS.active);
  root.style.setProperty("--status-reviewing", STATUS_COLORS.reviewing);
  root.style.setProperty("--status-upgrading", STATUS_COLORS.upgrading);
  root.style.setProperty("--status-finished", STATUS_COLORS.finished);
  root.style.setProperty("--review", STATUS_COLORS.reviewing);
  root.style.setProperty("--priority-urgent", STATUS_COLORS.priorityUrgent);
  root.style.setProperty("--priority-watch", STATUS_COLORS.priorityWatch);
  root.style.setProperty("--priority-normal", STATUS_COLORS.priorityNormal);
}
