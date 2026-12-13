import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Me } from "../api";
import { canAssignTasks, canManageRecurrence } from "../lib/authz";
import { listDirectoryPeople } from "../lib/data";
import { mn } from "../lib/mn";
import { useLocale, useT } from "../lib/i18n";
import {
  listAssignmentPeople,
  normalizeIntakeTask,
  normalizeProjectIntake,
  readProjectDraft,
  resetProjectDraft,
  saveProjectDraft,
  submitProjectIntake,
  type AssignmentPerson,
  type IntakeChecklistItem,
  type IntakeTask,
  type ProjectIntake,
} from "../lib/projectIntake";
import { Field, Modal } from "../ui";
import { RecurrenceFields } from "./RecurrenceFields";
import { ProjectComposerView } from "./ProjectComposerView";
import "./work-document.css";

type Brand = { id: string; name: string };

const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const PRIORITY_LABELS: Record<string, string> = {
  low: "Бага", medium: "Дунд", high: "Өндөр", urgent: "Яаралтай",
};
const MANAGER_ROLES = new Set(["manager", "ceo", "super_admin"]);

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

function focusTaskTitle(key: string) {
  requestAnimationFrame(() => {
    document.querySelector<HTMLInputElement>(`[data-intake-task="${key}"] .pc-task-title`)?.focus();
  });
}

