import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type FormEvent, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Folder, CircleCheck, CalendarDays, ChevronDown, Copy, GripVertical, Plus, Search, Users, X } from "lucide-react";
import type { AssignmentPerson, IntakeTask, ProjectIntake } from "../lib/projectIntake";
import "./project-composer.css";

type Person = Pick<AssignmentPerson, "id" | "name" | "avatar"> & { position?: string };
type Locale = "mn" | "en";
const words = {
  mn: { name:"Төслийн нэр", brand:"Брэнд", manager:"Менежер", start:"Эхлэх", due:"Дуусах", budget:"Зардлын төсөв", description:"Тайлбар", tasks:"Ажлууд", task:"Ажлын нэр", employees:"Ажилтнууд", assign:"Оноох", search:"Ажилтан хайх", none:"Ажилтан олдсонгүй", add:"Ажил нэмэх", selected:"сонгосон", bulk:"Сонгосон ажилд оноох", primary:"Үндсэн хариуцагч", remove:"Устгах", duplicate:"Хувилах", up:"Дээш", down:"Доош", more:"Дэлгэрэнгүй", optional:"Нэмэлт мэдээлэл", submit:"Батлуулахаар илгээх", saving:"Хадгалж байна…", saved:"Ноорог хадгалагдсан", idle:"Ноорог", error:"Хадгалж чадсангүй", retry:"Дахин оролдох", submitting:"Илгээж байна…", date:"Огноо сонгох", clear:"Цэвэрлэх", unassigned:"Оноогдоогүй", close:"Хаах" },
  en: { name:"Project name", brand:"Brand", manager:"Manager", start:"Start", due:"Deadline", budget:"Expense budget", description:"Description", tasks:"Tasks", task:"Task name", employees:"Employees", assign:"Assign", search:"Find an employee", none:"No employees found", add:"Add task", selected:"selected", bulk:"Assign to selected tasks", primary:"Primary assignee", remove:"Remove", duplicate:"Duplicate", up:"Move up", down:"Move down", more:"Details", optional:"Additional details", submit:"Submit for approval", saving:"Saving…", saved:"Draft saved", idle:"Draft", error:"Could not save", retry:"Retry", submitting:"Submitting…", date:"Choose date", clear:"Clear", unassigned:"Unassigned", close:"Close" }
} as const;
type SaveState = "idle" | "saving" | "saved" | "error";

export function selectedPeople(task: IntakeTask): string[] {
  return Array.from(new Set([task.assignee_id, ...(task.collaborator_ids ?? [])].filter(Boolean)));
}
export function assignmentPatch(task: IntakeTask, ids: string[]): Partial<IntakeTask> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const primary = unique.includes(task.assignee_id) ? task.assignee_id : unique[0] ?? "";
  return { assignee_id: primary, collaborator_ids: unique.filter(id => id !== primary) };
}
const initials = (p: Person) => (p.name.trim().split(/\s+/).map(n => n[0]).slice(0,2).join("") || "?").toUpperCase();

