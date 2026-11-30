/** Visual design tokens adapted from mementos—customizable-dashboard. */

export type AccentColorId = "lavender" | "iris" | "sage" | "amber" | "rose" | "slate";

export type ThemePreviewId = "white" | "pink" | "dark" | "purple";

export type AccentPalette = {
  id: AccentColorId;
  label: string;
  accent: string;
  accentHover: string;
  accentSoftLight: string;
  accentSoftDark: string;
  swatch: string;
};

export const ACCENT_PALETTES: Record<AccentColorId, AccentPalette> = {
  lavender: {
    id: "lavender",
    label: "Lavender",
    accent: "#7C5CE6",
    accentHover: "#6A48DB",
    accentSoftLight: "#EFEAFD",
    accentSoftDark: "rgba(124, 92, 230, 0.18)",
    swatch: "#8B6CE8",
  },
  iris: {
    id: "iris",
    label: "Iris",
    accent: "#545AE8",
    accentHover: "#4349D6",
    accentSoftLight: "#ECEEFE",
    accentSoftDark: "rgba(84, 90, 232, 0.2)",
    swatch: "#5E64EC",
  },
  sage: {
    id: "sage",
    label: "Sage",
    accent: "#188664",
    accentHover: "#136E52",
    accentSoftLight: "#E8F6F1",
    accentSoftDark: "rgba(24, 134, 100, 0.2)",
    swatch: "#229A74",
  },
  amber: {
    id: "amber",
    label: "Amber",
    accent: "#C46E13",
    accentHover: "#A95C0E",
    accentSoftLight: "#FBF2E6",
    accentSoftDark: "rgba(196, 110, 19, 0.2)",
    swatch: "#D97B18",
  },
  rose: {
    id: "rose",
    label: "Rose",
    accent: "#CF3A63",
    accentHover: "#B52D53",
    accentSoftLight: "#FCECF1",
    accentSoftDark: "rgba(207, 58, 99, 0.2)",
    swatch: "#DF4872",
  },
  slate: {
    id: "slate",
    label: "Slate",
    accent: "#3F485E",
    accentHover: "#2E3648",
    accentSoftLight: "#EEF0F4",
    accentSoftDark: "rgba(148, 163, 184, 0.2)",
    swatch: "#475569",
  },
};

export const THEME_PREVIEWS: Record<ThemePreviewId, { label: string; previewBg: string; previewSurface: string; previewBorder: string; isDark: boolean }> = {
  white: {
    label: "White",
    previewBg: "#F4F4F6",
    previewSurface: "#FFFFFF",
    previewBorder: "#E6E6EC",
    isDark: false,
  },
  pink: {
    label: "Pink",
    previewBg: "#F8EDEE",
    previewSurface: "#FFF8F9",
    previewBorder: "#EFD8DC",
    isDark: false,
  },
  dark: {
    label: "Dark",
    previewBg: "#0B0C12",
    previewSurface: "#131520",
    previewBorder: "#23273A",
    isDark: true,
  },
  purple: {
    label: "Purple",
    previewBg: "#EFEAF9",
    previewSurface: "#FCFAFF",
    previewBorder: "#DCD2F0",
    isDark: false,
  },
};
