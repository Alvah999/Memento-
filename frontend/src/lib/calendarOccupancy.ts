export type Milestone = "start" | "finish";

/** Projects occupy only their start and finish days. A same-day project returns both marks. */
export function projectMilestones(start: string | null | undefined, due: string | null | undefined, day: string): Milestone[] {
  const marks: Milestone[] = [];
  if (start && start === day) marks.push("start");
  if (due && due === day) marks.push("finish");
  return marks;
}

/** Inclusive task span. A missing edge uses the other date, so a single-day task stays on that day. */
export function taskCoversDay(start: string | null | undefined, due: string | null | undefined, day: string): boolean {
  const first = start || due || "";
  const last = due || start || "";
  if (!first || !last || !day) return false;
  const from = first <= last ? first : last;
  const to = first <= last ? last : first;
  return from <= day && day <= to;
}

export function shiftProjectMilestone(
  dates: { start: string; due: string },
  which: Milestone,
  day: string,
): { start: string; due: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const next = which === "start" ? { start: day, due: dates.due } : { start: dates.start, due: day };
  if (!next.start || !next.due || next.start > next.due) return null;
  return next;
}

export function shiftDay(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function shiftRange(
  range: { start: string; due: string },
  mode: "move" | "start" | "due",
  delta: number,
): { start: string; due: string } {
  const start = mode === "due" ? range.start : shiftDay(range.start, delta);
  const due = mode === "start" ? range.due : shiftDay(range.due, delta);
  if (start <= due) return { start, due };
  return mode === "start" ? { start: due, due } : { start, due: start };
}

export function dayOffset(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

/** Month index is 0-based. Uses UTC so the length does not depend on the host timezone. */
export function monthLength(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function clipToMonth(dates: { start: string; due: string }, year: number, monthIndex: number) {
  const days = monthLength(year, monthIndex);
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, "0")}-`;
  const start = `${prefix}01`;
  const end = `${prefix}${String(days).padStart(2, "0")}`;
  if (!dates.start || !dates.due || dates.due < start || dates.start > end) return null;
  const visibleStart = dates.start < start ? start : dates.start;
  const visibleDue = dates.due > end ? end : dates.due;
  const startDay = Number(visibleStart.slice(8, 10));
  const dueDay = Number(visibleDue.slice(8, 10));
  return {
    start,
    end,
    days,
    startDay,
    dueDay,
    left: ((startDay - 1) / days) * 100,
    width: Math.max(((dueDay - startDay + 1) / days) * 100, 100 / days),
    realStartInside: dates.start >= start && dates.start <= end,
    realDueInside: dates.due >= start && dates.due <= end,
  };
}

export function readableInk(color: string | null | undefined): string {
  const hex = (color || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return "#1c1630";
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  return (red * 299 + green * 587 + blue * 114) / 1000 > 160 ? "#1c1630" : "#ffffff";
}