export function AssigneePicker({ people, value, onChange, disabled = false, locale = "mn", label, compact = false }: {
  people: Person[]; value: string[]; onChange: (ids: string[]) => void;
  disabled?: boolean; locale?: Locale; label?: string; compact?: boolean;
}) {
  const l = words[locale];
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState({ top: 0, left: 0, width: 280, maxHeight: 320 });
  const selected = [...new Set(value)];
  const map = new Map(people.map(p => [p.id, p]));
  const q = query.trim().toLocaleLowerCase();
  const filtered = people.filter(p => `${p.name} ${p.position ?? ""}`.toLocaleLowerCase().includes(q));

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 24);
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const maxHeight = Math.max(120, Math.min(340, Math.max(below, above)));
      const top = below >= maxHeight || below >= above ? rect.bottom + 6 : Math.max(8, rect.top - maxHeight - 6);
      setPos({ top: Math.max(8, Math.min(top, window.innerHeight - maxHeight - 8)), left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), width, maxHeight });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    search.current?.focus();
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!trigger.current?.contains(e.target as Node) && !popup.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  function close() { setOpen(false); trigger.current?.focus(); }
  return (
    <div className="pc-assignee">
      <button ref={trigger} className="pc-cell pc-assignee-trigger" type="button" disabled={disabled}
        aria-label={label || l.employees} aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => { setQuery(""); setOpen(v => !v); }}>
        {selected.length ? <>
          <span className="pc-avatars">
            {selected.slice(0,3).map(uid => <span key={uid} className="pc-avatar" title={map.get(uid)?.name || l.employees}>{map.get(uid) ? initials(map.get(uid)!) : "?"}</span>)}
          </span>
          <span className="pc-assignee-name">{compact || selected.length > 1 ? `${selected.length} ${l.selected}` : map.get(selected[0])?.name || l.employees}</span>
        </> : <><Users size={15}/><span className="pc-placeholder">{label || l.assign}</span></>}
        <ChevronDown size={13} className="pc-chevron" />
      </button>
      {open && !disabled && createPortal(
        <div ref={popup} id={id} className="pc-picker-panel" style={pos} role="group" aria-label={l.employees}
          onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } }}
          onMouseDown={e => e.stopPropagation()}>
          <div className="pc-picker-search">
            <Search size={15}/><input ref={search} value={query} placeholder={l.search} aria-label={l.search} onChange={e => setQuery(e.target.value)} />
            <button type="button" className="pc-icon" aria-label={l.close} onClick={close}><X size={16}/></button>
          </div>
          <div className="pc-picker-list">
            {filtered.map(p => <label className="pc-person" key={p.id}>
              <input type="checkbox" checked={selected.includes(p.id)} onChange={() => onChange(selected.includes(p.id) ? selected.filter(uid => uid !== p.id) : [...selected, p.id])}/>
              <span className="pc-avatar">{initials(p)}</span>
              <span className="pc-person-copy"><strong>{p.name}</strong>{p.position && <small>{p.position}</small>}</span>
            </label>)}
            {filtered.length === 0 && <div className="pc-empty">{l.none}</div>}
          </div>
        </div>, document.body)}
    </div>
  );
}

function DateCell({ value, min, max, onChange, disabled, label }: {
  value: string; min?: string; max?: string; onChange: (value: string) => void; disabled?: boolean; label: string;
}) {
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  const [draftDate, setDraftDate] = useState(value);
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  return editing && !disabled ?
    <input ref={ref} className="pc-input pc-date-input" aria-label={label} type="date" value={draftDate}
      min={min || undefined} max={max || undefined}
      onChange={e => setDraftDate(e.target.value)} onBlur={e => {
        // Prefer the input value: React state may not have flushed after a programmatic fill.
        const next = e.currentTarget.value || draftDate;
        if (!cancelled.current && e.currentTarget.validity.valid) onChange(next);
        setEditing(false);
      }}
      onKeyDown={e => {
        if (e.key === "Escape" || e.key === "Enter") {
          e.stopPropagation(); e.preventDefault();
          cancelled.current = e.key === "Escape";
          e.currentTarget.blur();
          requestAnimationFrame(() => button.current?.focus());
        }
      }}/> :
    <button ref={button} type="button" className="pc-cell pc-date" disabled={disabled} aria-label={label} onClick={() => {
      cancelled.current = false;
      setDraftDate(iso);
      setEditing(true);
      // Native picker only on touch devices — keeps desktop/CI DateCell Enter-commit path unchanged.
      if (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches) {
        requestAnimationFrame(() => {
          const input = ref.current;
          if (input && typeof input.showPicker === "function") {
            try { input.showPicker(); } catch { /* unsupported / gesture required */ }
          }
        });
      }
    }}>
      <CalendarDays size={15}/><span className={iso ? "" : "pc-placeholder"}>{iso ? iso.slice(2).replace(/-/g,".") : label}</span>
    </button>;
}

