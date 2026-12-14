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

// Six approved palettes; independent accent selection remains available.
export const THEME_SURFACES = {
  classic:   { canvas:"#F8F6FC", panel:"#ECE7F5", panelInk:"#322649", surface:"#FFFFFF", ink:"#292333", muted:"#5C506D", hover:"#E6DFF0", border:"#D8CFE7", control:"#8A7C9D", accent:"#7955BD" },
  midnight:  { canvas:"#171820", panel:"#222430", panelInk:"#E8E7F2", surface:"#2C2F3C", ink:"#F4F4F8", muted:"#BFC2D1", hover:"#393C4B", border:"#444757", control:"#8B90A6", accent:"#B69DED" },
  lavender:  { canvas:"#F3EDF9", panel:"#E6D9F2", panelInk:"#48335F", surface:"#FFFCFF", ink:"#392B4D", muted:"#59466D", hover:"#E3D5F1", border:"#D4C2E7", control:"#89739D", accent:"#7952A8" },
  sage:      { canvas:"#E9F0E9", panel:"#D8E7DA", panelInk:"#294B37", surface:"#F8FCF8", ink:"#233B2D", muted:"#405C49", hover:"#D2E2D5", border:"#C5D8C8", control:"#6E8874", accent:"#477653" },
  warm_sand: { canvas:"#F7EFE4", panel:"#EADBC8", panelInk:"#573C28", surface:"#FFFCF7", ink:"#47362A", muted:"#66503D", hover:"#E8D8C4", border:"#D9C5AC", control:"#927B60", accent:"#8D5634" },
  ocean:     { canvas:"#E8F1F8", panel:"#D5E5F3", panelInk:"#274962", surface:"#FBFDFF", ink:"#243D56", muted:"#415D77", hover:"#CFDFEE", border:"#BFD3E5", control:"#6F89A1", accent:"#35628E" },
} as const satisfies Record<ThemePreviewId, Record<string,string>>;

const labels: Record<ThemePreviewId,string> = {
  classic:"Classic", midnight:"Midnight", lavender:"Lavender", sage:"Sage", warm_sand:"Warm Sand", ocean:"Ocean",
};
export const THEME_PREVIEWS = Object.fromEntries(
  (Object.keys(THEME_SURFACES) as ThemePreviewId[]).map(id => {
    const t = THEME_SURFACES[id];
    return [id,{ label: labels[id], previewBg:t.canvas, previewSurface:t.panel, previewBorder:t.border, isDark:id==="midnight" }];
  })
) as Record<ThemePreviewId,{label:string;previewBg:string;previewSurface:string;previewBorder:string;isDark:boolean}>;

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


// Hex-only WCAG contrast helpers; no runtime dependencies.
function channels(hex: string): number[] {
  return hex.slice(1).match(/.{2}/g)!.map(v => parseInt(v,16));
}
export function contrast(a: string,b: string): number {
  const luminance = (hex: string) => channels(hex).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
    .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  const x=luminance(a), y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export function mix(a:string,b:string,amount:number):string {
  const bc=channels(b);
  return "#"+channels(a).map((x,i)=>Math.round(x+(bc[i]-x)*amount).toString(16).padStart(2,"0")).join("");
}
export function foreground(bg:string):string {
  return contrast(bg,"#FFFFFF")>=contrast(bg,"#000000")?"#FFFFFF":"#000000";
}
export function resolvedAccent(theme:ThemePreviewId,accentId:AccentColorId) {
  const t=THEME_SURFACES[theme], dark=isDarkTheme(theme);
  // Existing explicit accent choices remain independent of the surface theme.
  const base=ACCENT_PALETTES[accentId]?.accent ?? t.accent;
  const target=dark?"#FFFFFF":"#000000";
  let accent=base, soft=t.surface, hover=base;
  for(let i=0;i<=100;i++){
    accent=mix(base,target,i/100);
    soft=mix(t.surface,accent,.12);
    hover=mix(accent,target,.12);
    const fg=foreground(accent);
    if([t.canvas,t.panel,t.surface,t.hover,soft].every(bg=>contrast(accent,bg)>=4.5)
      && contrast(fg,accent)>=4.5 && contrast(fg,hover)>=4.5) return {accent,soft,hover,fg};
  }
  return {accent,soft,hover,fg:foreground(accent)};
}
export function applyAccentTokens(resolvedTheme:ThemePreviewId,accentId:AccentColorId) {
  const root=document.documentElement, t=THEME_SURFACES[resolvedTheme];
  const palette=ACCENT_PALETTES[accentId] ?? ACCENT_PALETTES.lavender;
  const dark=isDarkTheme(resolvedTheme);
  const {accent,soft,hover,fg}=resolvedAccent(resolvedTheme,palette.id);
  root.dataset.accent=palette.id;
  const tokens:Record<string,string>={
    "--accent":accent,"--accent-hover":hover,"--accent-soft":soft,"--accent-fg":fg,
    "--accent-ring":accent,"--accent-swatch":palette.swatch,
    "--purple":accent,"--purple-deep":hover,"--purple-light":soft,
    "--logo-plate":dark?"#F4F4F8":"#141414","--logo-mark":dark?"#141414":"#FFFFFF",
    "--logo-container-bg":t.panel,"--logo-border":t.control,
    "--status-success":STATUS_COLORS.finished,"--status-warning":STATUS_COLORS.reviewing,
    "--status-danger":STATUS_COLORS.danger,"--status-info":STATUS_COLORS.active,
    "--status-pending":STATUS_COLORS.pending,"--status-active":STATUS_COLORS.active,
    "--status-reviewing":STATUS_COLORS.reviewing,"--status-upgrading":STATUS_COLORS.upgrading,
    "--status-finished":STATUS_COLORS.finished,"--review":STATUS_COLORS.reviewing,
    "--priority-urgent":STATUS_COLORS.priorityUrgent,"--priority-watch":STATUS_COLORS.priorityWatch,
    "--priority-normal":STATUS_COLORS.priorityNormal,
  };
  Object.entries(tokens).forEach(([key,value])=>root.style.setProperty(key,value));
}

