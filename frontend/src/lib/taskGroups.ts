/**
 * Shared My Tasks grouping for the Dashboard and the Tasks workspace.
 * Precedence: Completed → Under Review → In Progress → Overdue → Today → Upcoming.
 * A task appears in exactly one bucket.
 */
export const MY_TASK_BUCKETS = ["today", "upcoming", "overdue", "in_progress", "in_review", "completed"] as const;

export type MyTaskBucket = (typeof MY_TASK_BUCKETS)[number];

export type GroupableTask = {
  status: string;
  due_date: string;
};

export function groupMyTasks<T extends GroupableTask>(rows: T[], today: string): Record<MyTaskBucket, T[]> {
  const groups: Record<MyTaskBucket, T[]> = {
    today: [],
    upcoming: [],
    overdue: [],
    in_progress: [],
    in_review: [],
    completed: [],
  };
  for (const row of rows) {
    if (row.status === "done") groups.completed.push(row);
    else if (row.status === "in_review") groups.in_review.push(row);
    else if (row.status === "in_progress" || row.status === "revision") groups.in_progress.push(row);
    else if (row.due_date && row.due_date < today) groups.overdue.push(row);
    else if (row.due_date === today) groups.today.push(row);
    else groups.upcoming.push(row);
  }
  for (const key of MY_TASK_BUCKETS) {
    groups[key].sort((left, right) => (left.due_date || "").localeCompare(right.due_date || ""));
  }
  return groups;
}

/** Whole days between today and the due date; null when the date is missing/invalid. */
export function remainingDays(dueDate: string, today: string): number | null {
  if (!dueDate) return null;
  const due = Date.parse(`${dueDate}T00:00:00Z`);
  const base = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(due) || Number.isNaN(base)) return null;
  return Math.round((due - base) / 86400000);
}

export function remainingLabel(dueDate: string, today: string, locale: "mn" | "en" = "mn"): string {
  const days = remainingDays(dueDate, today);
  if (days === null) return locale === "mn" ? "Хугацаа байхгүй" : "No deadline";
  if (days < 0) return locale === "mn" ? `${-days} хоног хоцорсон` : `${-days}d overdue`;
  if (days === 0) return locale === "mn" ? "Өнөөдөр" : "Today";
  if (days === 1) return locale === "mn" ? "Маргааш" : "Tomorrow";
  return locale === "mn" ? `${days} хоног үлдлээ` : `${days}d left`;
}
