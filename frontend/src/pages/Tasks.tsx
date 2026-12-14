import { FormEvent, useEffect, useMemo, useState } from "react";
import { formatYyMmDd, formatYyMmDdTime } from "../lib/displayDate";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useBrand } from "../brand";
import {
  addChecklistItem,
  addTaskComment,
  createTask,
  downloadAttachment,
  getProjectDetail,
  getTaskDetail,
  getWorkload,
  listAttachments,
  listDeliverableSubmissions,
  listPeople,
  listProjects,
  listTasks,
  moveTaskTree,
  patchTaskDates,
  patchTaskField,
  reassignTask,
  setTaskDependency,
  archiveTask,
  decideApproval,
  listApprovals,
  proposeTaskDeadline,
  startTask,
  submitTaskReview,
  toggleChecklistItem,
  type AttachmentListRow,
} from "../lib/data";
import { conflictKind, mn, priorityLabel, taskStatus } from "../lib/mn";
import { catchError, useApp } from "../App";
import { canAssignTasks, canDecideApprovals, canSetScheduleDirectly, canUpdateSchedule } from "../lib/authz";
import { useLocale, useT } from "../lib/i18n";
import { setTaskContributors } from "../lib/projectIntake";
import { remainingLabel } from "../lib/taskGroups";
import { toZonedDateTimeInput } from "../lib/timezone";
import { CompactDeliverables, deliverableIds, type DeliverableRef } from "../components/CompactDeliverables";
import { ExpandableWorkList } from "../components/ExpandableWorkList";
import { InlineField } from "../components/InlineField";
import { MyTasksPanel } from "../components/MyTasksPanel";
import { ResourceScheduleBoard } from "../components/ResourceScheduleBoard";
import { TaskCreateOverlay } from "../components/TaskCreateOverlay";
import { DocumentAssignees, TaskDetailDocument } from "../components/WorkDocument";
import { WorkCardContent, WorkColumnHeading } from "../components/WorkViewBits";
import { workStatus } from "../components/workModel";
import { WorkspaceFilterBar } from "../components/WorkspaceFilters";
import { defaultWorkspaceFilters, type WorkspaceFilters as WorkFilters } from "../components/WorkspaceFilterModel";
import { Field, Status } from "../ui";

type Task = {
  id: string;
  parent_id: string | null;
  title: string;
  description: string;
  status: string;
  priority: string;
  start_date: string | null;
  due_date: string;
  estimated_hours: string;
  overdue: boolean;
  project: { id: string; name: string; brand: string; status?: string; archived?: boolean };
  assignee: { id: string; name: string };
  checklist: { id: string; title: string; is_done: boolean; required: boolean }[];
  comments: { id: string; body: string; author: { name: string }; created_at: string }[];
  subtasks: { id: string; title: string; status: string; sort_order: number }[];
  dependencies?: { id: string; title: string; status: string }[];
  dependencyOptions?: { id: string; title: string }[];
  revisionReason?: string | null;
  can_edit: boolean;
  archived?: boolean;
  collaborators?: { id: string; name: string }[];
  requires_deliverable?: boolean;
  assignmentHistory?: {
    id: string;
    kind: string;
    actor: string;
    previousAssignee: string | null;
    assignee: string | null;
    contributor: string | null;
    note: string;
    created_at: string;
  }[];
};

const historyKind: Record<string, string> = {
  assigned: "Оноосон",
  reassigned: "Дахин оноосон",
  unassigned: "Оноолт цуцлагдсан",
  contributor_added: "Хамтрагч нэмсэн",
  contributor_removed: "Хамтрагч хасан",
  activated: "Идэвхжсэн",
};

