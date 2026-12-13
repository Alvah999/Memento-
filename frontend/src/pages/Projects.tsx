import { WorkTypeIcon } from "../components/WorkTypeIcon";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CalendarDays, Columns3, GanttChart, List } from "lucide-react";
import { mnt } from "../api";
import { useBrand } from "../brand";
import {
  addProjectMember,
  downloadAttachment,
  editProjectField,
  getProjectDetail,
  getWorkload,
  listAttachments,
  listBrands,
  listDeliverableSubmissions,
  listDirectoryPeople,
  listProjects,
  listTasks,
  patchTaskDates,
  removeProjectMember,
  reorderProjects,
  runProjectAction,
  submitProjectCompletion,
  submitTaskReview,
  updateProjectSchedule,
  type AttachmentListRow,
} from "../lib/data";
import { LIFECYCLE_COLUMNS } from "../lib/statusPalette";
import { conflictKind, mn, payLabel, projectStatus, taskStatus } from "../lib/mn";
import { useLocale, useT } from "../lib/i18n";
import { dataBackend } from "../lib/supabase/client";
import { toZonedDateTimeInput } from "../lib/timezone";
import { catchError, useApp } from "../App";
import {
  canApproveProject,
  canAssignTasks,
  canCreateProject,
  canManage,
  canSetScheduleDirectly,
  canUpdateSchedule,
} from "../lib/authz";
import { CompactDeliverables, deliverableIds, type DeliverableRef } from "../components/CompactDeliverables";
import { Field, Modal, Status } from "../ui";
import { getAssignmentSummary, type AssignmentSummary } from "../lib/projectIntake";
import { ProjectIntakeForm } from "../components/ProjectIntakeForm";
import { InlineField } from "../components/InlineField";
import { ExpandableWorkList } from "../components/ExpandableWorkList";
import { addProjectTask } from "../components/overlayIntent";
import { TaskCreateOverlay } from "../components/TaskCreateOverlay";
import { ProjectDocument } from "../components/WorkDocument";
import { WorkCardContent, WorkColumnHeading } from "../components/WorkViewBits";
import { workStatus } from "../components/workModel";
import { type Schedule } from "../components/TimelineRangeBar";
import { WorkspaceOverlay } from "../components/WorkspaceOverlay";
import { WorkspaceFilterBar } from "../components/WorkspaceFilters";
import {
  defaultWorkspaceFilters,
  filterWorkspace,
  statusKey,
  type WorkspaceFilters as WorkFilters,
  type WorkspaceFilterRow,
} from "../components/WorkspaceFilterModel";
import { WorkspaceGantt, type GanttRow } from "../components/WorkspaceGantt";
import { WorkspaceMoveMenu } from "../components/WorkspaceMoveMenu";
import { WorkspaceCalendar } from "../components/WorkspaceCalendar";
import { CalendarPage } from "./Calendar";
import { TaskDrawer } from "./Tasks";
import { projects as projectsI18n } from "../lib/i18n/mn/projects";
import { formatYyMmDd } from "../lib/displayDate";
import type { Me } from "../api";

type Project = {
  id: string;
  name: string;
  status: string;
  priority: string;
  archived: boolean;
  start_date: string;
  due_date: string;
  progress: number;
  board_order?: number;
  description?: string;
  approval_feedback?: string;
  limited?: boolean;
  brand: { id: string; name: string; color: string };
  manager: { name: string; id: string };
  finance: null | { contract_amount: string; received: string; receivable: string; expense: string; profit: string; payment_status: string };
  members?: { id: string; name: string; project_role: string }[];
  tasks?: { id: string; title: string; status: string; due_date: string; assignee: { name: string } }[];
};

type ProjectView = "list" | "kanban" | "timeline" | "calendar";
type DetailTab = "overview" | "tasks" | "timeline" | "materials" | "members" | "approvals" | "activity" | "chat";

const VIEW_KEY = "mementos.projects.view";
const LIFECYCLE_LABEL: Record<string, string> = {
  pending: "Хүлээгдэж буй",
  active: "Идэвхтэй",
  reviewing: "Хяналт",
  upgrading: "Засвар",
  finished: "Дууссан",
};

function savedView(): ProjectView {
  try {
    const value = localStorage.getItem(VIEW_KEY);
    if (value === "gallery") return "list";
    if (value === "list" || value === "kanban" || value === "timeline" || value === "calendar") return value;
  } catch {
    /* Private session. */
  }
  return "list";
}

function dayMs(value: string) {
  return new Date(`${value}T12:00:00`).getTime();
}

function timelineRange(rows: Project[]) {
  if (!rows.length) {
    const now = Date.now();
    return { min: now, max: now + 86400000 * 30 };
  }
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    if (row.start_date) min = Math.min(min, dayMs(row.start_date));
    if (row.due_date) max = Math.max(max, dayMs(row.due_date));
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    const now = Date.now();
    return { min: now, max: now + 86400000 * 30 };
  }
  // Pad one day each side so bars/labels stay readable.
  return { min: min - 86400000, max: max + 86400000 };
}

const PROJECT_MOVES: Record<string, string[]> = {
  planned: ["in_progress"],
  in_progress: ["review", "revision"],
  review: ["revision", "done"],
  revision: ["review"],
  done: ["revision"],
};

function legalProjectMove(from: string, to: string, me: Me | null): boolean {
  if (!PROJECT_MOVES[from]?.includes(to)) return false;
  if (to === "review") return canUpdateSchedule(me);
  if (to === "revision") return canUpdateSchedule(me) || canApproveProject(me);
  if (from === "done") return canApproveProject(me);
  return canApproveProject(me);
}

/** Instant RPC vs overlay when revision reason / deliverables UI is required. */
function projectMoveKind(from: string, to: string): "request-completion" | "approve" | "complete" | "overlay" {
  if (to === "review" && (from === "in_progress" || from === "revision")) return "request-completion";
  if (from === "planned" && to === "in_progress") return "approve";
  if (from === "review" && to === "done") return "complete";
  return "overlay";
}

function initials(name?: string) {
  return (name || "?").trim().slice(0, 1).toUpperCase() || "?";
}

type BoardCard =
  | { kind: "project"; id: string; status: string; row: Project }
  | {
      kind: "task";
      id: string;
      status: string;
      title: string;
      due_date?: string | null;
      brand: string;
      assignee: { id?: string; name: string };
      collaborators?: { id: string; name: string }[];
      projectId: string;
      projectName?: string;
      projectStatus?: string;
      projectArchived?: boolean;
    };

function sortProjects(list: Project[], sortKey: "due_date" | "name" | "status" | "board") {
  return [...list].sort((a, b) => {
    if (sortKey === "board") {
      const order = (a.board_order ?? 0) - (b.board_order ?? 0);
      if (order !== 0) return order;
      return a.name.localeCompare(b.name);
    }
    if (sortKey === "name") return a.name.localeCompare(b.name);
    if (sortKey === "status") return a.status.localeCompare(b.status);
    return String(a.due_date).localeCompare(String(b.due_date));
  });
}

function barStyle(row: Project, min: number, max: number) {
  const start = row.start_date ? dayMs(row.start_date) : min;
  const end = row.due_date ? dayMs(row.due_date) : start + 86400000;
  const span = Math.max(max - min, 86400000);
  const left = Math.max(0, ((start - min) / span) * 100);
  const width = Math.max(4, ((Math.max(end, start + 86400000) - start) / span) * 100);
  return { left: `${left}%`, width: `${Math.min(100 - left, width)}%` };
}

