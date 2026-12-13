/** Approved lifecycle status palette — Projects, Tasks, Dashboard. */

export const LIFECYCLE_STATUS_COLORS = {
  pending: "#64748B",
  active: "#2563EB",
  reviewing: "#D97706",
  upgrading: "#9333EA",
  finished: "#16A34A",
} as const;

export type LifecycleSemantic = keyof typeof LIFECYCLE_STATUS_COLORS;

/** Map API status values to approved semantics. */
export function lifecycleSemantic(status: string): LifecycleSemantic {
  switch (status) {
    case "planned":
    case "todo":
      return "pending";
    case "in_progress":
    case "active":
      return "active";
    case "review":
    case "in_review":
      return "reviewing";
    case "revision":
      return "upgrading";
    case "done":
    case "published":
    case "finished":
      return "finished";
    default:
      return "pending";
  }
}

export function lifecycleColor(status: string): string {
  return LIFECYCLE_STATUS_COLORS[lifecycleSemantic(status)];
}

/** Bold project accent vs lighter task accent on the unified board. */
export function lifecycleColorForKind(status: string, kind: "project" | "task"): string {
  const hex = lifecycleColor(status);
  if (kind === "project") return hex;
  return `color-mix(in srgb, ${hex} 58%, white)`;
}

/** Soft fill for badges / chips (readable on light surfaces). */
export function lifecycleSoft(status: string): string {
  const hex = lifecycleColor(status);
  return `color-mix(in srgb, ${hex} 14%, transparent)`;
}

/** Map lifecycle column ↔ project / task API status. */
export const LIFECYCLE_COLUMNS: {
  key: LifecycleSemantic;
  project: string;
  task: string;
}[] = [
  { key: "pending", project: "planned", task: "todo" },
  { key: "active", project: "in_progress", task: "in_progress" },
  { key: "reviewing", project: "review", task: "in_review" },
  { key: "upgrading", project: "revision", task: "revision" },
  { key: "finished", project: "done", task: "done" },
];

export function applyLifecycleStatusTokens(root: CSSStyleDeclaration = document.documentElement.style) {
  root.setProperty("--status-pending", LIFECYCLE_STATUS_COLORS.pending);
  root.setProperty("--status-active", LIFECYCLE_STATUS_COLORS.active);
  root.setProperty("--status-reviewing", LIFECYCLE_STATUS_COLORS.reviewing);
  root.setProperty("--status-upgrading", LIFECYCLE_STATUS_COLORS.upgrading);
  root.setProperty("--status-finished", LIFECYCLE_STATUS_COLORS.finished);
  /* Keep prior semantic aliases aligned with the approved set. */
  root.setProperty("--status-info", LIFECYCLE_STATUS_COLORS.active);
  root.setProperty("--status-warning", LIFECYCLE_STATUS_COLORS.reviewing);
  root.setProperty("--status-success", LIFECYCLE_STATUS_COLORS.finished);
  root.setProperty("--review", LIFECYCLE_STATUS_COLORS.reviewing);
}
