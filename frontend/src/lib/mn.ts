/**
 * MEMENTOS Mongolian UI dictionary.
 * Display labels only — API/DB identifiers stay English.
 * Source: docs/UI_MN_TERMINOLOGY.md
 */

export const mn = {
  nav: {
    workspace: "Ажил",
    management: "Удирдлага",
    dashboard: "Хяналтын самбар",
    brand: "Брэнд",
    projects: "Төслүүд",
    projectsShort: "Төсөл",
    tasks: "Даалгавар",
    materials: "Материал",
    filesShort: "Файл",
    chat: "Чат",
    calendar: "Хуанли",
    calendarShort: "Календар",
    workload: "Ачаалал",
    reports: "Тайлан",
    settings: "Тохиргоо",
    notifications: "Мэдэгдэл",
    finance: "Санхүү",
    crm: "CRM",
    people: "Баг",
    approvals: "Зөвшөөрөл",
    portal: "Портал",
    menu: "Цэс",
    logout: "Гарах",
    search: "Хайх",
  },
  action: {
    submitReview: "Хянуулах",
    approve: "Батлах",
    requestRevision: "Засварт буцаах",
    start: "Эхлүүлэх",
    complete: "Дуусгах",
    archive: "Архивлах",
    save: "Хадгалах",
    cancel: "Болих",
    delete: "Устгах",
    share: "Хуваалцах",
    chooseFile: "Файл сонгох",
    login: "Нэвтрэх",
    register: "Бүртгүүлэх",
    addProject: "+ Төсөл",
    addTask: "+ Даалгавар",
    addBrand: "+ Брэнд",
    addLink: "+ Холбоос",
    download: "Татах",
    send: "Илгээх",
    create: "Үүсгэх",
    readAll: "Бүгдийг уншсан",
    back: "Буцах",
  },
  toast: {
    saved: "Хадгаллаа",
    sent: "Илгээлээ",
    uploaded: "Орлоо",
    deleted: "Устгалаа",
    shared: "Хуваалцлаа",
    error: "Алдаа гарлаа",
    loading: "Ачаалж байна…",
  },
  empty: {
    notifications: "Мэдэгдэл алга",
    projects: "Төсөл алга",
    tasks: "Даалгавар алга",
    materials: "Материал алга",
    chats: "Чат алга",
    approvals: "Зөвшөөрөл алга",
    reports: "Мөр алга",
    people: "Хүн алга",
    feedback: "Санал алга",
    search: "Илэрц алга",
  },
  field: {
    email: "Имэйл",
    password: "Нууц үг",
    passwordAgain: "Давтах",
    firstName: "Нэр",
    lastName: "Овог",
    phone: "Утас",
    name: "Нэр",
    title: "Гарчиг",
    description: "Тайлбар",
    brand: "Брэнд",
    project: "Төсөл",
    assignee: "Хариуцагч",
    manager: "Менежер",
    start: "Эхлэх",
    due: "Дуусах",
    priority: "Зэрэг",
    amount: "Дүн",
    date: "Огноо",
    reason: "Шалтгаан",
    comment: "Сэтгэгдэл",
    message: "Мессеж",
    url: "Холбоос",
  },
  label: {
    progress: "Явц",
    receivable: "Авлага",
    profit: "Ашиг",
    expense: "Зардал",
    contract: "Гэрээ",
    received: "Төлсөн",
    members: "Гишүүн",
    all: "Бүгд",
    mine: "Миний",
    table: "Хүснэгт",
    board: "Самбар",
    gantt: "Гантт",
    unknown: "Тодорхойгүй",
    overdue: "Хоцорсон",
    archived: "Архивласан",
    personal: "Миний ажил",
    combined: "Нэгдсэн",
    employees: "Ажилтан",
  },
} as const;

/** Display labels for task.status — keys are API values. */
export const taskStatus: Record<string, string> = {
  todo: "Хийх",
  in_progress: "Хийгдэж буй",
  in_review: "Хянагдаж буй",
  revision: "Засварт",
  done: "Дууссан",
};

/** Display labels for project.status */
export const projectStatus: Record<string, string> = {
  planned: "Төлөвлөсөн",
  in_progress: "Хийгдэж буй",
  done: "Дууссан",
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
  high: "Өндөр",
  urgent: "Яаралтай",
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