export function ProjectsPage() {
  const { me, toast } = useApp();
  const t = useT();
  const [params, setParams] = useSearchParams();
  const { matches, brand, isAll } = useBrand();
  const [rows, setRows] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<{
    id: string;
    title: string;
    start_date?: string | null;
    due_date?: string | null;
    status: string;
    projectId: string;
    projectName?: string;
    brand?: string;
    assignee?: { id?: string; name: string };
    collaborators?: { id: string; name: string }[];
    projectStatus?: string;
    projectArchived?: boolean;
  }[]>([]);
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [conflicts, setConflicts] = useState<{ kind: string; left: { title: string }; right: { title: string } }[]>([]);
  const [view, setView] = useState<ProjectView>(savedView);
  const [filters, setFilters] = useState<WorkFilters>(defaultWorkspaceFilters);
  const [boardKind, setBoardKind] = useState<"all" | "projects" | "tasks">("all");
  const [boardDrag, setBoardDrag] = useState<BoardCard | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [dropColumn, setDropColumn] = useState<string | null>(null);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [createTaskProjectId, setCreateTaskProjectId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [brandOptions, setBrandOptions] = useState<{ id: string; name: string }[]>([]);
  const { locale } = useLocale();
  const closeGuard = useRef<() => boolean>(() => true);
  const boardDragMoved = useRef(false);
  const overlayId = params.get("project");
  const canAddTask = Boolean(me && (canAssignTasks(me) || me.role === "employee" || me.role === "ceo" || me.role === "manager" || me.role === "super_admin"));
  function toggleExpanded(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function openProject(id: string) {
    if (boardDragMoved.current) return;
    const next = new URLSearchParams(params);
    next.set("project", id);
    setParams(next, { preventScrollReset: true });
  }

  function closeProject() {
    if (!closeGuard.current()) return;
    const next = new URLSearchParams(params);
    next.delete("project");
    setParams(next, { preventScrollReset: true, replace: true });
  }

  async function load(opts?: { quiet?: boolean }) {
    if (!opts?.quiet) setLoading(true);
    setLoadError("");
    try {
      setRows((await listProjects({ includeArchived: true })) as Project[]);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Төслүүдийг ачаалж чадсангүй.");
    } finally {
      if (!opts?.quiet) setLoading(false);
    }
  }

  async function persistColumnOrder(status: string, ordered: Project[]) {
    const ids = ordered.map((row) => row.id);
    const stamped = ordered.map((row, index) => ({ ...row, board_order: index }));
    setRows((current) => {
      const others = current.filter((row) => row.status !== status || row.archived);
      return [...others, ...stamped];
    });
    try {
      await reorderProjects(ids);
    } catch (error) {
      catchError(error, toast);
      await load({ quiet: true });
    }
  }

  async function handleKanbanDrop(dragged: BoardCard, targetProjectStatus: string, beforeId?: string | null) {
    if (dragged.kind === "task") {
      // Shared assignees may drag Active/Upgrading → Reviewing without extra form input.
      if (targetProjectStatus === "review" && ["in_progress", "revision"].includes(dragged.status)) {
        try {
          await submitTaskReview(dragged.id, "", []);
          setTasks((current) => current.map((row) => row.id === dragged.id ? { ...row, status: "in_review" } : row));
        } catch (error) {
          catchError(error, toast);
          setOpenTask(dragged.id);
        }
        return;
      }
      setOpenTask(dragged.id);
      return;
    }
    const project = dragged.row;
    if (!legalProjectMove(project.status, targetProjectStatus, me) && project.status !== targetProjectStatus) {
      toast("Энэ шилжилт зөвшөөрөгдөөгүй.");
      return;
    }

    // Same-column reorder — optimistic within 100ms, then persist.
    if (project.status === targetProjectStatus) {
      const column = sortProjects(
        rows.filter((row) => row.status === targetProjectStatus && !row.archived),
        "board",
      ).filter((row) => row.id !== project.id);
      const insertAt = beforeId ? Math.max(0, column.findIndex((row) => row.id === beforeId)) : column.length;
      const at = beforeId && insertAt < 0 ? column.length : insertAt;
      column.splice(at, 0, project);
      await persistColumnOrder(targetProjectStatus, column);
      return;
    }

    const kind = projectMoveKind(project.status, targetProjectStatus);
    if (kind === "overlay") {
      openProject(project.id);
      return;
    }

    const snapshot = rows;
    const maxOrder = Math.max(
      -1,
      ...rows.filter((row) => row.status === targetProjectStatus).map((row) => row.board_order ?? 0),
    );
    // Optimistic status move — no remount / full-page loading flash.
    setRows((current) =>
      current.map((row) =>
        row.id === project.id
          ? { ...row, status: targetProjectStatus, board_order: maxOrder + 1 }
          : row,
      ),
    );
    try {
      const action = kind === "approve" ? "approve" : kind === "complete" ? "complete" : "request-completion";
      await runProjectAction(project.id, action);
      const column = sortProjects(
        snapshot
          .map((row) =>
            row.id === project.id
              ? { ...row, status: targetProjectStatus, board_order: maxOrder + 1 }
              : row,
          )
          .filter((row) => row.status === targetProjectStatus && !row.archived),
        "board",
      );
      await persistColumnOrder(targetProjectStatus, column);
      await load({ quiet: true });
    } catch (error) {
      setRows(snapshot);
      catchError(error, toast);
      // MFA / revision UI still needs the overlay.
      openProject(project.id);
    }
  }

  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (view !== "calendar" && view !== "kanban" && view !== "list" && view !== "timeline") return;
    listTasks().then((listed) => {
      setTasks(listed.map((row) => ({
        id: row.id,
        title: row.title,
        start_date: row.start_date,
        due_date: row.due_date,
        status: row.status,
        projectId: row.project.id || "",
        projectName: row.project.name,
        brand: row.project.brand,
        assignee: { id: row.assignee.id, name: row.assignee.name },
        collaborators: row.collaborators,
        projectStatus: row.project.status,
        projectArchived: row.project.archived,
      })));
    }).catch(() => setTasks([]));
  }, [view, rows]);
  useEffect(() => {
    const now = new Date();
    const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    getWorkload({ granularity: "month", anchor, brand: isAll ? null : brand })
      .then((data) => {
        const conflicts = (data.conflicts as { kind: string; left: { title: string }; right: { title: string } }[] | undefined) || [];
        setConflicts(conflicts.filter((row) => row.kind === "project_concurrency").slice(0, 5));
      })
      .catch(() => undefined);
  }, [brand, isAll]);

  function changeView(next: ProjectView) {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* Private session. */ }
  }

  const boardAssignees = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of tasks) {
      if (row.assignee?.id) map.set(row.assignee.id, row.assignee.name);
    }
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks]);

  useEffect(() => {
    const map = new Map<string, string>();
    for (const row of rows) if (row.brand?.id) map.set(row.brand.id, row.brand.name);
    setBrandOptions(Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
  }, [rows]);

  useEffect(() => {
    if (filters.kind === "project") setBoardKind("projects");
    else if (filters.kind === "task") setBoardKind("tasks");
    else if (filters.kind === "all") setBoardKind("all");
  }, [filters.kind]);

  const filterRows = useMemo(() => {
    const projectRows: WorkspaceFilterRow[] = rows
      .filter((row) => matches(row.brand.name))
      .map((row) => ({
        id: row.id,
        kind: "project" as const,
        title: row.name,
        status: row.status,
        brand: row.brand.id,
        employeeIds: [row.manager?.id].filter(Boolean) as string[],
        start: row.start_date || null,
        due: row.due_date || null,
        created: null,
        archived: row.archived,
      }));
    const taskRows: WorkspaceFilterRow[] = tasks
      .filter((task) => matches(task.brand || ""))
      .map((task) => ({
        id: task.id,
        kind: "task" as const,
        title: task.title,
        status: task.status,
        brand: rows.find((row) => row.id === task.projectId)?.brand.id || "",
        employeeIds: [
          task.assignee?.id,
          ...(task.collaborators || []).map((person) => person.id),
        ].filter(Boolean) as string[],
        projectId: task.projectId,
        start: task.start_date || null,
        due: task.due_date || null,
        created: null,
        archived: false,
        parentArchived: task.projectArchived,
      }));
    return filterWorkspace([...projectRows, ...taskRows], filters, locale === "en" ? "en" : "mn");
  }, [rows, tasks, matches, filters, locale]);

  const visibleIds = useMemo(
    () => new Set(filterRows.filter((row) => row.kind === "project").map((row) => row.id)),
    [filterRows],
  );
  const visibleTaskIds = useMemo(
    () => new Set(filterRows.filter((row) => row.kind === "task").map((row) => row.id)),
    [filterRows],
  );

  const visible = useMemo(() => {
    const list = rows.filter((row) => visibleIds.has(row.id));
    const sortMap: Record<WorkFilters["sort"], "due_date" | "name" | "status"> = {
      deadline: "due_date",
      name: "name",
      status: "status",
      newest: "due_date",
    };
    return sortProjects(list, sortMap[filters.sort] || "due_date");
  }, [rows, visibleIds, filters.sort]);

  const boardCards = useMemo(() => {
    const cards: BoardCard[] = [];
    const kind = filters.kind === "project" ? "projects" : filters.kind === "task" ? "tasks" : boardKind;
    if (kind !== "tasks") {
      for (const row of visible) {
        cards.push({ kind: "project", id: row.id, status: row.status, row });
      }
    }
    if (kind !== "projects") {
      for (const task of tasks) {
        if (!visibleTaskIds.has(task.id) && !visibleIds.has(task.projectId)) continue;
        if (filters.kind === "task" && !visibleTaskIds.has(task.id)) continue;
        if (task.projectArchived && !filters.archived) continue;
        if (!matches(task.brand || "")) continue;
        if (filters.employee && task.assignee?.id !== filters.employee
          && !(task.collaborators || []).some((person) => person.id === filters.employee)) continue;
        if (filters.query.trim()) {
          const needle = filters.query.trim().toLowerCase();
          if (![task.title, task.brand, task.projectName, task.assignee?.name].join(" ").toLowerCase().includes(needle)) continue;
        }
        if (filters.status !== "all" && statusKey(task.status) !== statusKey(filters.status)) continue;
        if (!filters.completed && ["done", "finished", "published", "completed"].includes(task.status)) continue;
        cards.push({
          kind: "task",
          id: task.id,
          status: task.status,
          title: task.title,
          due_date: task.due_date,
          brand: task.brand || "",
          assignee: task.assignee || { name: "—" },
          collaborators: task.collaborators,
          projectId: task.projectId,
          projectName: task.projectName,
          projectStatus: task.projectStatus,
          projectArchived: task.projectArchived,
        });
      }
    }
    return cards;
  }, [boardKind, visible, tasks, matches, filters, visibleTaskIds, visibleIds]);

  const ganttRows = useMemo(() => {
    const rowsOut: GanttRow[] = [];
    for (const row of visible) {
      rowsOut.push({
        id: row.id,
        kind: "project",
        title: row.name,
        status: row.status,
        start: row.start_date,
        due: row.due_date,
        editable: canUpdateSchedule(me) && !row.archived && row.status !== "done",
      });
      for (const task of tasks) {
        if (task.projectId !== row.id) continue;
        if (!visibleTaskIds.has(task.id) && filters.kind === "task") continue;
        rowsOut.push({
          id: task.id,
          kind: "task",
          parentId: row.id,
          title: task.title,
          status: task.status,
          start: task.start_date || task.due_date,
          due: task.due_date || task.start_date,
          editable: canSetScheduleDirectly(me) && task.status !== "done" && !task.projectArchived,
        });
      }
    }
    return rowsOut;
  }, [visible, tasks, visibleTaskIds, filters.kind, me]);

  const todayKey = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }, []);

  async function schedule(row: Project, next: Schedule, previous: Schedule) {
    try {
      await updateProjectSchedule(row.id, next.start, next.due, "this", previous);
      toast(mn.toast.saved);
      await load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page mementos-work-final">
      <div className="page-head">
        <h1>{t("nav.projects")}</h1>
        <div className="mementos-page-actions">
          <div className="mementos-view-toggle" role="group" aria-label="Харах хэлбэр">
            {([
              ["list", List, "Жагсаалт"],
              ["kanban", Columns3, "Канбан"],
              ["timeline", GanttChart, "Гантт"],
              ["calendar", CalendarDays, "Календарь"],
            ] as const).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                className={view === id ? "active" : undefined}
                title={label}
                aria-label={label}
                aria-pressed={view === id}
                onClick={() => changeView(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="view-label">{label}</span>
              </button>
            ))}
          </div>
          <div className="mementos-secondary-actions">
            <Link to="/brands" className="btn ghost">Брэндүүд</Link>
          </div>
          {canCreateProject(me) && (
            <button
              className="btn copper"
              onClick={async () => {
                try {
                  const listed = await listBrands();
                  setBrands([...listed.filter((row) => matches(row.name)), ...listed.filter((row) => !matches(row.name))]);
                  setOpen(true);
                } catch (error) { catchError(error, toast); }
              }}
            >
              {mn.action.addProject}
            </button>
          )}
        </div>
      </div>

      <WorkspaceFilterBar
        value={filters}
        onChange={setFilters}
        brands={brandOptions}
        employees={boardAssignees}
        locale={locale === "en" ? "en" : "mn"}
      />
      {view === "kanban" && filters.kind === "all" && (
        <div className="mementos-view-toggle" role="group" aria-label="Самбарын шүүлт" style={{ marginBottom: 10 }}>
          {([
            ["all", "Бүгд"],
            ["projects", "Төслүүд"],
            ["tasks", "Ажлууд"],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={boardKind === id ? "active" : undefined}
              aria-pressed={boardKind === id}
              onClick={() => setBoardKind(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {conflicts.length > 0 && (
        <div className="conflict-banner" role="status">
          {conflicts.map((row, index) => (
            <p key={index}>{row.left.title} ↔ {row.right.title} · {conflictKind[row.kind] || row.kind}</p>
          ))}
        </div>
      )}

      {loading && <div className="card" role="status">{mn.toast.loading}</div>}
      {loadError && <div className="card" role="alert">{loadError}</div>}
      {!loading && !loadError && visible.length === 0 && view !== "kanban" && (
        <div className="card empty">{mn.empty.projects}</div>
      )}
      {!loading && !loadError && view === "kanban" && boardCards.length === 0 && (
        <div className="card empty">{mn.empty.projects}</div>
      )}

      {!loading && !loadError && visible.length > 0 && view === "list" && (
        <ExpandableWorkList
          projects={visible.map((row) => {
            const today = toZonedDateTimeInput(new Date().toISOString()).day;
            const due = row.due_date;
            const done = row.status === "done";
            const overdue = Boolean(due && !done && due < today);
            const soon = Boolean(due && !done && !overdue && due <= today);
            const nested = tasks.filter((task) => task.projectId === row.id && !task.projectArchived);
            return {
              id: row.id,
              name: row.name,
              status: row.status,
              progress: typeof row.progress === "number" ? row.progress : null,
              brand: row.brand.name,
              due,
              archived: row.archived,
              overdue,
              soon,
              taskCount: nested.length,
            };
          })}
          tasks={tasks
            .filter((task) => visible.some((row) => row.id === task.projectId) && !task.projectArchived)
            .map((task) => {
              const today = toZonedDateTimeInput(new Date().toISOString()).day;
              const overdue = Boolean(task.due_date && task.status !== "done" && task.due_date < today);
              return {
              id: task.id,
              projectId: task.projectId,
              title: task.title,
              status: task.status,
              due: task.due_date,
              overdue,
              soon: Boolean(task.due_date && task.status !== "done" && !overdue && task.due_date <= today),
              people: [
                ...(task.assignee?.id ? [{ id: task.assignee.id, name: task.assignee.name }] : []),
                ...((task.collaborators || []).map((person) => ({ id: person.id, name: person.name }))),
              ],
            };})}
          expanded={expanded}
          onToggle={toggleExpanded}
          onOpenProject={openProject}
          onOpenTask={setOpenTask}
          canAddTask={() => canAddTask}
          onAddTask={(projectId) => {
            setCreateTaskProjectId(addProjectTask(projectId).projectId);
          }}
          locale={locale === "en" ? "en" : "mn"}
        />
      )}

      {!loading && !loadError && view === "kanban" && boardCards.length > 0 && (
        <div className="mementos-project-kanban" data-board="unified">
          {LIFECYCLE_COLUMNS.map((column) => {
            const projectStatusKey = column.project;
            const taskStatusKey = column.task;
            const columnCards = boardCards.filter((card) =>
              card.kind === "project" ? card.status === projectStatusKey : card.status === taskStatusKey,
            );
            const allowDrop = Boolean(
              boardDrag?.kind === "project"
              && (boardDrag.status === projectStatusKey || legalProjectMove(boardDrag.status, projectStatusKey, me)),
            );
            return (
              <section
                key={column.key}
                className={`mementos-project-column${dropColumn === projectStatusKey ? " is-drop" : ""}`}
                data-work-status={workStatus(projectStatusKey)}
                data-work-drop={allowDrop ? "valid" : undefined}
                data-work-dragging={boardDrag ? "true" : undefined}
                onDragOver={(event) => {
                  if (!allowDrop) return;
                  event.preventDefault();
                  setDropColumn(projectStatusKey);
                }}
                onDragLeave={() => setDropColumn((current) => current === projectStatusKey ? null : current)}
                onDrop={(event) => {
                  if (!boardDrag) return;
                  event.preventDefault();
                  const dragged = boardDrag;
                  setBoardDrag(null);
                  setDropColumn(null);
                  void handleKanbanDrop(dragged, projectStatusKey);
                }}
              >
                <WorkColumnHeading status={projectStatusKey} count={columnCards.length} locale={locale === "en" ? "en" : "mn"}>
                  {LIFECYCLE_LABEL[column.key] || projectStatus[projectStatusKey]}
                </WorkColumnHeading>
                <div className="mementos-project-column-body">
                  {columnCards.map((card) => {
                    if (card.kind === "task") {
                      const people = [
                        ...(card.assignee?.id ? [{ id: card.assignee.id, name: card.assignee.name }] : []),
                        ...((card.collaborators || []).map((person) => ({ id: person.id, name: person.name }))),
                      ];
                      return (
                        <article
                          key={`task-${card.id}`}
                          className="mementos-project-card compact is-task"
                          title={card.title}
                          data-work-status={workStatus(card.status)}
                          data-work-kind="task"
                          data-work-card
                          data-work-dragging={boardDrag?.kind === "task" && boardDrag.id === card.id ? "true" : undefined}
                          draggable
                          onDragStart={(event) => {
                            boardDragMoved.current = false;
                            event.dataTransfer.setData("text/plain", card.id);
                            setBoardDrag(card);
                          }}
                          onDrag={(event) => {
                            if (event.clientX || event.clientY) boardDragMoved.current = true;
                          }}
                          onDragEnd={() => {
                            setBoardDrag(null);
                            setDropColumn(null);
                            window.setTimeout(() => { boardDragMoved.current = false; }, 120);
                          }}
                        >
                          <button
                            type="button"
                            className="linkish"
                            aria-label={card.title}
                            onClick={() => {
                              if (boardDragMoved.current) return;
                              setOpenTask(card.id);
                            }}
                          >
                            <WorkCardContent
                              kind="task"
                              title={card.title}
                              context={card.projectName || card.brand}
                              date={card.due_date}
                              overdue={Boolean(card.due_date && card.status !== "done" && card.due_date < todayKey)}
                              soon={Boolean(card.due_date && card.status !== "done" && card.due_date === todayKey)}
                              people={people}
                              locale={locale === "en" ? "en" : "mn"}
                            />
                          </button>
                        </article>
                      );
                    }
                    const row = card.row;
                    return (
                      <article
                        key={`project-${row.id}`}
                        className="mementos-project-card compact is-project"
                        title={row.name}
                        data-work-status={workStatus(row.status)}
                        data-work-kind="project"
                        data-work-card
                        data-work-dragging={boardDrag?.kind === "project" && boardDrag.id === row.id ? "true" : undefined}
                        draggable={
                          (PROJECT_MOVES[row.status]?.some((target) => legalProjectMove(row.status, target, me)) ?? false)
                          || canUpdateSchedule(me)
                        }
                        onDragStart={(event) => {
                          boardDragMoved.current = false;
                          event.dataTransfer.setData("text/plain", row.id);
                          setBoardDrag(card);
                        }}
                        onDrag={(event) => {
                          if (event.clientX || event.clientY) boardDragMoved.current = true;
                        }}
                        onDragEnd={() => {
                          setBoardDrag(null);
                          setDropColumn(null);
                          window.setTimeout(() => { boardDragMoved.current = false; }, 120);
                        }}
                        onDragOver={(event) => {
                          if (!boardDrag || boardDrag.kind !== "project" || boardDrag.id === row.id) return;
                          if (boardDrag.status !== projectStatusKey && !legalProjectMove(boardDrag.status, projectStatusKey, me)) return;
                          event.preventDefault();
                          event.stopPropagation();
                        }}
                        onDrop={(event) => {
                          if (!boardDrag || boardDrag.kind !== "project" || boardDrag.id === row.id) return;
                          event.preventDefault();
                          event.stopPropagation();
                          const dragged = boardDrag;
                          setBoardDrag(null);
                          setDropColumn(null);
                          void handleKanbanDrop(dragged, projectStatusKey, row.id);
                        }}
                      >
                        <button type="button" className="linkish" aria-label={row.name} onClick={() => {
                          if (boardDragMoved.current) return;
                          openProject(row.id);
                        }}>
                          <WorkCardContent
                            kind="project"
                            title={row.name}
                            context={row.brand.name}
                            date={row.due_date}
                            progress={row.progress}
                            overdue={Boolean(row.due_date && row.status !== "done" && row.due_date < todayKey)}
                            soon={Boolean(row.due_date && row.status !== "done" && row.due_date >= todayKey && row.due_date <= todayKey)}
                            taskCount={tasks.filter((task) => task.projectId === row.id).length}
                            people={[{ id: row.manager.id, name: row.manager.name }]}
                            locale={locale === "en" ? "en" : "mn"}
                          />
                        </button>
                        <WorkspaceMoveMenu
                          title={row.name}
                          locale={locale === "en" ? "en" : "mn"}
                          options={(PROJECT_MOVES[row.status] || [])
                            .filter((target) => legalProjectMove(row.status, target, me))
                            .map((target) => ({ value: target, label: projectStatus[target] }))}
                          onMove={(target) => handleKanbanDrop(card, target)}
                        />
                      </article>
                    );
                  })}
                  {columnCards.length === 0 && <p className="muted empty">Хоосон</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {!loading && !loadError && ganttRows.length > 0 && view === "timeline" && (
        <WorkspaceGantt
          rows={ganttRows}
          today={todayKey}
          locale={locale === "en" ? "en" : "mn"}
          onOpen={(row) => {
            if (row.kind === "project") openProject(row.id);
            else setOpenTask(row.id);
          }}
          onSave={async (row, next, previous) => {
            if (row.kind === "task") {
              if (!canSetScheduleDirectly(me)) return;
              await patchTaskDates(row.id, next.start, next.due, previous);
              toast(mn.toast.saved);
              await load();
              return;
            }
            const project = rows.find((item) => item.id === row.id);
            if (!project) return;
            await schedule(project, next, previous);
          }}
          onError={(error) => catchError(error, toast)}
        />
      )}

      {!loading && !loadError && view === "calendar" && (
        <WorkspaceCalendar>
          <CalendarPage embedded />
        </WorkspaceCalendar>
      )}

      {openTask && <TaskDrawer key={openTask} id={openTask} onClose={() => setOpenTask(null)} onChange={() => { void load(); }} />}

      {createTaskProjectId && (
        <TaskCreateOverlay
          key={createTaskProjectId}
          projectId={createTaskProjectId}
          onClose={() => setCreateTaskProjectId(null)}
          onCreated={() => { void load({ quiet: true }); }}
        />
      )}

      {overlayId && (
        <WorkspaceOverlay title="Төсөл" wide onClose={() => { closeProject(); void load({ quiet: true }); }}>
          <ProjectDetailPage projectId={overlayId} embedded closeGuard={closeGuard} onChange={() => { void load({ quiet: true }); }} />
        </WorkspaceOverlay>
      )}

      {open && me && (
        <ProjectIntakeForm me={me} brands={brands}
          onClose={() => setOpen(false)}
          onCreated={() => { setOpen(false); toast(mn.toast.saved); void load(); }}
          onError={(error) => catchError(error, toast)} />
      )}
    </div>
  );
}

export function ProjectDetailPage({
  projectId,
  embedded = false,
  closeGuard,
  onChange,
}: {
  projectId?: string;
  embedded?: boolean;
  closeGuard?: { current: () => boolean };
  onChange?: () => void;
} = {}) {
  const route = useParams();
  const id = projectId || route.id;
  const { me, toast } = useApp();
  const t = useT();
  const [project, setProject] = useState<Project | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [loadError, setLoadError] = useState("");
  const [materials, setMaterials] = useState<AttachmentListRow[]>([]);
  const [completionFiles, setCompletionFiles] = useState<DeliverableRef[]>([]);
  const [materialDraft, setMaterialDraft] = useState<DeliverableRef[]>([]);
  const [completionBusy, setCompletionBusy] = useState(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalSummary, setApprovalSummary] = useState<AssignmentSummary | null>(null);
  const [approvalError, setApprovalError] = useState("");
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [submissionVersions, setSubmissionVersions] = useState<
    { version_number: number; note: string; attachments: { attachment_id: string; name: string }[] }[]
  >([]);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [createTaskFromDetail, setCreateTaskFromDetail] = useState<string | null>(null);
  const canAddTaskInDetail = Boolean(me && (canAssignTasks(me) || me.role === "employee" || me.role === "ceo" || me.role === "manager" || me.role === "super_admin"));

  useEffect(() => {
    if (!closeGuard) return;
    closeGuard.current = () => completionFiles.length === 0 || window.confirm("Илгээгээгүй хавсралт байна. Хаах уу?");
  }, [closeGuard, completionFiles]);

  async function load() {
    setLoadError("");
    try {
      const detail = (await getProjectDetail(String(id))) as Project;
      setProject(detail);
      const [files, submissions] = await Promise.all([
        listAttachments().catch(() => []),
        listDeliverableSubmissions({ projectId: String(id) }).catch(() => []),
      ]);
      setMaterials(files.filter((row) => row.project_id === detail.id));
      setSubmissionVersions(
        submissions.map((row) => ({
          version_number: row.version_number,
          note: row.note,
          attachments: row.attachments.map((file) => ({ attachment_id: file.attachment_id, name: file.name })),
        })),
      );
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Төслийг ачаалж чадсангүй.");
      setProject(null);
    }
  }

  useEffect(() => {
    if (!canManage(me) || !id) return;
    listDirectoryPeople({ projectId: String(id) }).then(setPeople).catch(() => setPeople([]));
  }, [me, id]);
  useEffect(() => { load(); }, [id]);

  if (loadError) return <div className="page" role="alert">{loadError}</div>;
  if (!project) return <div className="page" role="status">{mn.toast.loading}</div>;

  async function act(
    action: "start" | "approve" | "request-completion" | "request-revisions" | "complete" | "archive" | "reopen",
    payload: Record<string, unknown> = {},
  ) {
    if (!project) return;
    try {
      await runProjectAction(project.id, action, payload);
      toast(mn.toast.saved);
      await load();
      onChange?.();
    } catch (error) {
      catchError(error, toast);
    }
  }

  /** CEO approval overlay: same overlay shows project details, assignments, deadlines and proposed budget. */
  async function openApproval() {
    if (!project) return;
    setApprovalOpen(true);
    setApprovalSummary(null);
    setApprovalError("");
    try {
      setApprovalSummary(await getAssignmentSummary(project.id));
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : String(error));
    }
  }

  async function confirmApproval() {
    if (!project || approvalBusy) return;
    setApprovalBusy(true);
    try {
      await runProjectAction(project.id, "approve");
      toast(mn.toast.saved);
      setApprovalOpen(false);
      await load();
      onChange?.();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setApprovalBusy(false);
    }
  }

  async function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    const form = new FormData(event.currentTarget);
    const start = String(form.get("start_date") || "");
    const due = String(form.get("due_date") || "");
    const scope = String(form.get("edit_scope") || "this") as "this" | "future" | "all";
    try {
      await updateProjectSchedule(project.id, start, due, scope, { start: project.start_date || null, due: project.due_date || null });
      toast(mn.toast.saved);
      await load();
      onChange?.();
    } catch (error) { catchError(error, toast); }
  }

  const tabs: { id: DetailTab; label: string }[] = [
    { id: "overview", label: "Тойм" },
    { id: "tasks", label: mn.nav.tasks },
    { id: "timeline", label: "Цаг хугацаа" },
    { id: "materials", label: mn.nav.materials },
    { id: "members", label: mn.label.members },
    { id: "approvals", label: "Зөвшөөрөл" },
    { id: "activity", label: "Үйл ажиллагаа" },
    { id: "chat", label: mn.nav.chat },
  ];

  const reviewTasks = (project.tasks || []).filter((task) => task.status === "in_review" || task.status === "revision");
  const range = timelineRange([project]);
  const canEditProperties = canUpdateSchedule(me) && !project.limited && !project.archived && project.status !== "done";

  async function editField(field: "name" | "description", value: string, previous: string) {
    if (!project) return;
    await editProjectField(project.id, field, value, previous);
    await load();
  }

  async function editDate(field: "start" | "due", value: string, previous: string) {
    if (!project) return;
    const next = { start: project.start_date, due: project.due_date, [field]: value };
    const expected = { start: project.start_date || null, due: project.due_date || null, [field]: previous || null };
    await updateProjectSchedule(project.id, next.start, next.due, "this", expected);
    await load();
  }

  return (
    <div className={embedded ? "page embedded op-project-detail" : "page"}>
      <div className="mementos-project-links">
        {embedded ? null : <Link to="/projects">{mn.action.back} · {mn.nav.projects}</Link>}
        <Link to={`/files?projectId=${encodeURIComponent(project.id)}&project=${encodeURIComponent(project.name)}`}>{mn.nav.materials}</Link>
        {dataBackend() === "supabase" && project.finance && !project.limited &&
          <Link to={`/equipment?expenses=${encodeURIComponent(project.id)}`}>{t("label.expense")}</Link>}
        <Link to={`/chats?project=${project.id}`}>{mn.nav.chat}</Link>
        <Link to="/approvals">Зөвшөөрөл</Link>
      </div>
      {embedded ? (
        <ProjectDocument
          locale="mn"
          context={project.brand.name}
          title={<InlineField label={mn.field.name} value={project.name} enabled={canEditProperties}
            save={(value, previous) => editField("name", value, previous)} onError={(error) => catchError(error, toast)} />}
          status={<Status value={project.status} map={projectStatus} />}
          dates={<>
            <InlineField type="date" label={mn.field.start} value={project.start_date || ""}
              enabled={canEditProperties} save={(value, previous) => editDate("start", value, previous)}
              onError={(error) => catchError(error, toast)} />
            <InlineField type="date" label={mn.field.due} value={project.due_date || ""}
              enabled={canEditProperties} save={(value, previous) => editDate("due", value, previous)}
              onError={(error) => catchError(error, toast)} />
          </>}
          budget={
            approvalSummary?.project?.proposed_budget != null && !project.limited
              ? <span>{mnt(Number(approvalSummary.project.proposed_budget))}</span>
              : (!project.limited ? <span className="muted">—</span> : undefined)
          }
          progress={typeof project.progress === "number" ? project.progress : null}
          description={<InlineField type="textarea" label={mn.field.description} value={project.description || ""}
            enabled={canEditProperties} save={(value, previous) => editField("description", value, previous)}
            onError={(error) => catchError(error, toast)}>{project.description || "Тайлбар байхгүй."}</InlineField>}
          taskRows={tab === "overview" && !project.limited && (project.tasks || []).length > 0 ? <ul className="op-task-list">{(project.tasks || []).map(task => <li key={task.id}><button type="button" className="linkish op-task-title" onClick={() => setOpenTask(task.id)}>{task.title}</button><span className="op-task-person">{task.assignee.name}</span><span className="op-task-due">{formatYyMmDd(task.due_date)}</span><Status value={task.status} /></li>)}</ul> : undefined}
          onAddTask={tab === "overview" && canAddTaskInDetail ? () => setCreateTaskFromDetail(project.id) : undefined}
        />
      ) : (
      <div className="page-head">
        <div>
          <p className="muted">{project.brand.name}</p>
          <h1 className="mfp-typed-title"><WorkTypeIcon kind="project" size={22}/><InlineField label={mn.field.name} value={project.name} enabled={canEditProperties}
            save={(value, previous) => editField("name", value, previous)} onError={(error) => catchError(error, toast)} /></h1>
        </div>
        <Status value={project.status} map={projectStatus} />
      </div>
      )}

      <div className="mementos-detail-tabs" role="tablist" aria-label="Төслийн хэсгүүд">
        {tabs.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            className={tab === entry.id ? "active" : undefined}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {project.limited ? <div className="card">Гишүүнд нээлттэй.</div> : (
        <>
          {tab === "overview" && (
            <>
              {(!embedded || project.finance) && <section className="kpis">
                {!embedded && <><article className="card kpi"><span className="muted">{mn.label.progress}</span><b>{project.progress}%</b></article>
                <article className="card kpi">
                  <span className="muted">{mn.field.start}</span>
                  <b style={{ fontSize: 18 }}><InlineField type="date" label={mn.field.start} value={project.start_date || ""}
                    enabled={canEditProperties} save={(value, previous) => editDate("start", value, previous)}
                    onError={(error) => catchError(error, toast)} /></b>
                  <span className="muted"><InlineField type="date" label={mn.field.due} value={project.due_date || ""}
                    enabled={canEditProperties} save={(value, previous) => editDate("due", value, previous)}
                    onError={(error) => catchError(error, toast)} /></span>
                </article></>}
                {project.finance && <article className="card kpi"><span className="muted">{mn.label.receivable}</span><b style={{ fontSize: 28 }}>{mnt(project.finance.receivable)}</b><span className="muted">{payLabel[project.finance.payment_status]}</span></article>}
                {project.finance && <article className="card kpi"><span className="muted">{mn.label.profit}</span><b style={{ fontSize: 28 }}>{mnt(project.finance.profit)}</b><span className="muted">{mnt(project.finance.expense)}</span></article>}
              </section>}
              <article className="card op-project-actions">
                {!embedded && <><h2>Тойм</h2>
                <div><InlineField type="textarea" label={mn.field.description} value={project.description || ""}
                  enabled={canEditProperties} save={(value, previous) => editField("description", value, previous)}
                  onError={(error) => catchError(error, toast)}>{project.description || "Тайлбар байхгүй."}</InlineField></div></>}
                <div className="toolbar" style={{ marginTop: 12 }}>
                  {canApproveProject(me) && project.status === "planned" && !project.archived && (
                    <>
                      <button className="btn" onClick={() => { void (dataBackend() === "supabase" ? openApproval() : act("approve")); }}>
                        {projectsI18n.lifecycle.approve}
                      </button>
                      {dataBackend() === "supabase" && (
                        <button className="btn ghost" onClick={() => {
                          const reason = window.prompt(t("field.reason"))?.trim();
                          if (reason) void act("request-revisions", { reason });
                        }}>{t("action.requestRevision")}</button>
                      )}
                    </>
                  )}
                  {canUpdateSchedule(me) && (project.status === "in_progress" || project.status === "revision") && (
                    <button
                      className="btn"
                      disabled={completionBusy}
                      onClick={async () => {
                        if (completionBusy) return;
                        try {
                          await submitProjectCompletion(project.id, deliverableIds(completionFiles));
                          setCompletionFiles([]);
                          toast(mn.toast.saved);
                          await load();
                        } catch (error) {
                          catchError(error, toast);
                        }
                      }}
                    >
                      {projectsI18n.lifecycle.requestCompletion}
                    </button>
                  )}
                  {canUpdateSchedule(me) && (project.status === "in_progress" || project.status === "revision") && (
                    <CompactDeliverables
                      projectId={project.id}
                      value={completionFiles}
                      onChange={setCompletionFiles}
                      onBusyChange={setCompletionBusy}
                      label="Төслийн илгээлт"
                    />
                  )}
                  {(canApproveProject(me) || canUpdateSchedule(me)) && (project.status === "review" || project.status === "in_progress") && (
                    <button
                      className="btn ghost"
                      onClick={() => {
                        const reason = window.prompt("Засварын шалтгаан") || "";
                        if (!reason.trim()) return;
                        const doneTasks = (project.tasks || []).filter((task) => task.status === "done" || task.status === "in_review");
                        const selected = doneTasks.length
                          ? window.prompt(
                            `Засварт буцаах ажлуудын ID (таслалаар). Хоосон = зөвхөн төсөл.\n${doneTasks.map((task) => `${task.id.slice(0, 8)}… ${task.title}`).join("\n")}`,
                            doneTasks.filter((task) => task.status === "in_review").map((task) => task.id).join(","),
                          )
                          : "";
                        const taskIds = (selected || "")
                          .split(/[\s,]+/)
                          .map((value) => value.trim())
                          .filter(Boolean)
                          .map((partial) => doneTasks.find((task) => task.id === partial || task.id.startsWith(partial))?.id)
                          .filter((id): id is string => Boolean(id));
                        act("request-revisions", { reason, task_ids: taskIds.length ? taskIds : undefined });
                      }}
                    >
                      {projectsI18n.lifecycle.requestRevisions}
                    </button>
                  )}
                  {canApproveProject(me) && project.status === "review" && (
                    <button className="btn pine" onClick={() => act("complete")}>{projectsI18n.lifecycle.approveCompletion}</button>
                  )}
                  {canApproveProject(me) && project.status === "done" && !project.archived ? (
                    <>
                      <button
                        className="btn ghost"
                        onClick={() => {
                          const reason = window.prompt("Дахин нээх шалтгаан") || "";
                          if (!reason.trim()) return;
                          act("reopen", { reason });
                        }}
                      >
                        Дахин нээх
                      </button>
                      <button className="btn ghost" onClick={() => act("archive")}>{mn.action.archive}</button>
                    </>
                  ) : null}
                </div>
                {project.approval_feedback && (
                  <p><strong>{t("field.reason")}</strong> · {project.approval_feedback}</p>
                )}
                {canUpdateSchedule(me) && project.status !== "done" && !project.archived && (
                  <form onSubmit={saveSchedule} style={{ display: "grid", gap: 8, marginTop: 16 }}>
                    <h3>Хуваарь</h3>
                    <div className="toolbar">
                      <Field label={mn.field.start}><input name="start_date" type="date" defaultValue={project.start_date} required /></Field>
                      <Field label={mn.field.due}><input name="due_date" type="date" defaultValue={project.due_date} required /></Field>
                      <Field label="Засварлах хүрээ">
                        <select name="edit_scope" defaultValue="this">
                          <option value="this">{projectsI18n.recurrence.scopeThis}</option>
                          <option value="future">{projectsI18n.recurrence.scopeFuture}</option>
                          <option value="all">{projectsI18n.recurrence.scopeAll}</option>
                        </select>
                      </Field>
                    </div>
                    <button className="btn" type="submit">Хуваарь хадгалах</button>
                  </form>
                )}
              </article>
            </>
          )}

          {tab === "tasks" && (
            <article className="card">
              <div className="op-section-head"><h2>{mn.nav.tasks}</h2>{embedded && canAddTaskInDetail && <button className="btn ghost" type="button" onClick={() => setCreateTaskFromDetail(project.id)}>+ {mn.action.addTask}</button>}</div>
              <table>
                <tbody>
                  {(project.tasks || []).map((task) => (
                    <tr key={task.id}>
                      <td><button type="button" className="linkish" onClick={() => setOpenTask(task.id)}>{task.title}</button></td>
                      <td><Status value={task.status} /></td>
                      <td>{task.assignee.name}</td>
                      <td>{formatYyMmDd(task.due_date)}</td>
                    </tr>
                  ))}
                  {(project.tasks || []).length === 0 && (
                    <tr><td className="empty" colSpan={4}>{mn.empty.tasks}</td></tr>
                  )}
                </tbody>
              </table>
            </article>
          )}

          {tab === "timeline" && (
            <article className="card mementos-project-timeline">
              <div className="mementos-timeline-row">
                <div className="mementos-timeline-label">
                  <strong>{project.name}</strong>
                  <span className="muted">{formatYyMmDd(project.start_date)} → {formatYyMmDd(project.due_date)}</span>
                </div>
                <div className="mementos-timeline-track" aria-hidden="true">
                  <span className="mementos-timeline-bar" style={barStyle(project, range.min, range.max)}>
                    {project.progress}%
                  </span>
                </div>
              </div>
              <ul className="mementos-timeline-tasks">
                {(project.tasks || []).filter((task) => task.due_date).map((task) => (
                  <li key={task.id}>
                    <button type="button" className="linkish" onClick={() => setOpenTask(task.id)}>{task.title}</button>
                    <span className="muted">{formatYyMmDd(task.due_date)}</span>
                  </li>
                ))}
              </ul>
            </article>
          )}

          {tab === "materials" && (
            <article className="card">
              <h2>{mn.nav.materials}</h2>
              <CompactDeliverables
                projectId={project.id}
                value={materialDraft}
                onChange={(next) => {
                  setMaterialDraft(next);
                  void load();
                }}
                label="Файл нэмэх"
              />
              {submissionVersions.length > 0 && (
                <details open style={{ marginTop: 12 }}>
                  <summary>Илгээлтийн хувилбарууд</summary>
                  <ul className="compact-deliverables-list">
                    {submissionVersions.map((version) => (
                      <li key={version.version_number}>
                        <strong>v{version.version_number}</strong>
                        <span className="muted"> · {version.note || "—"}</span>
                        <ul>
                          {version.attachments.map((file) => (
                            <li key={file.attachment_id}>
                              <button
                                type="button"
                                className="btn ghost"
                                onClick={() => downloadAttachment(file.attachment_id, file.name).catch((error) => catchError(error, toast))}
                              >
                                {file.name}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <ul className="compact-deliverables-list" style={{ marginTop: 12 }}>
                {materials.map((row) => (
                  <li key={row.id} className="compact-deliverables-item">
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => downloadAttachment(row.id, row.name).catch((error) => catchError(error, toast))}
                    >
                      {row.name}
                    </button>
                    <span className="muted">{row.uploader?.name || "—"}</span>
                  </li>
                ))}
                {materials.length === 0 && <li className="muted">{mn.empty.materials}</li>}
              </ul>
              <Link className="btn ghost" style={{ marginTop: 12 }} to={`/files?projectId=${encodeURIComponent(project.id)}&project=${encodeURIComponent(project.name)}`}>
                Бүх материал
              </Link>
            </article>
          )}

          {tab === "members" && (
            <article className="card">
              <h2>{mn.label.members}</h2>
              <ul className="compact-deliverables-list">
                {(project.members || []).map((member) => (
                  <li key={member.id} className="compact-deliverables-item">
                    <span>{member.name}</span>
                    {canManage(me) && member.id !== project.manager?.id && (
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => {
                          removeProjectMember(project.id, member.id)
                            .then(async () => {
                              toast(mn.toast.saved);
                              await load();
                              setPeople(await listDirectoryPeople({ projectId: project.id }));
                            })
                            .catch((error) => catchError(error, toast));
                        }}
                      >
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {(project.members || []).length === 0 && <p className="muted">Гишүүн байхгүй.</p>}
              {canManage(me) && people.length > 0 && (
                <form className="composer" onSubmit={async (event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  try {
                    await addProjectMember(project.id, String(form.get("user_id") || ""));
                    toast(mn.toast.saved);
                    await load();
                    setPeople(await listDirectoryPeople({ projectId: project.id }));
                  } catch (error) { catchError(error, toast); }
                }}>
                  <select name="user_id" required>
                    {people.map((person) => (
                      <option key={person.id} value={person.id}>{person.name}</option>
                    ))}
                  </select>
                  <button className="btn" type="submit">+</button>
                </form>
              )}
            </article>
          )}

          {tab === "approvals" && (
            <article className="card">
              <h2>Зөвшөөрөл</h2>
              {reviewTasks.length === 0 ? (
                <p className="muted">Хяналт хүлээж буй даалгавар байхгүй.</p>
              ) : (
                <ul>
                  {reviewTasks.map((task) => (
                    <li key={task.id}>
                      <button type="button" className="linkish" onClick={() => setOpenTask(task.id)}>{task.title}</button>
                      {" · "}
                      <Status value={task.status} />
                    </li>
                  ))}
                </ul>
              )}
              <Link className="btn ghost" to="/approvals" style={{ marginTop: 12 }}>Бүх зөвшөөрөл</Link>
            </article>
          )}

          {tab === "activity" && (
            <article className="card">
              <h2>Үйл ажиллагаа</h2>
              <ul className="mementos-activity-list">
                <li><span className="muted">Төлөв</span> {projectStatus[project.status] || project.status}</li>
                <li><span className="muted">Явц</span> {project.progress}%</li>
                <li><span className="muted">Хугацаа</span> {formatYyMmDd(project.start_date)} – {formatYyMmDd(project.due_date)}</li>
                <li><span className="muted">Менежер</span> {project.manager.name}</li>
                <li><span className="muted">Даалгавар</span> {(project.tasks || []).length}</li>
              </ul>
            </article>
          )}

          {tab === "chat" && (
            <article className="card">
              <h2>{mn.nav.chat}</h2>
              <p className="muted">Төсөлтэй холбоотой яриаг чат модульд үргэлжлүүлнэ.</p>
              <Link className="btn" to={`/chats?project=${project.id}`}>Чат нээх</Link>
            </article>
          )}
        </>
      )}
      {approvalOpen && (
        <Modal title={projectsI18n.lifecycle.approve + " · " + project.name} onClose={() => setApprovalOpen(false)}>
          <div style={{ display: "grid", gap: 12 }}>
            <p className="muted">{project.brand.name} · {formatYyMmDd(project.start_date) || "—"} → {formatYyMmDd(project.due_date) || "—"}</p>
            {project.description && <p>{project.description}</p>}
            {approvalError && <p role="alert">{approvalError}</p>}
            {!approvalSummary && !approvalError && <p role="status">{mn.toast.loading}</p>}
            {approvalSummary && (
              <>
                {approvalSummary.project.proposed_budget !== null && approvalSummary.project.proposed_budget !== undefined && (
                  <p><strong>{mn.label.expenseBudget}</strong> · {mnt(Number(approvalSummary.project.proposed_budget))}</p>
                )}
                <div className="mementos-widget-list">
                  <div><strong>{approvalSummary.totals.people} ажилтан</strong><span>{approvalSummary.totals.assigned} оноосон · {approvalSummary.totals.unassigned} оноогүй</span></div>
                  <div><strong>{approvalSummary.totals.tasks} даалгавар</strong><span>{approvalSummary.totals.completed} дууссан · {approvalSummary.totals.outstanding} үлдсэн</span></div>
                  <div><strong>{approvalSummary.totals.overdue} хоцорсон</strong><span>{approvalSummary.totals.in_progress} хийгдэж байгаа · {approvalSummary.totals.in_review} хяналтад</span></div>
                </div>
                {approvalSummary.people.filter((person) => person.task_count > 0).map((person) => (
                  <details key={person.id} open={person.task_count > 0}>
                    <summary>
                      <strong>{person.name}</strong>{" "}
                      <span className="muted">
                        · {person.task_count} даалгавар · {person.open_tasks} нээлттэй · {person.overdue_tasks} хоцорсон · {person.workload_percent}%
                      </span>
                    </summary>
                    <ul className="compact-deliverables-list">
                      {person.tasks.map((task) => (
                        <li key={task.id} className="compact-deliverables-item">
                          <span>{task.title}</span>
                          <span className="muted">
                            {formatYyMmDd(task.due_date) || "—"}
                            {task.remaining_days !== null && task.remaining_days !== undefined
                              ? ` · ${task.remaining_days < 0 ? `${-task.remaining_days} хоног хоцорсон` : task.remaining_days === 0 ? "Өнөөдөр" : `${task.remaining_days} хоног үлдлээ`}`
                              : ""}
                          </span>
                          <Status value={task.status} />
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
                {approvalSummary.unassigned.length > 0 && (
                  <details open>
                    <summary><strong>Оноогүй даалгавар</strong> <span className="muted">· {approvalSummary.unassigned.length}</span></summary>
                    <ul className="compact-deliverables-list">
                      {approvalSummary.unassigned.map((task) => (
                        <li key={task.id} className="compact-deliverables-item">
                          <span>{task.title}</span>
                          <span className="muted">{formatYyMmDd(task.due_date) || "—"}</span>
                          <Status value={task.status} />
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
            <div className="toolbar">
              <button className="btn" disabled={approvalBusy} onClick={() => void confirmApproval()}>
                {projectsI18n.lifecycle.approve}
              </button>
              <button className="btn ghost" type="button" onClick={() => setApprovalOpen(false)}>{mn.action.cancel}</button>
            </div>
          </div>
        </Modal>
      )}
      {openTask && <TaskDrawer key={openTask} id={openTask} onClose={() => setOpenTask(null)} onChange={() => { void load(); }} />}
      {createTaskFromDetail && (
        <TaskCreateOverlay
          key={createTaskFromDetail}
          projectId={createTaskFromDetail}
          onClose={() => setCreateTaskFromDetail(null)}
          onCreated={() => { void load(); onChange?.(); }}
        />
      )}
    </div>
  );
}
