import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Me } from "../api";
import { canAssignTasks, canManageRecurrence } from "../lib/authz";
import { listDirectoryPeople } from "../lib/data";
import { mn } from "../lib/mn";
import { useT } from "../lib/i18n";
import {
  listAssignmentPeople,
  normalizeIntakeTask,
  normalizeProjectIntake,
  readProjectDraft,
  saveProjectDraft,
  submitProjectIntake,
  type AssignmentPerson,
  type IntakeChecklistItem,
  type IntakeTask,
  type ProjectIntake,
} from "../lib/projectIntake";
import { formatYyMmDd } from "../lib/displayDate";
import { Field, Modal } from "../ui";
import { RecurrenceFields } from "./RecurrenceFields";

type Brand = { id: string; name: string };

const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const PRIORITY_LABELS: Record<string, string> = {
  low: "Бага", medium: "Дунд", high: "Өндөр", urgent: "Яаралтай",
};

function emptyDraft(brandId: string): ProjectIntake {
  return {
    request_id: crypto.randomUUID(), brand_id: brandId, name: "", primary_manager_id: "",
    member_ids: [], start_date: "", due_date: "", contract_amount: "", expense_budget: "", description: "",
    recurrence: { frequency: "none", interval: 1 }, tasks: [],
  };
}

function emptyTask(dueDate: string): IntakeTask {
  return {
    key: crypto.randomUUID(), title: "", assignee_id: "", due_date: dueDate, parent_key: null,
    description: "", priority: "medium", start_date: null, estimated_hours: 0,
    collaborator_ids: [], checklist: [], requires_deliverable: false,
  };
}

function descendantOf(rows: IntakeTask[], candidate: string, ancestor: string): boolean {
  const visited = new Set<string>();
  let key: string | null = candidate;
  while (key && !visited.has(key)) {
    if (key === ancestor) return true;
    visited.add(key);
    key = rows.find((row) => row.key === key)?.parent_key ?? null;
  }
  return false;
}

function submissionOrder(rows: IntakeTask[]): IntakeTask[] {
  const ordered: IntakeTask[] = [];
  const seen = new Set<string>();
  function visit(parent: string | null) {
    for (const row of rows) {
      if (row.parent_key !== parent || seen.has(row.key)) continue;
      seen.add(row.key);
      ordered.push(row);
      visit(row.key);
    }
  }
  visit(null);
  if (ordered.length !== rows.length) throw new Error("Дэд ажлын дараалал буруу байна.");
  return ordered;
}

function initials(person: { name: string; avatar?: string }): string {
  return (person.avatar || person.name.trim().slice(0, 1) || "?").toUpperCase();
}

function rosterFallback(
  rows: { id: string; name: string; role?: string }[],
): AssignmentPerson[] {
  return rows.map((person) => ({
    id: person.id,
    name: person.name,
    avatar: person.name.trim().slice(0, 1).toUpperCase() || "?",
    role: person.role || "employee",
    position: "",
    is_member: false,
    open_tasks: 0,
    workload_percent: 0,
  }));
}

