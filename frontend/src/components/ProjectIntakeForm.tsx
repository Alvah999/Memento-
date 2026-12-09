import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Me } from "../api";
import { canAssignTasks, canManageRecurrence } from "../lib/authz";
import { listDirectoryPeople } from "../lib/data";
import { mn } from "../lib/mn";
import { useT } from "../lib/i18n";
import { readProjectDraft, saveProjectDraft, submitProjectIntake, type IntakeTask, type ProjectIntake } from "../lib/projectIntake";
import { Field, Modal } from "../ui";
import { RecurrenceFields } from "./RecurrenceFields";

type Brand = { id: string; name: string };
type Person = { id: string; name: string; role?: string };

function emptyDraft(brandId: string): ProjectIntake {
  return {
    request_id: crypto.randomUUID(), brand_id: brandId, name: "", primary_manager_id: "",
    member_ids: [], start_date: "", due_date: "", contract_amount: "", description: "",
    recurrence: { frequency: "none", interval: 1 }, tasks: [],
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
  const [people, setPeople] = useState<Person[]>([]);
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
    current.current = record?.payload ?? emptyDraft(brands[0]?.id ?? "");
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
    listDirectoryPeople({ brandId: draft.brand_id }).then((roster) => {
      if (!cancelled) setPeople(roster);
    }).catch((error) => {
      if (!cancelled) errorHandler.current(error);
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
    edit({ tasks: current.current.tasks.map((row) => row.key === key ? { ...row, ...values } : row) });
  }

  function appendTask() {
    if (!current.current || current.current.tasks.length >= 100) return;
    const key = crypto.randomUUID();
    edit({ tasks: [...current.current.tasks, {
      key, title: "", assignee_id: "", due_date: current.current.due_date, parent_key: null,
    }] });
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(
      '[data-intake-task="' + key + '"] input'
    )?.focus());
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

  return (
    <Modal title={mn.action.addProject} onClose={() => { void close(); }}>
      {problem && <div role="alert"><span>{problem}</span>{" "}
        <button type="button" className="btn ghost" onClick={() => void reload().catch(errorHandler.current)}>{t("projects.reloadDraft")}</button>
      </div>}
      {draft && (
        <form onSubmit={send}>
          <fieldset disabled={submitting} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: "grid", gap: 10 }}>
            <Field label={mn.field.name}><input name="name" required maxLength={200} value={draft.name} onChange={(event) => edit({ name: event.target.value })} /></Field>
            <Field label={mn.field.brand}>
              <select name="brand_id" required value={draft.brand_id} onChange={(event) => {
                if (event.target.value === draft.brand_id) return;
                edit({
                  brand_id: event.target.value, primary_manager_id: "", member_ids: [],
                  tasks: draft.tasks.map((row) => ({ ...row, assignee_id: "" })),
                });
              }}>
                {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.manager}>
              <select name="primary_manager_id" required value={managerId} onChange={(event) => edit({ primary_manager_id: event.target.value })}>
                {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </Field>
            <Field label={mn.field.start}><input name="start_date" type="date" required value={draft.start_date} onChange={(event) => edit({ start_date: event.target.value })} /></Field>
            <Field label={mn.field.due}><input name="due_date" type="date" min={draft.start_date} required value={draft.due_date} onChange={(event) => edit({ due_date: event.target.value })} /></Field>
            {canManageRecurrence(me) && <RecurrenceFields formMode={false} value={draft.recurrence} onChange={(recurrence) => edit({ recurrence })} />}
            <details>
              <summary>Нэмэлт мэдээлэл</summary>
              <div className="mementos-extra-fields">
                <Field label={mn.label.members}>
                  <div className="checks">{people.map((person) => (
                    <label key={person.id}><input type="checkbox" name="member_ids" value={person.id}
                      checked={draft.member_ids.includes(person.id)} onChange={(event) => edit({
                        member_ids: event.target.checked ? [...draft.member_ids, person.id] : draft.member_ids.filter((id) => id !== person.id),
                      })} /> {person.name}</label>
                  ))}</div>
                </Field>
                <Field label={mn.label.contract}><input type="number" min="0" value={draft.contract_amount} onChange={(event) => edit({ contract_amount: event.target.value })} /></Field>
                <Field label={mn.field.description}><textarea maxLength={4000} value={draft.description} onChange={(event) => edit({ description: event.target.value })} /></Field>
              </div>
            </details>
            {canAssignTasks(me) && (
              <div className="project-intake-tasks">
                {draft.tasks.map((row, index) => (
                  <div key={row.key} className="project-intake-task"
                    data-intake-task={row.key}
                    onDragOver={(event) => { if (dragging && dragging !== row.key) event.preventDefault(); }}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (!dragging || dragging === row.key) return;
                      if (event.shiftKey && !descendantOf(draft.tasks, row.key, dragging)) changeTask(dragging, { parent_key: row.key });
                      else if (!event.shiftKey) reorder(dragging, row.key);
                      setDragging(null);
                    }}>
                    <div className="toolbar">
                      <span draggable title={t("projects.reorderTask")}
                        onDragStart={(event) => { event.dataTransfer.setData("text/plain", row.key); setDragging(row.key); }}
                        onDragEnd={() => setDragging(null)}>⋮⋮</span>
                      <button type="button" className="btn ghost" aria-label={t("projects.moveUp")} disabled={!index} onClick={() => reorder(row.key, draft.tasks[index - 1].key)}>↑</button>
                      <button type="button" className="btn ghost" aria-label={t("projects.moveDown")} disabled={index === draft.tasks.length - 1} onClick={() => reorder(row.key, draft.tasks[index + 1].key)}>↓</button>
                      <button type="button" className="btn ghost" aria-label={t("projects.removeTaskRow")} onClick={() => edit({
                        tasks: draft.tasks.filter((item) => item.key !== row.key).map((item) => item.parent_key === row.key ? { ...item, parent_key: row.parent_key } : item),
                      })}>×</button>
                    </div>
                    <Field label={mn.field.title}><input required value={row.title}
                      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); appendTask(); } }}
                      onChange={(event) => changeTask(row.key, { title: event.target.value })} /></Field>
                    <Field label={mn.field.assignee}>
                      <select required value={row.assignee_id} onChange={(event) => changeTask(row.key, { assignee_id: event.target.value })}>
                        <option value="">—</option>
                        {employees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                      </select>
                    </Field>
                    <Field label={mn.field.due}><input type="date" required min={draft.start_date} max={draft.due_date} value={row.due_date} onChange={(event) => changeTask(row.key, { due_date: event.target.value })} /></Field>
                    <Field label={t("projects.parentTask")}>
                      <select value={row.parent_key ?? ""} onChange={(event) => changeTask(row.key, { parent_key: event.target.value || null })}>
                        <option value="">—</option>
                        {draft.tasks.filter((item) => item.title && !descendantOf(draft.tasks, item.key, row.key)).map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
                      </select>
                    </Field>
                  </div>
                ))}
                <button type="button" className="btn ghost" onClick={appendTask} disabled={draft.tasks.length >= 100}>{mn.action.addTask}</button>
              </div>
            )}
            <div className="toolbar">
              <button className="btn" type="submit" disabled={!people.length}>{mn.action.save}</button>
              <small className="muted" role="status">{!problem && (saving || JSON.stringify(draft) !== saved.current)
                ? mn.toast.loading : revision.current > 0 && !problem ? t("projects.draftSaved") : ""}</small>
            </div>
          </fieldset>
        </form>
      )}
    </Modal>
  );
}
