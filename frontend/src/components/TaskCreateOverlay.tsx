import { useEffect, useState, type FormEvent } from "react";
import { catchError, useApp } from "../App";
import { useBrand } from "../brand";
import { canAssignTasks, canSetScheduleDirectly } from "../lib/authz";
import { createTask, getProjectDetail, listProjects } from "../lib/data";
import { useLocale, useT } from "../lib/i18n";
import { mn, priorityLabel } from "../lib/mn";
import { toZonedDateTimeInput } from "../lib/timezone";
import { Clock, Flag, Layers, Repeat } from "lucide-react";
import { PropertyRow, TaskComposerDocument } from "./WorkDocument";
import { WorkspaceOverlay } from "./WorkspaceOverlay";

type Props = {
  /** When set, project is locked to this parent (List Add Task). */
  projectId?: string;
  /** Allow picking another project (standalone Tasks page). */
  allowProjectPick?: boolean;
  onClose: () => void;
  onCreated: () => void;
};

export function TaskCreateOverlay({ projectId, allowProjectPick = false, onClose, onCreated }: Props) {
  const { me, toast } = useApp();
  const { matches } = useBrand();
  const { locale } = useLocale();
  const t = useT();
  const loc = locale === "en" ? "en" : "mn";
  const today = toZonedDateTimeInput(new Date().toISOString()).day;
  const employeeSelfOnly = me?.role === "employee";
  const canAssign = canAssignTasks(me) && !employeeSelfOnly;
  const canEditDates = canSetScheduleDirectly(me) || Boolean(me);

  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [activeProjectId, setActiveProjectId] = useState(projectId || "");
  const [projectName, setProjectName] = useState("");
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [start, setStart] = useState(today);
  const [due, setDue] = useState(today);
  const [priority, setPriority] = useState("medium");
  const [recurrence, setRecurrence] = useState("none");
  const [hours, setHours] = useState("4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [min, setMin] = useState<string | undefined>();
  const [max, setMax] = useState<string | undefined>();

  async function loadProject(id: string) {
    if (!id) return;
    const detail = await getProjectDetail(id);
    const members = detail.members || [];
    setProjectName(detail.name || "");
    setPeople(members);
    setMin(detail.start_date || undefined);
    setMax(detail.due_date || undefined);
    setStart(detail.start_date || today);
    setDue(detail.due_date || today);
    const preferred = employeeSelfOnly && me
      ? [me.id]
      : members.find((row) => row.id !== me?.id)?.id
        ? [members.find((row) => row.id !== me?.id)!.id]
        : members[0]
          ? [members[0].id]
          : [];
    setSelectedIds(preferred);
  }

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (allowProjectPick || !projectId) {
          const listed = (await listProjects()).filter((row) => matches(row.brand.name) && !row.archived && row.status !== "done");
          if (!live) return;
          setProjects(listed.map((row) => ({ id: row.id, name: row.name })));
          const first = (projectId && listed.find((row) => row.id === projectId)) || listed[0];
          const id = first?.id || projectId || "";
          setActiveProjectId(id);
          if (id) await loadProject(id);
        } else {
          setActiveProjectId(projectId);
          await loadProject(projectId);
        }
      } catch (reason) {
        if (live) setError(reason instanceof Error ? reason.message : String(reason));
      }
    })().catch((reason) => catchError(reason, toast));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, allowProjectPick]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !activeProjectId || !title.trim()) return;
    const assignee = employeeSelfOnly && me ? me.id : (selectedIds[0] || "");
    if (!assignee) {
      setError(loc === "en" ? "Select at least one assignee." : "Дор хаяж нэг ажилтан сонгоно уу.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await createTask({
        project_id: activeProjectId,
        title: title.trim(),
        primary_assignee_id: assignee,
        collaborator_ids: selectedIds.filter((id) => id !== assignee),
        start_date: start || null,
        due_date: due,
        priority,
        description,
        recurrence: employeeSelfOnly ? "none" : recurrence,
        estimated_hours: hours || "0",
      });
      toast(mn.toast.saved);
      onCreated();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      catchError(reason, toast);
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceOverlay title={mn.action.addTask} onClose={onClose}>
      <TaskComposerDocument
        projectId={activeProjectId}
        projectName={projectName || projects.find((row) => row.id === activeProjectId)?.name || ""}
        title={title}
        onTitle={setTitle}
        people={people}
        selectedIds={employeeSelfOnly && me ? [me.id] : selectedIds}
        onSelectedIds={(ids) => { if (!employeeSelfOnly) setSelectedIds(ids); }}
        primaryId={employeeSelfOnly && me ? me.id : (selectedIds[0] || "")}
        start={start}
        due={due}
        onStart={setStart}
        onDue={setDue}
        description={description}
        onDescription={setDescription}
        onSubmit={onSubmit}
        locale={loc}
        busy={busy}
        error={error || undefined}
        canAssign={canAssign || employeeSelfOnly}
        canEditDates={canEditDates}
        requireStart={false}
        requireDue
        min={min}
        max={max}
        requiredFields={
          <>
            {(allowProjectPick || !projectId) && (
              <PropertyRow icon={<Layers size={16} />} label={t("field.project")}>
                <select
                  aria-label={t("field.project")}
                  value={activeProjectId}
                  required
                  disabled={busy || Boolean(projectId && !allowProjectPick)}
                  onChange={(event) => {
                    const id = event.target.value;
                    setActiveProjectId(id);
                    void loadProject(id).catch((reason) => catchError(reason, toast));
                  }}
                >
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>{project.name}</option>
                  ))}
                </select>
              </PropertyRow>
            )}
            <PropertyRow icon={<Flag size={16} />} label={t("field.priority")}>
              <select aria-label={t("field.priority")} value={priority} onChange={(event) => setPriority(event.target.value)} disabled={busy}>
                {Object.entries(priorityLabel).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </PropertyRow>
          </>
        }
        additionalProperties={
          <>
            <PropertyRow icon={<Repeat size={16} />} label={loc === "en" ? "Recurrence" : "Давталт"}>
              <select aria-label={loc === "en" ? "Recurrence" : "Давталт"} value={recurrence} onChange={(event) => setRecurrence(event.target.value)} disabled={busy || employeeSelfOnly}>
                <option value="none">{loc === "en" ? "None" : "Байхгүй"}</option>
                <option value="daily">{loc === "en" ? "Daily" : "Өдөр бүр"}</option>
                <option value="weekly">{loc === "en" ? "Weekly" : "Долоо хоног бүр"}</option>
                <option value="monthly">{loc === "en" ? "Monthly" : "Сар бүр"}</option>
              </select>
            </PropertyRow>
            <PropertyRow icon={<Clock size={16} />} label={loc === "en" ? "Estimated hours" : "Цаг"}>
              <input aria-label={loc === "en" ? "Estimated hours" : "Цаг"} type="number" min="0" step="0.5" value={hours} onChange={(event) => setHours(event.target.value)} disabled={busy} />
            </PropertyRow>
          </>
        }
        attachments={<p className="wd-muted op-popup-note">{loc === "en" ? "Add attachments from the task after creating it." : "Хавсралтыг үүсгэсний дараа нээлттэй картаас нэмнэ."}</p>}
      />
    </WorkspaceOverlay>
  );
}
