import { FormEvent, useEffect, useMemo, useState } from "react";
import { formatYyMmDd, formatYyMmDdTime } from "../lib/displayDate";
import { Link, useSearchParams } from "react-router-dom";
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
import { useT } from "../lib/i18n";
import { setTaskContributors } from "../lib/projectIntake";
import { remainingLabel } from "../lib/taskGroups";
import { toZonedDateTimeInput } from "../lib/timezone";
import { CompactDeliverables, deliverableIds, type DeliverableRef } from "../components/CompactDeliverables";
import { ResourceScheduleBoard } from "../components/ResourceScheduleBoard";
import { InlineField } from "../components/InlineField";
import { MyTasksPanel } from "../components/MyTasksPanel";
import { WorkspaceOverlay } from "../components/WorkspaceOverlay";
import { Field, Status } from "../ui";
import { lifecycleColor } from "../lib/statusPalette";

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
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<Task[]>([]);
  const [view, setView] = useState<"table" | "kanban" | "gantt">("kanban");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string; brand?: { name: string } }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [selectedPeople, setSelectedPeople] = useState<string[]>([]);
  const [createProjectId, setCreateProjectId] = useState("");
  const [createDates, setCreateDates] = useState({ start: "", due: "" });
  const [peopleQuery, setPeopleQuery] = useState("");
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);
  const canCreateTask = Boolean(me && (canAssignTasks(me) || me.role === "employee" || me.role === "ceo" || me.role === "manager" || me.role === "super_admin"));
  const employeeSelfOnly = me?.role === "employee";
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

  async function openCreate() {
    const listed = (await listProjects()).filter((row) => matches(row.brand.name) && !row.archived && row.status !== "done");
    setProjects(listed);
    const first = listed[0];
    setCreateProjectId(first?.id || "");
    setPeopleQuery("");
    if (first) {
      try {
        const detail = await getProjectDetail(first.id);
        const members = detail.members || [];
        setPeople(members);
        const preferred = employeeSelfOnly && me
          ? [me.id]
          : members.find((row) => row.id !== me?.id)?.id
            ? [members.find((row) => row.id !== me?.id)!.id]
            : members[0]
              ? [members[0].id]
              : [];
        setSelectedPeople(preferred);
        setCreateDates({
          start: detail.start_date || today,
          due: detail.due_date || today,
        });
      } catch {
        setPeople([]);
        setSelectedPeople(employeeSelfOnly && me ? [me.id] : []);
        setCreateDates({ start: today, due: today });
      }
    } else {
      setPeople([]);
      setSelectedPeople([]);
      setCreateDates({ start: today, due: today });
    }
    setOpen(true);
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const assignee = employeeSelfOnly && me ? me.id : (selectedPeople[0] || String(form.get("primary_assignee_id") || ""));
    const collaborators = selectedPeople.filter((id) => id !== assignee);
    try {
      await createTask({
        project_id: String(form.get("project_id") || createProjectId),
        title: String(form.get("title") || ""),
        primary_assignee_id: assignee,
        collaborator_ids: collaborators,
        start_date: String(form.get("start_date") || "") || null,
        due_date: String(form.get("due_date") || ""),
        priority: String(form.get("priority") || "medium"),
        description: String(form.get("description") || ""),
        recurrence: String(form.get("recurrence") || "none"),
        estimated_hours: String(form.get("estimated_hours") || "0"),
      });
      setOpen(false);
      toast(mn.toast.saved);
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{mn.nav.tasks}</h1>
        <div className="toolbar">
          {(["table", "kanban", "gantt"] as const).map((item) => (
            <button key={item} className={`btn ${view === item ? "" : "ghost"}`} onClick={() => setView(item)}>
              {item === "table" ? mn.label.table : item === "kanban" ? mn.label.board : mn.label.gantt}
            </button>
          ))}
          {canCreateTask && <button className="btn copper" onClick={() => { void openCreate().catch((error) => catchError(error, toast)); }}>{mn.action.addTask}</button>}
        </div>
      </div>
      {conflicts.length > 0 && (
        <div className="conflict-banner" role="status">
          {conflicts.map((row, index) => (
            <p key={index}>{row.left.title} ↔ {row.right.title} · {conflictKind[row.kind] || row.kind}</p>
          ))}
        </div>
      )}
      <div className="toolbar">
        <input placeholder={mn.nav.search} aria-label={mn.nav.search} value={search} onChange={(event) => setSearch(event.target.value)} />
        <Field label="Ажилтан">
          <select value={assigneeFilter} onChange={(event) => changeAssignee(event.target.value)}>
            <option value="">Бүгд</option>
            {assigneeOptions.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </Field>
      </div>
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
        <div className="card table-wrap">
          <table>
            <thead><tr><th>{mn.nav.tasks}</th><th>{mn.nav.projects}</th><th>Төлөв</th><th>{mn.field.priority}</th><th>{mn.field.assignee}</th><th>{mn.field.due}</th></tr></thead>
            {tableGroups.map((group) => (
              <tbody key={group.id || "unassigned"}>
                <tr>
                  <th colSpan={6} style={{ textAlign: "left" }}>{group.name} · {group.rows.length}</th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.id} className="click" onClick={() => openTaskOverlay(row.id)}>
                    <td>{row.title}{row.overdue ? ` · ${mn.label.overdue}` : ""}</td>
                    <td>{row.project.name}</td>
                    <td><Status value={row.status} /></td>
                    <td>{priorityLabel[row.priority]}</td>
                    <td>{row.assignee.name}</td>
                    <td>{formatYyMmDd(row.due_date)} · {remainingLabel(row.due_date, today)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            {visible.length === 0 && <tbody><tr><td colSpan={6} className="empty">{mn.empty.tasks}</td></tr></tbody>}
          </table>
        </div>
      )}
      {view === "kanban" && (
        <div className="kanban">
          {Object.keys(taskStatus).map((status) => (
            <section key={status} className="col" data-task-status={status}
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
              <strong style={{ color: lifecycleColor(status) }}>{taskStatus[status]}</strong>
              {visible.filter((row) => row.status === status).map((row) => (
                <button key={row.id} className="task-card" onClick={() => setParams({ task: row.id })}
                  style={{ borderLeft: `3px solid ${lifecycleColor(row.status)}` }}
                  draggable={canDragTask(row)}
                  onDragStart={(event) => {
                    if (!canDragTask(row)) return;
                    event.dataTransfer.setData("text/plain", row.id);
                    setDraggingTask(row);
                  }}
                  onDragEnd={() => setDraggingTask(null)}>
                  <b>{row.title}</b>
                  <span className="muted">{row.project.brand} · {row.assignee.name}</span>
                  <span className={row.overdue ? "overdue-flag" : undefined} style={row.overdue ? { color: "#DC2626" } : undefined}>
                    {formatYyMmDd(row.due_date)}{row.overdue ? " · Хоцорсон" : ` · ${remainingLabel(row.due_date, today)}`} · {priorityLabel[row.priority]}
                  </span>
                </button>
              ))}
            </section>
          ))}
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
        <WorkspaceOverlay title={mn.action.addTask} onClose={() => setOpen(false)}>
          <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
            <h2>{mn.action.addTask}</h2>
            <Field label={mn.field.project}>
              <select
                name="project_id"
                required
                value={createProjectId}
                onChange={async (event) => {
                  const id = event.target.value;
                  setCreateProjectId(id);
                  const detail = await getProjectDetail(id);
                  const members = detail.members || [];
                  setPeople(members);
                  const preferred = employeeSelfOnly && me
                    ? [me.id]
                    : members.find((row) => row.id !== me?.id)?.id
                      ? [members.find((row) => row.id !== me?.id)!.id]
                      : members[0]
                        ? [members[0].id]
                        : [];
                  setSelectedPeople(preferred);
                  setCreateDates({
                    start: detail.start_date || today,
                    due: detail.due_date || today,
                  });
                }}
              >
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.name}><input name="title" required autoFocus /></Field>
            <div className="field">
              <span>Ажилтнууд</span>
              <input
                type="search"
                value={peopleQuery}
                placeholder="Ажилтан хайх"
                aria-label="Ажилтан хайх"
                onChange={(event) => setPeopleQuery(event.target.value)}
              />
              <div className="checks" style={{ maxHeight: 160, overflow: "auto", marginTop: 6 }}>
                {people
                  .filter((person) => !peopleQuery.trim() || person.name.toLowerCase().includes(peopleQuery.trim().toLowerCase()))
                  .map((person) => {
                    const checked = selectedPeople.includes(person.id);
                    const locked = employeeSelfOnly && me?.id === person.id;
                    const disabled = employeeSelfOnly && me?.id !== person.id;
                    return (
                      <label key={person.id}>
                        <input
                          type="checkbox"
                          checked={checked || locked}
                          disabled={disabled}
                          onChange={(event) => {
                            if (employeeSelfOnly) return;
                            setSelectedPeople((current) =>
                              event.target.checked
                                ? Array.from(new Set([...current, person.id]))
                                : current.filter((id) => id !== person.id),
                            );
                          }}
                        />
                        {" "}{person.name}
                      </label>
                    );
                  })}
              </div>
            </div>
            <div className="toolbar">
              <Field label={mn.field.start}>
                <input
                  name="start_date"
                  type="date"
                  value={createDates.start}
                  onChange={(event) => setCreateDates((current) => ({ ...current, start: event.target.value }))}
                />
                {createDates.start && <small className="muted">{formatYyMmDd(createDates.start)}</small>}
              </Field>
              <Field label={mn.field.due}>
                <input
                  name="due_date"
                  type="date"
                  required
                  value={createDates.due}
                  onChange={(event) => setCreateDates((current) => ({ ...current, due: event.target.value }))}
                />
                {createDates.due && <small className="muted">{formatYyMmDd(createDates.due)}</small>}
              </Field>
            </div>
            <Field label={mn.field.priority}>
              <select name="priority">
                <option value="medium">{priorityLabel.medium}</option>
                <option value="low">{priorityLabel.low}</option>
                <option value="high">{priorityLabel.high}</option>
                <option value="urgent">{priorityLabel.urgent}</option>
              </select>
            </Field>
            <Field label={mn.field.description}><textarea name="description" rows={3} /></Field>
            <Field label="Давталт">
              <select name="recurrence" defaultValue="none" disabled={employeeSelfOnly}>
                <option value="none">Байхгүй</option>
                <option value="daily">Өдөр бүр</option>
                <option value="weekly">Долоо хоног бүр</option>
                <option value="monthly">Сар бүр</option>
              </select>
            </Field>
            <Field label="Цаг"><input name="estimated_hours" type="number" min="0" step="0.5" defaultValue="4" /></Field>
            <p className="muted">Хавсралтыг үүсгэсний дараа нээлттэй картаас нэмнэ.</p>
            <button className="btn" type="submit" disabled={!selectedPeople.length}>{mn.action.save}</button>
          </form>
        </WorkspaceOverlay>
      )}
    </div>
  );
}

export function TaskDrawer({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { me, toast } = useApp();
  const t = useT();
  const [task, setTask] = useState<Task | null>(null);
  const [comment, setComment] = useState("");
  const [check, setCheck] = useState("");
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

  return (
    <div className="drawer-back" onMouseDown={onClose}>
      <aside className="drawer" onMouseDown={(event) => event.stopPropagation()} aria-label={task.title}>
        <div className="page-head">
          <h2><InlineField label={t("field.name")} value={task.title} enabled={canRename}
            save={(value, previous) => editField("title", value, previous)} onError={(error) => catchError(error, toast)} /></h2>
          <button className="btn ghost" onClick={onClose} aria-label="Хаах">×</button>
        </div>
        <p className="muted">{task.project.brand} · {task.project.name}</p>
        <div className="toolbar">
          <Status value={task.status} />
          <InlineField label={mn.field.priority} value={task.priority} enabled={canRename}
            options={Object.entries(priorityLabel).map(([value, label]) => ({ value, label }))}
            save={(value, previous) => editField("priority", value, previous)}
            onError={(error) => catchError(error, toast)}>{priorityLabel[task.priority]}</InlineField>
          <InlineField type="date" label={mn.field.start} value={task.start_date || ""}
            enabled={canUpdateSchedule(me) || Boolean(me && (task.assignee.id === me.id || collaborators.some((row) => row.id === me.id)))}
            save={(value, previous) => editDate("start", value, previous)} onError={(error) => catchError(error, toast)} />
          <InlineField type="date" label={mn.field.due} value={task.due_date || ""}
            enabled={canUpdateSchedule(me) || Boolean(me && (task.assignee.id === me.id || collaborators.some((row) => row.id === me.id)))}
            save={(value, previous) => editDate("due", value, previous)} onError={(error) => catchError(error, toast)} />
          {task.overdue && <span className="overdue-flag" style={{ color: "#DC2626" }}>Хоцорсон</span>}
          {canAssignTasks(me) && me?.role !== "employee" && !task.archived && (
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
          )}
        </div>
        {(task.description || task.can_edit) && <div><InlineField type="textarea" label={mn.field.description}
          value={task.description || ""} enabled={task.can_edit} save={(value, previous) => editField("description", value, previous)}
          onError={(error) => catchError(error, toast)}>{task.description || mn.field.description}</InlineField></div>}
        {task.revisionReason && <p><strong>{t("field.reason")}</strong> · {task.revisionReason}</p>}
        {canAssignTasks(me) && members.length > 0 ? (
          <Field label={mn.field.assignee}>
            <select
              value={task.assignee.id}
              onChange={(event) => {
                const next = event.target.value;
                if (!next || next === task.assignee.id) return;
                reassignTask(task.id, next)
                  .then(async () => {
                    toast(mn.toast.saved);
                    await load();
                  })
                  .catch((error) => catchError(error, toast));
              }}
            >
              {members.map((person) => (
                <option key={person.id} value={person.id}>{person.name}</option>
              ))}
            </select>
          </Field>
        ) : (
          <p>{task.assignee.name}</p>
        )}
        {task.requires_deliverable && <p className="muted">Илгээх материал заавал.</p>}
        {collaborators.length > 0 && (
          <p className="muted">Хамтрагчид: {collaborators.map((person) => person.name).join(", ")}</p>
        )}
        {canAssignTasks(me) && members.length > 0 && (
          <details>
            <summary>Хамтрагчид</summary>
            <div className="checks">
              {members.filter((person) => person.id !== task.assignee.id).map((person) => {
                const checked = collaborators.some((row) => row.id === person.id);
                return (
                  <label key={person.id} className="check">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={contributorBusy}
                      onChange={(event) => {
                        const current = collaborators.map((row) => row.id).filter((row) => row !== person.id);
                        void saveContributors(event.target.checked ? [...current, person.id] : current);
                      }}
                    />
                    {person.name}
                  </label>
                );
              })}
            </div>
          </details>
        )}
        {assignmentHistory.length > 0 && (
          <details>
            <summary>Оноолтын түүх</summary>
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
          </details>
        )}
        {task.checklist.map((item) => (
          <label key={item.id} className="check">
            <input type="checkbox" checked={item.is_done} onChange={async (event) => {
              try {
                await toggleChecklistItem(task.id, item.id, event.target.checked);
                load();
              } catch (error) { catchError(error, toast); }
            }} />
            {item.title}{item.required ? " *" : ""}
          </label>
        ))}
        <form className="composer" onSubmit={async (event) => {
          event.preventDefault();
          try {
            await addChecklistItem(task.id, check);
            setCheck("");
            toast(mn.toast.saved);
            load();
          } catch (error) { catchError(error, toast); }
        }}>
          <input value={check} onChange={(event) => setCheck(event.target.value)} placeholder="+" aria-label="Шалгах" />
          <button className="btn ghost" type="submit">+</button>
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
          <details>
            <summary>{t("tasks.addSubtask")}</summary>
            <form onSubmit={addSubtask}>
              <Field label={t("field.name")}><input name="title" required /></Field>
              <Field label={t("field.assignee")}>
                <select name="primary_assignee_id" defaultValue={task.assignee.id} required>
                  {members.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </select>
              </Field>
              <Field label={t("field.due")}><input type="date" name="due_date" defaultValue={task.due_date} required /></Field>
              <button className="btn" disabled={addingSubtask} type="submit">{t("action.save")}</button>
            </form>
          </details>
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
              <Field label={t("tasks.addDependency")}>
                <select value="" disabled={dependencyBusy} onChange={(event) => void changeDependency(event.target.value)}>
                  <option value="">—</option>
                  {dependencyOptions.map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}
                </select>
              </Field>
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
            <details open>
              <summary>Хувилбарууд</summary>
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
            </details>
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