export function ProjectIntakeForm({ me, brands, onClose, onCreated, onError }: {
  me: Me;
  brands: Brand[];
  onClose: () => void;
  onCreated: () => void;
  onError: (error: unknown) => void;
}) {
  const owner = me.organization.id + ":" + me.id;
  const t = useT();
  const [draft, setDraft] = useState<ProjectIntake | null>(null);
  const [people, setPeople] = useState<AssignmentPerson[]>([]);
  const [staffQuery, setStaffQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const current = useRef<ProjectIntake | null>(null);
  const revision = useRef(0);
  const saved = useRef("");
  const queue = useRef(Promise.resolve());
  const submitLock = useRef(false);
  const mounted = useRef(false);
  const errorHandler = useRef(onError);
  errorHandler.current = onError;

  async function reload() {
    const record = await readProjectDraft();
    if (!mounted.current) return;
    revision.current = record?.version ?? 0;
    current.current = record?.payload
      ? normalizeProjectIntake(record.payload)
      : emptyDraft(brands[0]?.id ?? "");
    saved.current = JSON.stringify(current.current);
    setDraft(current.current);
    setProblem("");
  }

  function flush() {
    const pending = queue.current.catch(() => undefined).then(async () => {
      const next = current.current;
      const snapshot = JSON.stringify(next);
      if (!next || snapshot === saved.current) return;
      if (mounted.current) setSaving(true);
      try {
        revision.current = await saveProjectDraft(next, revision.current);
        saved.current = snapshot;
        if (mounted.current) setProblem("");
      } catch (error) {
        if (mounted.current) setProblem(error instanceof Error ? error.message : String(error));
        throw error;
      } finally {
        if (mounted.current) setSaving(false);
      }
    });
    queue.current = pending;
    return pending;
  }

  useEffect(() => {
    mounted.current = true;
    void reload().catch((error) => {
      if (mounted.current) setProblem(error instanceof Error ? error.message : String(error));
    });
    return () => {
      mounted.current = false;
      if (!submitLock.current) void flush().catch(() => undefined);
    };
  }, [owner]);

  useEffect(() => {
    if (!draft || submitLock.current) return;
    const timer = window.setTimeout(() => void flush().catch(() => undefined), 450);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    setPeople([]);
    if (!draft?.brand_id) return;
    let cancelled = false;
    listAssignmentPeople({ brandId: draft.brand_id })
      .then(async (roster) => {
        // The Django fallback has no assignment roster; keep the intake usable.
        if (!roster.length) roster = rosterFallback(await listDirectoryPeople({ brandId: draft.brand_id }));
        if (!cancelled) setPeople(roster);
      })
      .catch(async () => {
        try {
          const roster = rosterFallback(await listDirectoryPeople({ brandId: draft.brand_id }));
          if (!cancelled) setPeople(roster);
        } catch (error) {
          if (!cancelled) errorHandler.current(error);
        }
      });
    return () => { cancelled = true; };
  }, [draft?.brand_id]);

  function edit(values: Partial<ProjectIntake>) {
    if (!current.current || submitLock.current) return;
    current.current = { ...current.current, ...values };
    setDraft(current.current);
  }

  function changeTask(key: string, values: Partial<IntakeTask>) {
    if (!current.current) return;
    const rows = current.current.tasks.map((row) => row.key === key ? { ...row, ...values } : row);
    const changed = rows.find((row) => row.key === key);
    // Assignees and collaborators are project members by definition; the RPC
    // expands member_ids too, but keeping the draft in sync keeps the preview honest.
    const extra = changed ? [changed.assignee_id, ...(changed.collaborator_ids || [])].filter(Boolean) : [];
    edit({
      tasks: rows,
      member_ids: Array.from(new Set([...(current.current.member_ids || []), ...extra])),
    });
  }

  function appendTask(unassigned = false) {
    if (!current.current || current.current.tasks.length >= 100) return;
    const row = emptyTask(current.current.due_date);
    if (unassigned) row.assignee_id = "";
    edit({ tasks: [...current.current.tasks, row] });
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(
      '[data-intake-task="' + row.key + '"] input'
    )?.focus());
  }

  function duplicateTask(key: string) {
    if (!current.current || current.current.tasks.length >= 100) return;
    const source = current.current.tasks.find((row) => row.key === key);
    if (!source) return;
    const copy = {
      ...normalizeIntakeTask(source),
      key: crypto.randomUUID(),
      title: source.title ? `${source.title} (хуулбар)` : "",
    };
    const index = current.current.tasks.findIndex((row) => row.key === key);
    const rows = [...current.current.tasks];
    rows.splice(index + 1, 0, copy);
    edit({ tasks: rows });
  }

  function bulkAssign(assigneeId: string) {
    if (!current.current || !assigneeId) return;
    edit({
      tasks: current.current.tasks.map((row) => row.assignee_id
        ? row
        : {
            ...row,
            assignee_id: assigneeId,
            collaborator_ids: (row.collaborator_ids || []).filter((id) => id !== assigneeId),
          }),
      member_ids: Array.from(new Set([...(current.current.member_ids || []), assigneeId])),
    });
  }

  function reorder(source: string, before: string) {
    const rows = [...(current.current?.tasks ?? [])];
    const from = rows.findIndex((row) => row.key === source);
    const to = rows.findIndex((row) => row.key === before);
    if (from < 0 || to < 0 || from === to) return;
    const [row] = rows.splice(from, 1);
    rows.splice(to, 0, row);
    edit({ tasks: rows });
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current || !current.current) return;
    submitLock.current = true;
    setSubmitting(true);
    try {
      const next = current.current;
      const submission = { ...next, primary_manager_id: next.primary_manager_id || managerId, tasks: submissionOrder(next.tasks) };
      if (!/^\d+(\.\d{1,2})?$/.test(submission.expense_budget.trim())) {
        throw new Error("Санал болгосон зардлыг MNT-ээр оруулна уу.");
      }
      await flush();
      await submitProjectIntake(submission, revision.current);
      saved.current = JSON.stringify(next);
      onCreated();
    } catch (error) {
      errorHandler.current(error);
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  async function close() {
    if (submitLock.current) return;
    try { await flush(); onClose(); } catch (error) { errorHandler.current(error); }
  }

  const managerId = people.some((person) => person.id === draft?.primary_manager_id)
    ? draft?.primary_manager_id || ""
    : people.find((person) => person.id === me.id)?.id || people[0]?.id || "";
  const employees = people.filter((person) => person.role === "employee");
  const query = staffQuery.trim().toLocaleLowerCase();
  const matchesQuery = (person: AssignmentPerson) => !query
    || person.name.toLocaleLowerCase().includes(query)
    || person.position.toLocaleLowerCase().includes(query);
  const filteredPeople = people.filter(matchesQuery);
  const filteredEmployees = employees.filter(matchesQuery);

  function employeeOptions(selectedId: string): AssignmentPerson[] {
    const options = filteredEmployees;
    if (!selectedId || options.some((person) => person.id === selectedId)) return options;
    const selected = employees.find((person) => person.id === selectedId);
    return selected ? [selected, ...options] : options;
  }

  const tasks = draft?.tasks ?? [];
  const assignedRows = tasks.filter((row) => row.assignee_id);
  const unassignedRows = tasks.filter((row) => !row.assignee_id);
  const taskIndex = (row: IntakeTask) => tasks.findIndex((item) => item.key === row.key);
  const draftLoads = employees.map((person) => {
    const owned = tasks.filter((row) => row.assignee_id === person.id);
    const collaborating = tasks.filter((row) => (row.collaborator_ids || []).includes(person.id) && row.assignee_id !== person.id);
    return {
      person,
      own: owned.length,
      collaborating: collaborating.length,
      hours: owned.reduce((total, row) => total + (Number(row.estimated_hours) || 0), 0),
    };
  }).filter((load) => load.own || load.collaborating);
  const assignedCount = tasks.filter((row) => row.assignee_id).length;
  const totalHours = tasks.reduce((total, row) => total + (Number(row.estimated_hours) || 0), 0);

  function updateChecklist(row: IntakeTask, items: IntakeChecklistItem[]) {
    changeTask(row.key, { checklist: items });
  }

  function taskRow(row: IntakeTask) {
    const index = taskIndex(row);
    const collaborators = row.collaborator_ids || [];
    const checklist = row.checklist || [];
    return (
      <div key={row.key} className="project-intake-task" data-intake-task={row.key}
        onDragOver={(event) => { if (dragging && dragging !== row.key) event.preventDefault(); }}
        onDrop={(event) => {
          event.preventDefault();
          if (!dragging || dragging === row.key) return;
          if (event.shiftKey && !descendantOf(tasks, row.key, dragging)) changeTask(dragging, { parent_key: row.key });
          else if (!event.shiftKey) reorder(dragging, row.key);
          setDragging(null);
        }}>
        <div className="toolbar">
          <span draggable title={t("projects.reorderTask")}
            onDragStart={(event) => { event.dataTransfer.setData("text/plain", row.key); setDragging(row.key); }}
            onDragEnd={() => setDragging(null)}>⋮⋮</span>
          <button type="button" className="btn ghost" aria-label={t("projects.moveUp")} disabled={!index} onClick={() => reorder(row.key, tasks[index - 1].key)}>↑</button>
          <button type="button" className="btn ghost" aria-label={t("projects.moveDown")} disabled={index === tasks.length - 1} onClick={() => reorder(row.key, tasks[index + 1].key)}>↓</button>
          {!row.assignee_id && <span className="muted">Оноогдоогүй</span>}
          <button type="button" className="btn ghost" aria-label="Хуулах" onClick={() => duplicateTask(row.key)}>⧉</button>
          <button type="button" className="btn ghost" aria-label={t("projects.removeTaskRow")} onClick={() => edit({
            tasks: tasks.filter((item) => item.key !== row.key).map((item) => item.parent_key === row.key ? { ...item, parent_key: row.parent_key } : item),
          })}>×</button>
        </div>
        <Field label={mn.field.title}><input required value={row.title}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); appendTask(); } }}
          onChange={(event) => changeTask(row.key, { title: event.target.value })} /></Field>
        <Field label={mn.field.assignee}>
          <select required value={row.assignee_id} onChange={(event) => {
            const assignee = event.target.value;
            changeTask(row.key, {
              assignee_id: assignee,
              collaborator_ids: collaborators.filter((id) => id !== assignee),
            });
          }}>
            <option value="">—</option>
            {employeeOptions(row.assignee_id).map((person) => <option key={person.id} value={person.id}>
              {initials(person)} · {person.name}{person.position ? " — " + person.position : ""} · {person.open_tasks} нээлттэй · {person.workload_percent}%
            </option>)}
          </select>
        </Field>
        <Field label={mn.field.due}><input type="date" required min={draft?.start_date || undefined} max={draft?.due_date || undefined}
          value={row.due_date} onChange={(event) => changeTask(row.key, { due_date: event.target.value })} /></Field>
        <Field label={t("projects.parentTask")}>
          <select value={row.parent_key ?? ""} onChange={(event) => changeTask(row.key, { parent_key: event.target.value || null })}>
            <option value="">—</option>
            {tasks.filter((item) => item.title && !descendantOf(tasks, item.key, row.key)).map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
          </select>
        </Field>
        <details>
          <summary>Ажлын дэлгэрэнгүй ({collaborators.length} хамтрагч · {checklist.length} шалгах зүйл)</summary>
          <div className="project-intake-task">
            <Field label="Тайлбар"><textarea maxLength={4000} value={row.description || ""}
              onChange={(event) => changeTask(row.key, { description: event.target.value })} /></Field>
            <div className="toolbar">
              <Field label="Чухал ач холбогдол">
                <select value={row.priority || "medium"} onChange={(event) => changeTask(row.key, { priority: event.target.value })}>
                  {PRIORITIES.map((value) => <option key={value} value={value}>{PRIORITY_LABELS[value]}</option>)}
                </select>
              </Field>
              <Field label="Эхлэх"><input type="date" min={draft?.start_date || undefined} max={row.due_date || draft?.due_date || undefined}
                value={row.start_date || ""} onChange={(event) => changeTask(row.key, { start_date: event.target.value || null })} /></Field>
              <Field label="Тооцоолсон цаг"><input type="number" min="0" step="0.5" value={row.estimated_hours ?? 0}
                onChange={(event) => changeTask(row.key, { estimated_hours: Number(event.target.value) || 0 })} /></Field>
            </div>
            <label className="mementos-check"><input type="checkbox" checked={Boolean(row.requires_deliverable)}
              onChange={(event) => changeTask(row.key, { requires_deliverable: event.target.checked })} />
              Илгээх материал заавал</label>
            <Field label={"Хамтрагчид (" + collaborators.length + ")"}>
              <div className="checks">
                {filteredEmployees.filter((person) => person.id !== row.assignee_id).map((person) => (
                  <label key={person.id}>
                    <input type="checkbox" checked={collaborators.includes(person.id)} onChange={(event) => changeTask(row.key, {
                      collaborator_ids: event.target.checked
                        ? [...collaborators, person.id]
                        : collaborators.filter((id) => id !== person.id),
                    })} /> {initials(person)} · {person.name}{person.position ? " — " + person.position : ""} · {person.workload_percent}%
                  </label>
                ))}
                {!filteredEmployees.length && <small className="muted">Ажилтан олдсонгүй.</small>}
              </div>
            </Field>
            <Field label={"Шалгах хуудас (" + checklist.length + ")"}>
              <div className="checks">
                {checklist.map((item, itemIndex) => (
                  <div key={itemIndex} className="toolbar">
                    <input value={item.title} maxLength={200} placeholder="Шалгах зүйл"
                      onChange={(event) => updateChecklist(row, checklist.map((value, i) => i === itemIndex ? { ...value, title: event.target.value } : value))} />
                    <label><input type="checkbox" checked={item.required}
                      onChange={(event) => updateChecklist(row, checklist.map((value, i) => i === itemIndex ? { ...value, required: event.target.checked } : value))} /> Заавал</label>
                    <button type="button" className="btn ghost" aria-label="Устгах"
                      onClick={() => updateChecklist(row, checklist.filter((_, i) => i !== itemIndex))}>×</button>
                  </div>
                ))}
                <button type="button" className="btn ghost" disabled={checklist.length >= 50}
                  onClick={() => updateChecklist(row, [...checklist, { title: "", required: false }])}>+ Шалгах зүйл</button>
              </div>
            </Field>
          </div>
        </details>
      </div>
    );
  }

  const draftStatus = draft && !problem && (saving || JSON.stringify(draft) !== saved.current)
    ? mn.toast.loading
    : draft && revision.current > 0 && !problem
      ? t("projects.draftSaved")
      : "";

  return (
    <Modal
      title={mn.action.addProject}
      wide
      onClose={() => { void close(); }}
      footer={draft ? (
        <div className="toolbar">
          <button className="btn" type="submit" form="project-intake-form" disabled={!people.length || submitting}>
            {submitting ? mn.toast.loading : "CEO-д илгээх"}
          </button>
          <small className="muted" role="status">{draftStatus}</small>
        </div>
      ) : undefined}
    >
      {problem && <div role="alert"><span>{problem}</span>{" "}
        <button type="button" className="btn ghost" onClick={() => void reload().catch(errorHandler.current)}>{t("projects.reloadDraft")}</button>
      </div>}
      {draft && (
        <form id="project-intake-form" onSubmit={send}>
          <fieldset disabled={submitting} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: "grid", gap: 10 }}>
            <Field label={mn.field.name}><input name="name" required maxLength={200} value={draft.name} onChange={(event) => edit({ name: event.target.value })} /></Field>
            <Field label={mn.field.brand}>
              <select name="brand_id" required value={draft.brand_id} onChange={(event) => {
                if (event.target.value === draft.brand_id) return;
                edit({
                  brand_id: event.target.value, primary_manager_id: "", member_ids: [],
                  tasks: draft.tasks.map((row) => ({ ...row, assignee_id: "", collaborator_ids: [] })),
                });
              }}>
                {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.manager}>
              <select name="primary_manager_id" required value={managerId} onChange={(event) => edit({ primary_manager_id: event.target.value })}>
                {people.map((person) => <option key={person.id} value={person.id}>{person.name}{person.position ? " — " + person.position : ""}</option>)}
              </select>
            </Field>
            <Field label={mn.field.start}>
              <input name="start_date" type="date" required value={draft.start_date} onChange={(event) => edit({ start_date: event.target.value })} />
              {draft.start_date && <small className="muted">{formatYyMmDd(draft.start_date)}</small>}
            </Field>
            <Field label={mn.field.due}>
              <input name="due_date" type="date" min={draft.start_date} required value={draft.due_date} onChange={(event) => edit({ due_date: event.target.value })} />
              {draft.due_date && <small className="muted">{formatYyMmDd(draft.due_date)}</small>}
            </Field>
            <Field label={mn.label.expenseBudget}><input name="expense_budget" type="number" min="0" step="1" required value={draft.expense_budget} onChange={(event) => edit({ expense_budget: event.target.value })} /></Field>
            <Field label={mn.field.description}><textarea maxLength={4000} value={draft.description} onChange={(event) => edit({ description: event.target.value })} /></Field>
            {canManageRecurrence(me) && <RecurrenceFields formMode={false} value={draft.recurrence} onChange={(recurrence) => edit({ recurrence })} />}
            <details>
              <summary>Нэмэлт мэдээлэл</summary>
              <div className="mementos-extra-fields">
                <Field label={mn.label.members}>
                  <div className="checks">{filteredPeople.map((person) => (
                    <label key={person.id}><input type="checkbox" name="member_ids" value={person.id}
                      checked={draft.member_ids.includes(person.id)} onChange={(event) => edit({
                        member_ids: event.target.checked ? [...draft.member_ids, person.id] : draft.member_ids.filter((id) => id !== person.id),
                      })} /> {initials(person)} · {person.name}{person.position ? " — " + person.position : ""} · {person.workload_percent}%</label>
                  ))}</div>
                </Field>
                <Field label={mn.label.contract}><input type="number" min="0" value={draft.contract_amount} onChange={(event) => edit({ contract_amount: event.target.value })} /></Field>
              </div>
            </details>
            {canAssignTasks(me) && (
              <div className="project-intake-tasks">
                <div className="toolbar">
                  <strong>Ажлын оноолт</strong>
                  <input type="search" value={staffQuery} placeholder="Ажилтан хайх (нэр, албан тушаал)"
                    aria-label="Ажилтан хайх" onChange={(event) => setStaffQuery(event.target.value)} />
                  <Field label="Бөөнөөр оноох">
                    <select
                      aria-label="Оноогдоогүй ажлуудад бөөнөөр оноох"
                      value=""
                      onChange={(event) => {
                        if (event.target.value) bulkAssign(event.target.value);
                        event.target.value = "";
                      }}
                    >
                      <option value="">—</option>
                      {employees.map((person) => (
                        <option key={person.id} value={person.id}>{person.name}</option>
                      ))}
                    </select>
                  </Field>
                  <span className="muted">{assignedCount}/{tasks.length} оноосон</span>
                </div>
                {assignedRows.map(taskRow)}
                <section aria-label="Оноогдоогүй ажлууд">
                  <h3>Оноогдоогүй ажлууд ({unassignedRows.length})</h3>
                  {!unassignedRows.length && <p className="muted">Бүх ажил хариуцагчтай байна.</p>}
                  {unassignedRows.map(taskRow)}
                  <button type="button" className="btn ghost" onClick={() => appendTask(true)} disabled={tasks.length >= 100}>+ Оноогдоогүй ажил</button>
                </section>
                <button type="button" className="btn ghost" onClick={() => appendTask()} disabled={tasks.length >= 100}>+ Ажил нэмэх</button>
              </div>
            )}
            {canAssignTasks(me) && tasks.length > 0 && (
              <details open>
                <summary>Оноолт ба ачааллын хураангуй</summary>
                <div className="mementos-widget-list">
                  {draftLoads.map((load) => (
                    <div key={load.person.id}>
                      <strong>{initials(load.person)} · {load.person.name}</strong>
                      <span>{load.own} үндсэн · {load.collaborating} хамтрагч · {load.hours}ц · одоо {load.person.workload_percent}%</span>
                    </div>
                  ))}
                  <div>
                    <strong>Оноогдоогүй</strong>
                    <span>{unassignedRows.length} ажил</span>
                  </div>
                  <div>
                    <strong>Нийт</strong>
                    <span>{tasks.length} ажил · {totalHours}ц</span>
                  </div>
                </div>
              </details>
            )}
          </fieldset>
        </form>
      )}
    </Modal>
  );
}