export function ProjectIntakeForm({ me, brands, onClose, onCreated, onError, freshStart = true }: {
  me: Me;
  brands: Brand[];
  onClose: () => void;
  onCreated: () => void;
  onError: (error: unknown) => void;
  /** When true (default), replace a dirty autosaved draft so a new campaign starts clean. */
  freshStart?: boolean;
}) {
  const owner = me.organization.id + ":" + me.id;
  const t = useT();
  const { locale } = useLocale();
  const [draft, setDraft] = useState<ProjectIntake | null>(null);
  const [people, setPeople] = useState<AssignmentPerson[]>([]);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState("");
  const current = useRef<ProjectIntake | null>(null);
  const revision = useRef(0);
  const saved = useRef("");
  const queue = useRef(Promise.resolve());
  const submitLock = useRef(false);
  const mounted = useRef(false);
  const boot = useRef(0);
  const errorHandler = useRef(onError);
  errorHandler.current = onError;

  async function reload(ticket: number) {
    const record = await readProjectDraft();
    if (!mounted.current || ticket !== boot.current) return;
    revision.current = record?.version ?? 0;
    const brandId = brands[0]?.id ?? "";
    if (freshStart) {
      const reset = await resetProjectDraft(brandId, revision.current);
      if (!mounted.current || ticket !== boot.current) return;
      revision.current = reset.version;
      current.current = reset.payload;
      saved.current = JSON.stringify(reset.payload);
      setDraft(reset.payload);
      setProblem("");
      return;
    }
    current.current = record?.payload
      ? normalizeProjectIntake(record.payload)
      : emptyDraft(brandId);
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
    const ticket = ++boot.current;
    void reload(ticket).catch((error) => {
      if (mounted.current && ticket === boot.current) {
        setProblem(error instanceof Error ? error.message : String(error));
      }
    });
    return () => {
      mounted.current = false;
      boot.current += 1;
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
    const extra = changed ? [changed.assignee_id, ...(changed.collaborator_ids || [])].filter(Boolean) : [];
    edit({
      tasks: rows,
      member_ids: Array.from(new Set([...(current.current.member_ids || []), ...extra])),
    });
  }

  function appendTask() {
    if (!current.current || current.current.tasks.length >= 100) return;
    const rows = current.current.tasks;
    const last = rows[rows.length - 1];
    if (last && !last.title.trim()) {
      focusTaskTitle(last.key);
      return;
    }
    const row = emptyTask(current.current.due_date);
    edit({ tasks: [...rows, row] });
    focusTaskTitle(row.key);
  }

  function duplicateTask(key: string) {
    if (!current.current || current.current.tasks.length >= 100) return;
    const source = current.current.tasks.find((row) => row.key === key);
    if (!source) return;
    const copy = {
      ...normalizeIntakeTask(source),
      key: crypto.randomUUID(),
      title: source.title ? `${source.title} (хуулбар)` : "",
      checklist: (source.checklist || []).map((item) => ({ ...item })),
      parent_key: source.parent_key,
    };
    const index = current.current.tasks.findIndex((row) => row.key === key);
    const rows = [...current.current.tasks];
    rows.splice(index + 1, 0, copy);
    edit({ tasks: rows });
    focusTaskTitle(copy.key);
  }

  function removeTask(key: string) {
    if (!current.current) return;
    const rows = current.current.tasks;
    const removed = rows.find((row) => row.key === key);
    edit({
      tasks: rows
        .filter((item) => item.key !== key)
        .map((item) => item.parent_key === key ? { ...item, parent_key: removed?.parent_key ?? null } : item),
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

  function onBrandChange(id: string) {
    if (!draft || id === draft.brand_id) return;
    const hasAssignments = draft.member_ids.length > 0
      || draft.tasks.some((row) => row.assignee_id || (row.collaborator_ids || []).length);
    if (hasAssignments) {
      const ok = window.confirm(
        locale === "en"
          ? "Changing brand clears selected assignees. Continue?"
          : "Брэнд солих үед оноолтууд цэвэрлэгдэнэ. Үргэлжлүүлэх үү?",
      );
      if (!ok) return;
    }
    edit({
      brand_id: id, primary_manager_id: "", member_ids: [],
      tasks: draft.tasks.map((row) => ({ ...row, assignee_id: "", collaborator_ids: [] })),
    });
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current || !current.current) return;
    submitLock.current = true;
    setSubmitting(true);
    try {
      const next = current.current;
      const kept = next.tasks.filter((row) => row.title.trim());
      const keys = new Set(kept.map((row) => row.key));
      const tasks = submissionOrder(kept.map((row) => (
        row.parent_key && keys.has(row.parent_key) ? row : { ...row, parent_key: null }
      )));
      const submission = { ...next, primary_manager_id: next.primary_manager_id || managerId, tasks };
      if (!/^\d+(\.\d{1,2})?$/.test(submission.expense_budget.trim())) {
        throw new Error("Санал болгосон зардлыг MNT-ээр оруулна уу.");
      }
      await flush();
      await submitProjectIntake(submission, revision.current);
      saved.current = JSON.stringify(next);
      onCreated();
    } catch (error) {
      errorHandler.current(error);
      if (mounted.current) setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  async function close() {
    if (submitLock.current) return;
    try { await flush(); onClose(); } catch (error) { errorHandler.current(error); }
  }

  const managers = people.filter((person) => MANAGER_ROLES.has(person.role));
  const managerId = managers.some((person) => person.id === draft?.primary_manager_id)
    ? draft?.primary_manager_id || ""
    : managers.find((person) => person.id === me.id)?.id || managers[0]?.id || "";
  const employees = people.filter((person) => person.role === "employee");
  const assignRoster = employees.length ? employees : people.filter((person) => !MANAGER_ROLES.has(person.role) || person.role === "employee");

  const dirty = Boolean(draft && JSON.stringify(draft) !== saved.current);
  const saveState = problem
    ? "error" as const
    : saving
      ? "saving" as const
      : !dirty && revision.current > 0
        ? "saved" as const
        : "idle" as const;

  function updateChecklist(row: IntakeTask, items: IntakeChecklistItem[]) {
    changeTask(row.key, { checklist: items });
  }

  function renderDetails(row: IntakeTask): ReactNode {
    const checklist = row.checklist || [];
    return (
      <div className="project-intake-task" style={{ borderTop: 0, paddingBlock: 0 }}>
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
        <Field label={t("projects.parentTask")}>
          <select value={row.parent_key ?? ""} onChange={(event) => changeTask(row.key, { parent_key: event.target.value || null })}>
            <option value="">—</option>
            {(draft?.tasks || []).filter((item) => item.title && item.key !== row.key && !descendantOf(draft?.tasks || [], item.key, row.key)).map((item) => (
              <option key={item.key} value={item.key}>{item.title}</option>
            ))}
          </select>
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
    );
  }

  const extraFields = draft ? (
    <div className="mementos-extra-fields">
      {canManageRecurrence(me) && (
        <RecurrenceFields formMode={false} value={draft.recurrence} onChange={(recurrence) => edit({ recurrence })} />
      )}
      <Field label={mn.label.members}>
        <div className="checks">{people.map((person) => (
          <label key={person.id}><input type="checkbox" name="member_ids" value={person.id}
            checked={draft.member_ids.includes(person.id)} onChange={(event) => edit({
              member_ids: event.target.checked ? [...draft.member_ids, person.id] : draft.member_ids.filter((id) => id !== person.id),
            })} /> {person.name}{person.position ? " — " + person.position : ""} · {person.workload_percent}%</label>
        ))}</div>
      </Field>
      <Field label={mn.label.contract}><input type="number" min="0" value={draft.contract_amount} onChange={(event) => edit({ contract_amount: event.target.value })} /></Field>
    </div>
  ) : null;

  return (
    <Modal title={mn.action.addProject} wide onClose={() => { void close(); }}>
      {!draft && <p className="muted" role="status">{mn.toast.loading}</p>}
      {draft && (
        <ProjectComposerView
          draft={draft}
          brands={brands}
          people={assignRoster}
          managers={managers}
          managerId={managerId}
          edit={edit}
          onBrandChange={onBrandChange}
          onChange={changeTask}
          onAdd={appendTask}
          onRemove={removeTask}
          onDuplicate={duplicateTask}
          onReorder={reorder}
          onSubmit={send}
          canAssign={canAssignTasks(me)}
          submitting={submitting}
          saveState={saveState}
          error={problem || undefined}
          onRetry={() => { void flush().catch(() => undefined); }}
          renderDetails={renderDetails}
          extraFields={extraFields}
          locale={locale === "en" ? "en" : "mn"}
        />
      )}
    </Modal>
  );
}
