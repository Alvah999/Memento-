/** Presentation only. Never updates task priority, deadlines, or database status. */
export type DeadlineUrgency = "urgent" | "watch" | "normal" | "undated";
export type DeadlineTask = { id: string; status: string; due_date?: string | null; archived?: boolean };
export const WATCH_DAYS = 3; // UI default: next three calendar days, not a business policy change.

function dayNumber(value?: string | null): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date.getTime() / 86400000;
}

/** Supply today and due dates as calendar days in the app's scheduling timezone. */
export function deadlineInfo(dueDate: string | null | undefined, today: string): {
  urgency: DeadlineUrgency; days: number | null;
} {
  const due = dayNumber(dueDate);
  const current = dayNumber(today);
  if (due === null || current === null) return { urgency: "undated", days: null };
  const days = due - current;
  return { urgency: days <= 0 ? "urgent" : days <= WATCH_DAYS ? "watch" : "normal", days };
}

/** The caller must already have scoped rows to the signed-in user's assignments and active brand. */
export function orderedMyWork<T extends DeadlineTask>(rows: readonly T[], today: string): T[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    // Existing MEMENTOS "done" means Manager-approved/completed; do not hide review or revision.
    if (row.status === "done" || row.archived || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  }).map((row, index) => ({ row, index, info: deadlineInfo(row.due_date, today) }))
    .sort((a, b) => {
      const ad = a.info.days;
      const bd = b.info.days;
      if (ad === null && bd === null) return a.index - b.index;
      if (ad === null) return 1;
      if (bd === null) return -1;
      return ad - bd || a.index - b.index;
    }).map(entry => entry.row);
}
