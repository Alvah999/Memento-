/**
 * MEMENTOS Mongolian helpers + legacy display maps.
 * UI chrome strings live in lib/i18n (modular MN/EN). This module keeps
 * status/role label maps and date helpers used across pages.
 */
import { mn as i18nMn } from "./i18n/mn";

/** @deprecated Prefer useT() / i18n — retained for page migration. */
export const mn = {
  nav: i18nMn.nav,
  action: i18nMn.action,
  toast: i18nMn.toast,
  empty: i18nMn.empty,
  field: i18nMn.field,
  label: i18nMn.label,
  auth: i18nMn.auth,
} as const;

/** Display labels for task.status — keys are API values. */
export const taskStatus: Record<string, string> = {
  todo: i18nMn.tasks.status.todo,
  in_progress: i18nMn.tasks.status.in_progress,
  in_review: i18nMn.tasks.status.in_review,
  revision: i18nMn.tasks.status.revision,
  done: i18nMn.tasks.status.done,
};

/** Display labels for project.status — DB enums unchanged. */
export const projectStatus: Record<string, string> = {
  planned: i18nMn.projects.status.planned,
  in_progress: i18nMn.projects.status.in_progress,
  review: i18nMn.projects.status.review,
  revision: i18nMn.projects.status.revision,
  done: i18nMn.projects.status.done,
  published: i18nMn.projects.status.published,
};

export const brandStatus: Record<string, string> = {
  active: "Идэвхтэй",
  paused: "Түр зогссон",
  completed: "Дууссан",
  archived: "Архивласан",
  planned: "Төлөвлөсөн",
};

export const priorityLabel: Record<string, string> = {
  low: "Бага",
  medium: "Дунд",
  high: i18nMn.projects.priority.attention,
  urgent: i18nMn.projects.priority.urgent,
};

export const roleLabel: Record<string, string> = {
  super_admin: "Супер админ",
  ceo: "Гүйцэтгэх захирал",
  manager: "Менежер",
  employee: "Ажилтан",
  client: "Харилцагч",
};

export const payLabel: Record<string, string> = {
  unpaid: "Төлөөгүй",
  partial: "Хэсэгчлэн",
  paid: "Төлсөн",
};

export const conflictKind: Record<string, string> = {
  task_concurrency: "Даалгавар давхцал",
  project_concurrency: "Төсөл давхцал",
  deadline_coincidence: "Хугацаа давхцал",
  capacity_overload: "Ачаалал хэтэрсэн",
  conflict: "Зөрчил",
};

export const weekdaysShort = ["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"] as const;

export const monthsShort = ["1-р", "2-р", "3-р", "4-р", "5-р", "6-р", "7-р", "8-р", "9-р", "10-р", "11-р", "12-р"] as const;

export const monthsLong = [
  "Нэгдүгээр сар",
  "Хоёрдугаар сар",
  "Гуравдугаар сар",
  "Дөрөвдүгээр сар",
  "Тавдугаар сар",
  "Зургаадугаар сар",
  "Долоодугаар сар",
  "Наймдугаар сар",
  "Есдүгээр сар",
  "Аравдугаар сар",
  "Арван нэгдүгээр сар",
  "Арван хоёрдугаар сар",
] as const;

export function monthYearLabel(date: Date) {
  return `${monthsLong[date.getMonth()]} ${date.getFullYear()}`;
}

export function statusLabel(value: string, map: Record<string, string> = taskStatus) {
  return map[value] || value;
}

export function unknownOrPercent(value: number | null | undefined) {
  return value === null || value === undefined ? mn.label.unknown : `${value}%`;
}
