/** Centralized visual tokens — theme surfaces + accent interactive colors. */

export type AccentColorId = "lavender" | "iris" | "sage" | "amber" | "rose" | "slate";

export type ThemePreviewId = "classic" | "midnight" | "lavender";

export type AccentPalette = {
  id: AccentColorId;
  /** Display name: Purple, Indigo, Emerald, Orange, Rose, Slate */
  label: string;
  accent: string;
  swatch: string;
};

/**
 * Six product accents. Storage ids stay stable; labels match product naming.
 */
export const ACCENT_PALETTES: Record<AccentColorId, AccentPalette> = {
  lavender: {
    id: "lavender",
    label: "Purple",
    accent: "#7955BD",
    swatch: "#8B6CE8",
  },
  iris: {
    id: "iris",
    label: "Indigo",
    accent: "#545AE8",
    swatch: "#5E64EC",
  },
  sage: {
    id: "sage",
    label: "Emerald",
    accent: "#188664",
    swatch: "#229A74",
  },
  amber: {
    id: "amber",
    label: "Orange",
    accent: "#C46E13",
    swatch: "#D97B18",
  },
  rose: {
    id: "rose",
    label: "Rose",
    accent: "#CF3A63",
    swatch: "#DF4872",
  },
  slate: {
    id: "slate",
    label: "Slate",
    accent: "#3F485E",
    swatch: "#475569",
  },
};

export const ACCENT_ORDER: AccentColorId[] = ["lavender", "iris", "sage", "amber", "rose", "slate"];

export const THEME_PREVIEWS: Record<ThemePreviewId, { label: string; isDark: boolean }> = {
  classic: { label: "Light", isDark: false },
  midnight: { label: "Dark", isDark: true },
  lavender: { label: "Lavender", isDark: false },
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

/** Apply the saved accent and stable semantic status tokens. */
export function applyAccentTokens(accentId: AccentColorId) {
  const root = document.documentElement;
  root.dataset.accent = ACCENT_PALETTES[accentId]?.id ?? "lavender";
  root.style.setProperty("--accent-swatch", ACCENT_PALETTES[accentId]?.swatch ?? ACCENT_PALETTES.lavender.swatch);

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