export function TasksPage() {
  const { me, toast } = useApp();
  const { matches, brand, isAll } = useBrand();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<Task[]>([]);
  const [view, setView] = useState<"table" | "kanban" | "gantt">("kanban");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<WorkFilters>(defaultWorkspaceFilters);
  const [open, setOpen] = useState(false);
  const [createProjectPrefill, setCreateProjectPrefill] = useState<string | undefined>();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);
  const { locale } = useLocale();
  const canCreateTask = Boolean(me && (canAssignTasks(me) || me.role === "employee" || me.role === "ceo" || me.role === "manager" || me.role === "super_admin"));
  const [roster, setRoster] = useState<{ id: string; name: string; position?: string }[]>([]);
  const selected = params.get("task");
  const assigneeFilter = params.get("assignee") || "";
  const today = toZonedDateTimeInput(new Date().toISOString()).day;

  async function load() {
    const rows = await listTasks({ me });
    const filtered = search
      ? rows.filter((row) => row.title.toLowerCase().includes(search.toLowerCase()))
      : rows;
    setRows(filtered as Task[]);
  }
  useEffect(() => { load(); }, [search, me]);
  useEffect(() => {
    if (view !== "gantt") return;
    listPeople()
      .then((data) => setRoster(data.results.map((row) => ({ id: row.id, name: row.name, position: row.position }))))
      .catch(() => undefined);
  }, [view]);

  const [conflicts, setConflicts] = useState<{ kind: string; left: { title: string }; right: { title: string } }[]>([]);
  useEffect(() => {
    const now = new Date();
    const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    getWorkload({ granularity: "month", anchor, brand: isAll ? null : brand })
      .then((data) => {
        const conflicts = (data.conflicts as { kind: string; left: { title: string }; right: { title: string } }[] | undefined) || [];
        setConflicts(conflicts.filter((row) => row.kind !== "project_concurrency").slice(0, 6));
      })
      .catch(() => undefined);
  }, [brand, isAll]);
  const scoped = useMemo(() => rows.filter((row) => matches(row.project.brand)), [rows, matches]);
  const visible = useMemo(
    () => scoped.filter((row) => !assigneeFilter || row.assignee.id === assigneeFilter),
    [scoped, assigneeFilter],
  );
  const assigneeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of scoped) if (row.assignee.id) map.set(row.assignee.id, row.assignee.name);
    return Array.from(map, ([id, name]) => ({ id, name })).sort((left, right) => left.name.localeCompare(right.name));
  }, [scoped]);
  const myTasks = useMemo(
    () => scoped.filter((row) => Boolean(me && row.assignee.id === me.id)),
    [scoped, me],
  );
  const employeeLoads = useMemo(() => {
    const map = new Map<string, { id: string; name: string; total: number; open: number; done: number; overdue: number; hours: number }>();
    for (const row of scoped) {
      const id = row.assignee.id || "—";
      const load = map.get(id) || { id, name: row.assignee.name, total: 0, open: 0, done: 0, overdue: 0, hours: 0 };
      load.total += 1;
      if (row.status === "done") load.done += 1;
      else {
        load.open += 1;
        load.hours += Number(row.estimated_hours || 0);
        if (row.overdue || (row.due_date && row.due_date < today)) load.overdue += 1;
      }
      map.set(id, load);
    }
    return Array.from(map.values()).sort((left, right) => right.open - left.open || left.name.localeCompare(right.name));
  }, [scoped, today]);
  const tableGroups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; rows: Task[] }>();
    for (const row of visible) {
      const id = row.assignee.id || "—";
      const group = map.get(id) || { id, name: row.assignee.name, rows: [] };
      group.rows.push(row);
      map.set(id, group);
    }
    return Array.from(map.values()).sort((left, right) => left.name.localeCompare(right.name));
  }, [visible]);

  function openTaskOverlay(id: string) {
    const next = new URLSearchParams(params);
    next.set("task", id);
    setParams(next);
  }

  function changeAssignee(value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set("assignee", value);
    else next.delete("assignee");
    setParams(next);
  }

  function isSharedAssignee(row: Task) {
    if (!me) return false;
    if (row.assignee.id === me.id) return true;
    return (row.collaborators || []).some((person) => person.id === me.id);
  }

  function canDragTask(row: Task) {
    if (row.project.archived) return false;
    if (canDecideApprovals(me) && row.status === "in_review") return true;
    return ["in_progress", "revision"].includes(row.project.status || "")
      && ["todo", "revision", "in_progress"].includes(row.status)
      && (isSharedAssignee(row) || canAssignTasks(me));
  }

  function canDropTask(row: Task, target: string) {
    if (canDecideApprovals(me) && row.status === "in_review" && (target === "done" || target === "revision")) {
      return me?.id !== row.assignee.id;
    }
    return ["in_progress", "revision"].includes(row.project.status || "")
      && !row.project.archived
      && ["todo", "revision", "in_progress"].includes(row.status)
      && (isSharedAssignee(row) || canAssignTasks(me))
      && (
        (target === "in_progress" && ["todo", "revision"].includes(row.status))
        || (target === "in_review" && ["in_progress", "revision"].includes(row.status))
      );
  }

  async function dropTask(row: Task, target: string) {
    if (target === "in_review") {
      if (row.requires_deliverable) {
        setParams({ task: row.id });
        return;
      }
      await submitTaskReview(row.id, "", []);
      await load();
      return;
    }
    if (target === "done" || target === "revision") {
      const pending = (await listApprovals()).find((item) => item.task.id === row.id);
      if (!pending) {
        toast("Хяналтын хүсэлт олдсонгүй.");
        return;
      }
      if (target === "done") {
        await decideApproval(pending.id, "approve");
      } else {
        const reason = window.prompt("Засварын шалтгаан") || "";
        if (!reason.trim()) return;
        await decideApproval(pending.id, "request-revision", { reason });
      }
      await load();
      return;
    }
    await startTask(row.id);
    await load();
  }

  function openCreate(preferredProjectId?: string) {
    setCreateProjectPrefill(preferredProjectId);
    setOpen(true);
  }

  function toggleExpanded(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const listProjectsForView = useMemo(() => {
    const map = new Map<string, { id: string; name: string; status: string; progress?: number | null; brand?: string }>();
    for (const row of visible) {
      if (!map.has(row.project.id)) {
        map.set(row.project.id, {
          id: row.project.id,
          name: row.project.name,
          status: row.project.status || "in_progress",
          brand: row.project.brand,
          progress: null,
        });
      }
    }
    return Array.from(map.values());
  }, [visible]);

  return (
    <div className="page mementos-work-final">
      <div className="page-head">
        <h1>{mn.nav.tasks}</h1>
        <div className="toolbar">
          {(["table", "kanban", "gantt"] as const).map((item) => (
            <button key={item} className={`btn ${view === item ? "" : "ghost"}`} onClick={() => setView(item)}>
              {item === "table" ? mn.label.table : item === "kanban" ? mn.label.board : mn.label.gantt}
            </button>
          ))}
          {canCreateTask && <button className="btn copper" onClick={() => openCreate()}>{mn.action.addTask}</button>}
        </div>
      </div>
      {conflicts.length > 0 && (
        <div className="conflict-banner" role="status">
          {conflicts.map((row, index) => (
            <p key={index}>{row.left.title} ↔ {row.right.title} · {conflictKind[row.kind] || row.kind}</p>
          ))}
        </div>
      )}
      <WorkspaceFilterBar
        value={{ ...filters, query: search, employee: assigneeFilter, kind: filters.kind === "all" ? "task" : filters.kind }}
        onChange={(next) => {
          setFilters(next);
          setSearch(next.query);
          changeAssignee(next.employee);
        }}
        brands={[]}
        employees={assigneeOptions}
        locale={locale === "en" ? "en" : "mn"}
      />
      {me && <MyTasksPanel title="Миний ажил" rows={myTasks} today={today} onOpen={openTaskOverlay} />}
      {canAssignTasks(me) && employeeLoads.length > 0 && (
        <section className="card">
          <h2>Ажилтны ачаалал</h2>
          <div className="mementos-widget-list">
            {employeeLoads.map((load) => (
              <div key={load.id}>
                <button type="button" className="linkish" onClick={() => changeAssignee(load.id)}><strong>{load.name}</strong></button>
                <span>{load.open} нээлтэй · {load.done} дууссан · {load.overdue} хоцорсон</span>
                <span>{load.hours}ц</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {view === "table" && (
        <ExpandableWorkList
          projects={listProjectsForView}
          tasks={visible.map((row) => ({
            id: row.id,
            projectId: row.project.id,
            title: row.title,
            status: row.status,
            due: row.due_date,
            overdue: Boolean(row.overdue),
            people: [
              ...(row.assignee?.id ? [{ id: row.assignee.id, name: row.assignee.name }] : []),
              ...((row.collaborators || []).map((person) => ({ id: person.id, name: person.name }))),
            ],
          }))}
          expanded={expanded}
          onToggle={toggleExpanded}
          onOpenProject={(id) => { navigate(`/projects?project=${id}`); }}
          onOpenTask={openTaskOverlay}
          canAddTask={() => canCreateTask}
          onAddTask={(projectId) => openCreate(projectId)}
          locale={locale === "en" ? "en" : "mn"}
          showUngrouped
        />
      )}
      {view === "kanban" && (
        <div className="kanban">
          {Object.keys(taskStatus).map((status) => {
            const columnRows = visible.filter((row) => row.status === status);
            const allowDrop = Boolean(draggingTask && canDropTask(draggingTask, status));
            return (
            <section key={status} className="col" data-task-status={status}
              data-work-status={workStatus(status)}
              data-work-drop={allowDrop ? "valid" : undefined}
              onDragOver={(event) => { if (draggingTask && canDropTask(draggingTask, status)) event.preventDefault(); }}
              onDrop={async (event) => {
                if (!draggingTask || !canDropTask(draggingTask, status)) return;
                event.preventDefault();
                const dragged = draggingTask;
                const id = dragged.id;
                setDraggingTask(null);
                const snapshot = rows;
                setRows((current) => current.map((row) => row.id === id ? { ...row, status } : row));
                try {
                  await dropTask(dragged, status);
                } catch (error) {
                  setRows(snapshot);
                  catchError(error, toast);
                }
              }}>
              <WorkColumnHeading status={status} count={columnRows.length} locale={locale === "en" ? "en" : "mn"}>
                {taskStatus[status]}
              </WorkColumnHeading>
              {columnRows.map((row) => (
                <button key={row.id} className="task-card" onClick={() => setParams({ task: row.id })}
                  data-work-status={workStatus(row.status)}
                  data-work-kind="task"
                  data-work-card
                  draggable={canDragTask(row)}
                  onDragStart={(event) => {
                    if (!canDragTask(row)) return;
                    event.dataTransfer.setData("text/plain", row.id);
                    setDraggingTask(row);
                  }}
                  onDragEnd={() => setDraggingTask(null)}>
                  <WorkCardContent
                    kind="task"
                    title={row.title}
                    context={`${row.project.brand} · ${row.assignee.name}`}
                    date={row.due_date}
                    overdue={Boolean(row.overdue)}
                    people={row.assignee?.id ? [{ id: row.assignee.id, name: row.assignee.name }] : []}
                    locale={locale === "en" ? "en" : "mn"}
                  />
                </button>
              ))}
            </section>
            );
          })}
        </div>
      )}
      {view === "gantt" && (
        <div className="card gantt">
          <ResourceScheduleBoard
            tasks={visible}
            people={roster}
            canReschedule={canUpdateSchedule(me)}
            onOpenTask={(id) => setParams({ task: id })}
            onReschedule={
              canUpdateSchedule(me)
                ? async (id, start, end) => {
                    try {
                      const before = visible.find((row) => row.id === id);
                      if (!before) return;
                      await patchTaskDates(id, start, end, { start: before.start_date || null, due: before.due_date || null });
                      toast(mn.toast.saved);
                      await load();
                    } catch (error) {
                      catchError(error, toast);
                      await load();
                    }
                  }
                : undefined
            }
          />
        </div>
      )}
      {selected && <TaskDrawer key={selected} id={selected} onClose={() => setParams({})} onChange={load} />}
      {open && (
        <TaskCreateOverlay
          projectId={createProjectPrefill}
          allowProjectPick={!createProjectPrefill}
          onClose={() => { setOpen(false); setCreateProjectPrefill(undefined); }}
          onCreated={() => { void load(); }}
        />
      )}
    </div>
  );
}

export function TaskDrawer({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { me, toast } = useApp();
  const t = useT();
  const { locale } = useLocale();
  const [task, setTask] = useState<Task | null>(null);
  const [comment, setComment] = useState("");
  const [check, setCheck] = useState("");
  const [checklistBusy, setChecklistBusy] = useState(false);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [dependencyBusy, setDependencyBusy] = useState(false);
  const [draggedChild, setDraggedChild] = useState<Task["subtasks"][number] | null>(null);
  const [dropChild, setDropChild] = useState<string | null>(null);
  const [movingChild, setMovingChild] = useState(false);
  const [contributorBusy, setContributorBusy] = useState(false);
  const [files, setFiles] = useState<DeliverableRef[]>([]);
  const [uploadsBusy, setUploadsBusy] = useState(false);
  const [materials, setMaterials] = useState<AttachmentListRow[]>([]);
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [versions, setVersions] = useState<
    { version_number: number; note: string; attachments: { attachment_id: string; name: string }[] }[]
  >([]);
  async function load() {
    const detail = await getTaskDetail(id);
    setTask(detail as Task);
    onChange();
    const [allFiles, submissions, project] = await Promise.all([
      listAttachments().catch(() => []),
      listDeliverableSubmissions({ taskId: id }).catch(() => []),
      getProjectDetail((detail as Task).project.id).catch(() => null),
    ]);
    const projectId = (detail as Task).project?.id;
    setMaterials(allFiles.filter((row) => row.task_id === id || (projectId && row.project_id === projectId)));
    setVersions(
      submissions.map((row) => ({
        version_number: row.version_number,
        note: row.note,
        attachments: row.attachments.map((file) => ({ attachment_id: file.attachment_id, name: file.name })),
      })),
    );
    setMembers(project?.members || []);
  }
  useEffect(() => {
    load().catch((error) => catchError(error, toast));
  }, [id]);
  if (!task) return null;

  const canRename = task.can_edit && (canAssignTasks(me) || canUpdateSchedule(me));
  const canEditDependencies = task.dependencyOptions && canRename && !task.project.archived
    && ["planned", "in_progress", "revision"].includes(task.project.status || "")
    && ["todo", "revision"].includes(task.status);
  const dependencies = task.dependencies || [];
  const dependencyOptions = task.dependencyOptions?.filter((option) => !dependencies.some((row) => row.id === option.id)) || [];
  const dependencyBlocked = dependencies.some((row) => row.status !== "done");
  const collaborators = task.collaborators || [];
  const assignmentHistory = task.assignmentHistory || [];

  async function saveContributors(userIds: string[]) {
    if (!task || contributorBusy) return;
    setContributorBusy(true);
    try {
      await setTaskContributors(task.id, userIds);
      toast(mn.toast.saved);
      await load();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setContributorBusy(false);
    }
  }

  async function changeDependency(prerequisiteId: string, remove = false) {
    if (!task || !prerequisiteId || dependencyBusy) return;
    setDependencyBusy(true);
    try {
      await setTaskDependency(task.id, prerequisiteId, remove);
      await load();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setDependencyBusy(false);
    }
  }

  async function editField(field: "title" | "description" | "priority", value: string, previous: string) {
    if (!task) return;
    if (field === "title" && !value.trim()) throw new Error("Даалгаврын нэрийг оруулна уу.");
    const next = field === "title" ? value.trim() : value;
    await patchTaskField(task.id, field, next, previous);
    await load();
  }

  async function editDate(field: "start" | "due", value: string, previous: string) {
    if (!task) return;
    if (canSetScheduleDirectly(me)) {
      const next = { start: task.start_date, due: task.due_date, [field]: value };
      const expected = { start: task.start_date || null, due: task.due_date || null, [field]: previous || null };
      await patchTaskDates(task.id, next.start || null, next.due, expected);
      await load();
      return;
    }
    // CEO / Employee propose; Manager confirms via RPC.
    const due = field === "due" ? value : (task.due_date || value);
    const start = field === "start" ? value : task.start_date;
    await proposeTaskDeadline(task.id, due, start || null);
    toast(mn.toast.saved);
    await load();
  }

  async function addSubtask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!task || addingSubtask) return;
    const form = event.currentTarget;
    setAddingSubtask(true);
    try {
      await createTask({
        ...Object.fromEntries(new FormData(form)),
        project_id: task.project.id,
        parent_id: task.id,
      });
      form.reset();
      await load();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setAddingSubtask(false);
    }
  }

  async function moveChild(row: Task["subtasks"][number], parent: string | null, before: string | null) {
    if (!task || movingChild) return;
    setMovingChild(true);
    try {
      await moveTaskTree(row.id, parent, before, { parent: task.id, order: row.sort_order });
      await load();
    } catch (error) { catchError(error, toast); }
    finally { setMovingChild(false); }
  }

  const dateEnabled = canUpdateSchedule(me) || Boolean(me && (task.assignee.id === me.id || collaborators.some((row) => row.id === me.id)));
  const selectedPeopleIds = [task.assignee.id, ...collaborators.map((row) => row.id)].filter(Boolean);

  return (
    <div className="drawer-back" onMouseDown={onClose}>
      <aside className="drawer wd-document op-task-detail" onMouseDown={(event) => event.stopPropagation()} aria-label={task.title}>
        <button className="btn ghost op-task-close" onClick={onClose} aria-label="Хаах">×</button>
        <TaskDetailDocument
          locale={locale === "en" ? "en" : "mn"}
          context={`${task.project.brand} · ${task.project.name}`}
          title={<InlineField label={t("field.name")} value={task.title} enabled={canRename}
            save={(value, previous) => editField("title", value, previous)} onError={(error) => catchError(error, toast)} />}
          status={<Status value={task.status} />}
          people={canAssignTasks(me) && members.length > 0 ? (
            <DocumentAssignees
              people={members}
              value={selectedPeopleIds}
              disabled={contributorBusy}
              locale={locale === "en" ? "en" : "mn"}
              onChange={(ids) => {
                const primary = ids.includes(task.assignee.id) ? task.assignee.id : (ids[0] || task.assignee.id);
                const nextCollaborators = ids.filter((id) => id !== primary);
                void (async () => {
                  try {
                    if (primary !== task.assignee.id) {
                      await reassignTask(task.id, primary);
                    }
                    await saveContributors(nextCollaborators);
                  } catch (error) {
                    catchError(error, toast);
                  }
                })();
              }}
            />
          ) : <span>{task.assignee.name}{collaborators.length ? ` · ${collaborators.map((row) => row.name).join(", ")}` : ""}</span>}
          dates={<>
            <InlineField type="date" label={mn.field.start} value={task.start_date || ""}
              enabled={dateEnabled}
              save={(value, previous) => editDate("start", value, previous)} onError={(error) => catchError(error, toast)} />
            <InlineField type="date" label={mn.field.due} value={task.due_date || ""}
              enabled={dateEnabled}
              save={(value, previous) => editDate("due", value, previous)} onError={(error) => catchError(error, toast)} />
            {task.overdue && <span className="overdue-flag">Хоцорсон</span>}
          </>}
          priority={<InlineField label={mn.field.priority} value={task.priority} enabled={canRename}
            options={Object.entries(priorityLabel).map(([value, label]) => ({ value, label }))}
            save={(value, previous) => editField("priority", value, previous)}
            onError={(error) => catchError(error, toast)}>{priorityLabel[task.priority]}</InlineField>}
          description={(task.description || task.can_edit) ? <InlineField type="textarea" label={mn.field.description}
            value={task.description || ""} enabled={task.can_edit} save={(value, previous) => editField("description", value, previous)}
            onError={(error) => catchError(error, toast)}>{task.description || mn.field.description}</InlineField> : undefined}
          footer={canAssignTasks(me) && me?.role !== "employee" && !task.archived ? (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                void archiveTask(task.id)
                  .then(() => { toast(mn.toast.saved); onClose(); onChange(); })
                  .catch((error) => catchError(error, toast));
              }}
            >
              Архивлах
            </button>
          ) : undefined}
        />
        {task.revisionReason && <p><strong>{t("field.reason")}</strong> · {task.revisionReason}</p>}
        {task.requires_deliverable && <p className="muted">Илгээх материал заавал.</p>}
        {assignmentHistory.length > 0 && (
          <section>
            <h3>Оноолтын түүх</h3>
            <ul className="compact-deliverables-list">
              {assignmentHistory.map((entry) => (
                <li key={entry.id}>
                  <span className="muted">{formatYyMmDdTime(entry.created_at)}</span>
                  {" · "}{historyKind[entry.kind] || entry.kind}
                  {entry.assignee ? ` → ${entry.assignee}` : ""}
                  {entry.contributor ? ` · ${entry.contributor}` : ""}
                  {entry.actor ? ` (${entry.actor})` : ""}
                  {entry.note ? ` · ${entry.note}` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}
        {task.checklist.length > 0 && <ul className="op-checklist">
          {task.checklist.map((item) => (
            <li key={item.id}>
              <button type="button" className="op-checklist-item" aria-pressed={item.is_done}
                aria-disabled={checklistBusy} onClick={async () => {
                  if (checklistBusy) return;
                  setChecklistBusy(true);
                  try {
                    await toggleChecklistItem(task.id, item.id, !item.is_done);
                    await load();
                  } catch (error) { catchError(error, toast); }
                  finally { setChecklistBusy(false); }
                }}>
                <span>{item.title}{item.required ? " *" : ""}</span>
                {item.is_done && <span className="op-checklist-done" aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>}
        <form className="composer op-checklist-add" onSubmit={async (event) => {
          event.preventDefault();
          try {
            await addChecklistItem(task.id, check);
            setCheck("");
            toast(mn.toast.saved);
            load();
          } catch (error) { catchError(error, toast); }
        }}>
          <input value={check} onChange={(event) => setCheck(event.target.value)}
            placeholder={locale === "en" ? "Checklist item" : "Шалгах зүйл"} aria-label={locale === "en" ? "Checklist item" : "Шалгах зүйл"} />
          <button className="btn ghost" type="submit" aria-label={locale === "en" ? "Add checklist item" : "Шалгах зүйл нэмэх"}>+</button>
        </form>
        {task.subtasks.length > 0 && (
          <div>{task.subtasks.map((row, index) => {
            const editable = canAssignTasks(me) && !["done", "in_review"].includes(row.status);
            const previous = task.subtasks[index - 1];
            return (
              <div key={row.id} data-task-child={row.id} className={`toolbar${dropChild === row.id ? " schedule-drop-target" : ""}`}
                draggable={editable && !movingChild}
                onDragStart={(event) => {
                  if (!editable || movingChild) return;
                  event.dataTransfer.setData("text/plain", row.id);
                  setDraggedChild(row);
                }}
                onDragOver={(event) => {
                  if (!draggedChild || draggedChild.id === row.id) return;
                  event.preventDefault();
                  setDropChild(row.id);
                }}
                onDrop={(event) => {
                  if (!draggedChild || draggedChild.id === row.id) return;
                  event.preventDefault();
                  if (event.shiftKey && !["done", "in_review"].includes(row.status)) void moveChild(draggedChild, row.id, null);
                  else if (!event.shiftKey) void moveChild(draggedChild, task.id, row.id);
                  setDropChild(null);
                  setDraggedChild(null);
                }}
                onDragEnd={() => { setDropChild(null); setDraggedChild(null); }}>
                <Link to={`/tasks?task=${row.id}`} draggable={false}>{row.title}</Link>
                <span>· {taskStatus[row.status]}</span>
                {editable && <>
                  <button className="btn ghost" type="button" disabled={!previous || movingChild} aria-label="Дэд ажлыг дээш зөөх"
                    onClick={() => previous && void moveChild(row, task.id, previous.id)}>↑</button>
                  <button className="btn ghost" type="button" disabled={index + 1 === task.subtasks.length || movingChild} aria-label="Дэд ажлыг доош зөөх"
                    onClick={() => void moveChild(row, task.id, task.subtasks[index + 2]?.id ?? null)}>↓</button>
                  <button className="btn ghost" type="button" disabled={!previous || ["done", "in_review"].includes(previous.status) || movingChild}
                    aria-label="Өмнөх ажлын дэд ажил болгох" onClick={() => previous && void moveChild(row, previous.id, null)}>↳</button>
                  <button className="btn ghost" type="button" disabled={movingChild} aria-label="Нэг түвшин дээш гаргах"
                    onClick={() => void moveChild(row, task.parent_id, null)}>↰</button>
                </>}
              </div>
            );
          })}</div>
        )}
        {canAssignTasks(me) && members.length > 0 && !["in_review", "done"].includes(task.status) && (
          <section>
            <h3>{t("tasks.addSubtask")}</h3>
            <form className="op-popup-fields" onSubmit={addSubtask}>
              <Field label={t("field.name")}><input name="title" required /></Field>
              <Field label={t("field.assignee")}>
                <select name="primary_assignee_id" defaultValue={task.assignee.id} required>
                  {members.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select>
              </Field>
              <Field label={t("field.due")}><input type="date" name="due_date" defaultValue={task.due_date} required /></Field>
              <button className="btn" disabled={addingSubtask} type="submit">{t("action.save")}</button>
            </form>
          </section>
        )}
        {(canEditDependencies || dependencies.length > 0) && (
          <section>
            <h3>{t("tasks.dependencies")}</h3>
            {dependencyBlocked && <p className="muted">{t("tasks.dependencyBlocked")}</p>}
            <ul className="compact-deliverables-list">
              {dependencies.map((row) => (
                <li key={row.id}>
                  <Link to={`/tasks?task=${row.id}`}>{row.title}</Link> <Status value={row.status} />
                  {canEditDependencies && (
                    <button type="button" className="btn ghost" disabled={dependencyBusy}
                      onClick={() => void changeDependency(row.id, true)}>{t("tasks.removeDependency")}</button>
                  )}
                </li>
              ))}
            </ul>
            {canEditDependencies && dependencyOptions.length > 0 && (
              <div className="op-popup-fields"><Field label={t("tasks.addDependency")}>
                <select value="" disabled={dependencyBusy} onChange={(event) => void changeDependency(event.target.value)}>
                  <option value="">—</option>
                  {dependencyOptions.map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}
                </select>
              </Field></div>
            )}
          </section>
        )}
        <section className="task-materials">
          <h3>{mn.nav.materials}</h3>
          {(task.status === "in_progress" || task.status === "revision") && (
            <CompactDeliverables
              projectId={task.project.id}
              taskId={task.id}
              value={files}
              onChange={setFiles}
              onBusyChange={setUploadsBusy}
              label="Илгээх файл"
            />
          )}
          {versions.length > 0 && (
            <section>
              <h4>Хувилбарууд</h4>
              <ul className="compact-deliverables-list">
                {versions.map((version) => (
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
            </section>
          )}
          {materials.length > 0 && (
            <ul className="compact-deliverables-list">
              {materials.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => downloadAttachment(row.id, row.name).catch((error) => catchError(error, toast))}
                  >
                    {row.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="toolbar">
          {(task.status === "todo" || task.status === "revision") && (
            <button
              className="btn"
              disabled={dependencyBlocked}
              onClick={async () => {
                try {
                  await startTask(task.id);
                  toast(mn.toast.saved);
                  load();
                } catch (error) {
                  catchError(error, toast);
                }
              }}
            >
              {mn.action.start}
            </button>
          )}
          {(task.status === "in_progress" || task.status === "revision") && (
            <button
              className="btn copper"
              disabled={uploadsBusy || dependencyBlocked}
              onClick={async () => {
                if (uploadsBusy) return;
                try {
                  await submitTaskReview(task.id, "", deliverableIds(files));
                  setFiles([]);
                  toast(mn.toast.saved);
                  load();
                } catch (error) {
                  catchError(error, toast);
                }
              }}
            >
              {mn.action.submitReview}
            </button>
          )}
        </div>
        {task.comments.map((row) => <p key={row.id}><b>{row.author.name}</b> {row.body}</p>)}
        <form className="composer" onSubmit={async (event) => {
          event.preventDefault();
          try {
            await addTaskComment(task.id, comment);
            setComment("");
            toast(mn.toast.saved);
            load();
          } catch (error) { catchError(error, toast); }
        }}>
          <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder={mn.field.comment} aria-label={mn.field.comment} />
          <button className="btn" type="submit">{mn.action.send}</button>
        </form>
      </aside>
    </div>
  );
}