type GridProps = {
  tasks: IntakeTask[]; people: Person[]; projectStart: string; projectDue: string;
  onChange: (key: string, patch: Partial<IntakeTask>) => void;
  onAdd: () => void; onRemove: (key: string) => void;
  onDuplicate: (key: string) => void; onReorder: (source: string, before: string) => void;
  renderDetails?: (row: IntakeTask) => ReactNode;
  disabled?: boolean; locale?: Locale;
};
export function TaskAssignmentGrid({ tasks, people, projectStart, projectDue, onChange, onAdd, onRemove, onDuplicate, onReorder, renderDetails, disabled, locale = "mn" }: GridProps) {
  const l = words[locale];
  const [checked, setChecked] = useState<string[]>([]);
  const [details, setDetails] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState<string[]>([]);
  const chosen = checked.filter(key => tasks.some(t => t.key === key));
  const eligible = people.filter(p => !!p.id);
  function applyBulk() {
    if (!bulk.length || disabled) return;
    for (const row of tasks.filter(t => chosen.includes(t.key))) {
      onChange(row.key, assignmentPatch(row, [...selectedPeople(row), ...bulk]));
    }
    setBulk([]); setBulkOpen(false); setChecked([]);
  }
  function add() {
    if (disabled || tasks.length >= 100) return;
    onAdd();
  }
  return <section className="pc-task-section" aria-label={l.tasks}>
    <div className="pc-section-head">
      <div><h3>{l.tasks}</h3><small>{tasks.filter(t => selectedPeople(t).length).length}/{tasks.length} {locale === "mn" ? "оноосон" : "assigned"}</small></div>
      <button className="btn ghost pc-add" type="button" onClick={add} disabled={disabled || tasks.length >= 100}><Plus size={16}/>{l.add}</button>
    </div>
    {!!chosen.length && <div className="pc-bulk">
      <span>{chosen.length} {l.selected}</span>
      <button className="btn ghost" type="button" disabled={disabled} onClick={() => setBulkOpen(v => !v)}>{l.bulk}</button>
      {bulkOpen && <>
        <AssigneePicker people={eligible} value={bulk} onChange={setBulk} locale={locale} disabled={disabled}/>
        <button type="button" className="btn" onClick={applyBulk} disabled={disabled || !bulk.length}>{locale === "mn" ? "Оноох" : "Apply"}</button>
      </>}
      <button type="button" className="pc-icon" onClick={() => {setChecked([]);setBulkOpen(false);setBulk([]);}} aria-label={l.clear}><X size={16}/></button>
    </div>}
    <div className="pc-task-grid">
      <div className="pc-task-header">
        <span/><span>{l.task}</span><span>{l.employees}</span><span>{l.due}</span><span/>
      </div>
      {tasks.map((row, index) => <div key={row.key} className="pc-task-wrap" data-intake-task={row.key} data-dragging={drag === row.key || undefined}
        onDragOver={e => { if (drag && drag !== row.key) e.preventDefault(); }}
        onDrop={e => { e.preventDefault(); if (!disabled && drag && drag !== row.key) onReorder(drag,row.key); setDrag(null); }}>
        <div className="pc-task-row">
          <div className="pc-row-controls">
            <input type="checkbox" aria-label={`${l.selected}: ${row.title || index+1}`} checked={chosen.includes(row.key)} disabled={disabled} onChange={() => setChecked(old => old.includes(row.key) ? old.filter(k => k !== row.key) : [...old,row.key])}/>
            <button className="pc-icon pc-grip" type="button" draggable={!disabled} disabled={disabled} title={`${l.up}/${l.down}: Alt+↑/↓`}
              aria-label={`${l.up}/${l.down}`} onDragStart={e => { e.dataTransfer.setData("text/plain",row.key); e.dataTransfer.effectAllowed="move";setDrag(row.key); }}
              onDragEnd={() => setDrag(null)} onKeyDown={e => { if (!e.altKey) return; const to = e.key === "ArrowUp" ? index-1 : e.key === "ArrowDown" ? index+1 : -1; if(to >= 0 && to < tasks.length) { e.preventDefault();onReorder(row.key,tasks[to].key); } }}><GripVertical size={16}/></button>
          </div>
          <span className="op-draft-task"><CircleCheck size={15} aria-hidden="true"/><input className="pc-input pc-task-title" value={row.title} maxLength={200}
            autoComplete="off" aria-label={`${l.task} ${index+1}`} placeholder={l.task} disabled={disabled}
            onChange={e => onChange(row.key,{title:e.target.value})}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (row.title.trim()) add(); } }}/></span>
          <AssigneePicker people={eligible} value={selectedPeople(row)} onChange={ids => onChange(row.key,assignmentPatch(row,ids))}
            locale={locale} disabled={disabled} label={l.assign}/>
          <DateCell value={row.due_date || ""} min={row.start_date || projectStart} max={projectDue} label={l.due} disabled={disabled} onChange={v => onChange(row.key,{due_date:v})}/>
          <button className="pc-icon pc-more" type="button" aria-label={l.more} aria-expanded={details === row.key} onClick={() => setDetails(v => v === row.key ? null : row.key)}><ChevronDown size={17}/></button>
        </div>
        {details === row.key && <div className="pc-row-details">
          <div className="pc-row-actions">
            <button type="button" className="btn ghost" disabled={disabled || index===0} onClick={() => onReorder(row.key,tasks[index-1].key)}>↑ {l.up}</button>
            <button type="button" className="btn ghost" disabled={disabled || index===tasks.length-1} onClick={() => onReorder(row.key,tasks[index+1].key)}>↓ {l.down}</button>
            <button type="button" className="btn ghost" disabled={disabled || tasks.length>=100} onClick={() => onDuplicate(row.key)}><Copy size={14}/>{l.duplicate}</button>
            <button type="button" className="btn ghost" disabled={disabled} onClick={() => onRemove(row.key)}>{l.remove}</button>
          </div>
          {renderDetails?.(row)}
        </div>}
      </div>)}
      <button type="button" className="pc-new-row" disabled={disabled || tasks.length >= 100} onClick={add}><Plus size={16}/>{l.add}</button>
    </div>
  </section>;
}

type ComposerProps = Omit<GridProps,"tasks"|"projectStart"|"projectDue"|"disabled"> & {
  draft: ProjectIntake; brands: {id:string;name:string}[]; managers: Person[]; managerId: string;
  edit: (patch: Partial<ProjectIntake>) => void; onBrandChange: (id:string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  canAssign: boolean; submitting: boolean; saveState: SaveState; error?: string;
  onRetry?: () => void; extraFields?: ReactNode;
};
export function ProjectComposerView({ draft, brands, managers, managerId, edit, onBrandChange, onSubmit, canAssign, submitting,
  saveState, error, onRetry, extraFields, ...grid }: ComposerProps) {
  const l = words[grid.locale ?? "mn"];
  // Blank rows stay draftable; only titled tasks must be complete. Zero tasks is allowed.
  const titled = draft.tasks.filter((t) => t.title.trim());
  const invalid = !draft.name.trim() || !draft.brand_id || !managerId || !draft.start_date || !draft.due_date
    || draft.due_date < draft.start_date || !/^\d+(\.\d{1,2})?$/.test(draft.expense_budget.trim())
    || titled.some(t => !t.assignee_id || !t.due_date || t.due_date > draft.due_date || t.due_date < draft.start_date || (!!t.start_date && (t.start_date < draft.start_date || t.start_date > t.due_date)));
  return <form className="pc-compose" onSubmit={onSubmit}>
    <fieldset className="pc-body" disabled={submitting}>
      <label className="pc-name-label"><span>{l.name} *</span>
        <span className="op-draft-title"><Folder size={22} aria-hidden="true"/><input required name="name" maxLength={200} className="pc-project-name" placeholder={l.name}
          value={draft.name} onChange={e => edit({name:e.target.value})}/></span>
      </label>
      <div className="pc-properties">
        <label><span>{l.brand}</span><select name="brand_id" required value={draft.brand_id} onChange={e => onBrandChange(e.target.value)}>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label><span>{l.manager}</span><select name="primary_manager_id" required value={managerId} onChange={e => edit({primary_manager_id:e.target.value})}><option value="">—</option>{managers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <div className="pc-property"><span>{l.start} *</span><DateCell value={draft.start_date} max={draft.due_date} label={l.start} disabled={submitting} onChange={v => edit({start_date:v})}/></div>
        <div className="pc-property"><span>{l.due} *</span><DateCell value={draft.due_date} min={draft.start_date} label={l.due} disabled={submitting} onChange={v => edit({due_date:v})}/></div>
        <label><span>{l.budget} (₮) *</span><input name="expense_budget" type="number" min="0" step="0.01" required value={draft.expense_budget} placeholder="0" onChange={e => edit({expense_budget:e.target.value})}/></label>
      </div>
      <label className="pc-description"><span>{l.description}</span><textarea rows={2} maxLength={4000} value={draft.description} onChange={e => edit({description:e.target.value})} placeholder={l.description}/></label>
      {canAssign && <TaskAssignmentGrid {...grid} tasks={draft.tasks} projectStart={draft.start_date} projectDue={draft.due_date} disabled={submitting}/>}
      {extraFields && <details className="pc-extra"><summary>{l.optional}</summary>{extraFields}</details>}
    </fieldset>
    {error && <div className="pc-error" role="alert"><span>{error}</span>{onRetry && <button type="button" className="btn ghost" onClick={onRetry}>{l.retry}</button>}</div>}
    <div className="pc-footer">
      <div className="pc-foot-note"><span className="pc-save" data-state={saveState} role="status">{l[saveState]}</span>{invalid && <small>{grid.locale === "en" ? "Complete required fields and check dates." : "Заавал бөглөх талбар, огноог шалгана уу."}</small>}</div>
      <button type="submit" className="btn" disabled={submitting || invalid}>{submitting ? l.submitting : l.submit}</button>
    </div>
  </form>;
}
