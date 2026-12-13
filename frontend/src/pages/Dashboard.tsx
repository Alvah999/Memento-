import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CircleDashed, ClipboardList, Clock3, ListTodo, RefreshCw, ShieldCheck } from "lucide-react";
import { useApp } from "../App";
import { useBrand } from "../brand";
import {
  canApproveProject,
  canCreateProject,
  canDecideApprovals,
  isSuperAdmin,
} from "../lib/authz";
import { listApprovals, listProjects, listTasks, type ApprovalListRow, type ProjectListRow, type TaskListRow } from "../lib/data";
import { useLocale } from "../lib/i18n";
import { dataBackend } from "../lib/supabase/client";
import { toZonedDateTimeInput } from "../lib/timezone";
import { attendanceData, readDashboardNote, saveDashboardNote, type AttendanceWorkspace } from "../lib/workspace";
import { lifecycleColor } from "../lib/statusPalette";
import { MyTasksPanel } from "../components/MyTasksPanel";
import { AttendanceAction } from "./Attendance";
import { TaskDrawer } from "./Tasks";
import { ProjectDetailPage } from "./Projects";
import { WorkspaceOverlay } from "../components/WorkspaceOverlay";
import { Status } from "../ui";
import { projectStatus, taskStatus } from "../lib/mn";
import { formatYyMmDd } from "../lib/displayDate";

function PersonalNote({ owner }: { owner: string }) {
  const { t } = useLocale();
  const [body, setBody] = useState("");
  const [baseline, setBaseline] = useState("");
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const key = "mementos.dashboard." + owner;
  const native = dataBackend() === "supabase";
  useEffect(() => {
    let live = true;
    readDashboardNote().then((note) => {
      if (!live) return;
      let previous = "";
      try { previous = JSON.parse(localStorage.getItem(key) || "{}").notes || ""; } catch { /* Invalid local settings. */ }
      setBody(note?.body ?? previous);
      setBaseline(note?.body ?? (native ? "" : previous));
      setVersion(note?.version ?? 0);
      setLoaded(true);
    }).catch((reason) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [key, native]);
  useEffect(() => {
    if (!loaded || body === baseline) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      setSaving(true);
      setError("");
      try {
        if (native) {
          const next = await saveDashboardNote(body, version);
          if (!live) return;
          setVersion(next);
        } else {
          localStorage.setItem(key, JSON.stringify({ notes: body }));
        }
        if (live) setBaseline(body);
      } catch (reason) {
        if (live) setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        if (live) setSaving(false);
      }
    }, 700);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [body, baseline, loaded, native, key, version]);
  const status = !loaded
    ? t("toast.loading")
    : error
      ? ""
      : saving || body !== baseline
        ? t("toast.loading")
        : baseline
          ? t("projects.draftSaved")
          : "";
  return <section className="panel-surface workspace-history">
    <h2>{t("dashboard.notes")}</h2>
    {error && <p role="alert">{error}</p>}
    <textarea className="mementos-notes" value={body} disabled={!loaded}
      maxLength={12000} placeholder={t("dashboard.notesPlaceholder")} aria-label={t("dashboard.notes")}
      onChange={(event) => setBody(event.target.value)} />
    <small className="muted" role="status">{status}</small>
  </section>;
}

function initials(name?: string) {
  return (name || "?").trim().slice(0, 1).toUpperCase() || "?";
}

const STAT_META: { key: string; icon: typeof ListTodo }[] = [
  { key: "todo", icon: ListTodo },
  { key: "in_progress", icon: CircleDashed },
  { key: "in_review", icon: ClipboardList },
  { key: "revision", icon: RefreshCw },
  { key: "done", icon: CheckCircle2 },
];

export function DashboardPage() {
  const { me } = useApp();
  const { matches } = useBrand();
  const { t, locale } = useLocale();
  const [tasks, setTasks] = useState<TaskListRow[]>([]);
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalListRow[]>([]);
  const [attendance, setAttendance] = useState<AttendanceWorkspace>();
  const [attendanceRevision, setAttendanceRevision] = useState(0);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [openProject, setOpenProject] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attendanceError, setAttendanceError] = useState("");
  const local = toZonedDateTimeInput(new Date().toISOString());
  const today = local.day;
  const hour = Number(local.time.slice(0, 2));
  const greeting = locale === "mn"
    ? (hour < 12 ? "Өглөөний мэнд" : hour < 18 ? "Өдрийн мэнд" : "Оройн мэнд")
    : (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
  const decisions = canDecideApprovals(me);

  async function load(opts?: { quiet?: boolean }) {
    if (!me) return;
    if (!opts?.quiet) setLoading(true);
    setError("");
    try {
      const [taskRows, projectRows, pending] = await Promise.all([
        listTasks({ mine: true, me }),
        listProjects(),
        decisions ? listApprovals() : Promise.resolve([]),
      ]);
      setTasks(taskRows); setProjects(projectRows); setApprovals(pending);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (!opts?.quiet) setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [me, decisions]);
  useEffect(() => {
    if (!me || dataBackend() !== "supabase") return;
    let live = true;
    setAttendanceError("");
    attendanceData(null).then((result) => {
      if (!live) return;
      setAttendance(result);
      setAttendanceError("");
    }).catch((reason) => {
      // Attendance must not block the rest of the Dashboard.
      if (live) {
        setAttendance(undefined);
        setAttendanceError(reason instanceof Error ? reason.message : String(reason));
      }
    });
    return () => { live = false; };
  }, [me, attendanceRevision]);

  const scopedTasks = tasks.filter((row) => matches(row.project.brand) && !row.project.archived);
  const personalProjects = new Set(scopedTasks.map((row) => row.project.id));
  const visibleProjects = projects.filter((row) => matches(row.brand.name) && !row.archived &&
    (personalProjects.has(row.id) || row.manager?.id === me?.id));
  const todayTasks = scopedTasks.filter((row) => row.due_date === today && row.status !== "done");
  const stats = useMemo(() => {
    const counts: Record<string, number> = { todo: 0, in_progress: 0, in_review: 0, revision: 0, done: 0 };
    for (const row of scopedTasks) counts[row.status] = (counts[row.status] || 0) + 1;
    return counts;
  }, [scopedTasks]);
  const pendingApprovals = approvals.filter((row) => matches(row.task.project.brand));

  return <div className="page">
    <header className="page-head"><div><h1>{me ? greeting + ", " + me.name : t("nav.dashboard")}</h1>
      <time dateTime={today}>{formatYyMmDd(today)}</time></div>
      <Link to="/notifications">{t("nav.notifications")}</Link>
      {attendance?.active && <AttendanceAction data={attendance} reload={() => setAttendanceRevision((value) => value + 1)} />}
    </header>
    {attendanceError && <p role="alert">{attendanceError}</p>}
    {!attendanceError && me && dataBackend() === "supabase" && attendance && !attendance.active && (
      <p className="muted" role="status">{t("dashboard.attendanceInactive")}</p>
    )}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">{t("toast.loading")}</p>}
    {!loading && !error && <>
      <section className="panel-surface workspace-history">
        <h2>{t("dashboard.stats")}</h2>
        <div className="mementos-widget-list" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {STAT_META.map(({ key, icon: Icon }) => (
            <button
              key={key}
              type="button"
              className="mementos-stat-chip"
              style={{ color: lifecycleColor(key) }}
              onClick={() => {
                const hit = scopedTasks.find((row) => row.status === key);
                if (hit) setOpenTask(hit.id);
              }}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{taskStatus[key] || key}</span>
              <strong>{stats[key] || 0}</strong>
            </button>
          ))}
        </div>
      </section>

      <section className="panel-surface workspace-history">
        <h2>{t("dashboard.quickActions")}</h2>
        <div className="toolbar" style={{ flexWrap: "wrap" }}>
          <Link className="btn ghost" to="/tasks">{t("dashboard.openTasks")}</Link>
          <Link className="btn ghost" to="/projects">{t("dashboard.openProjects")}</Link>
          <Link className="btn ghost" to="/attendance">{t("dashboard.openAttendance")}</Link>
          {canCreateProject(me) && <Link className="btn" to="/projects">{t("dashboard.createProject")}</Link>}
          {decisions && <Link className="btn" to="/approvals">{t("dashboard.reviewApprovals")}</Link>}
          {isSuperAdmin(me) && <Link className="btn copper" to="/admin">{t("dashboard.adminConsole")}</Link>}
        </div>
      </section>

      <section className="panel-surface workspace-history">
        <h2>{t("dashboard.todaySchedule")}</h2>
        {!todayTasks.length && <p className="muted">{t("empty.tasks")}</p>}
        <ul className="mementos-widget-list">
          {todayTasks.map((row) => (
            <li key={row.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Clock3 size={14} style={{ color: lifecycleColor(row.status) }} aria-hidden="true" />
              <button type="button" className="linkish" onClick={() => setOpenTask(row.id)}>{row.title}</button>
              <Status value={row.status} />
              <span className="muted">{row.project.name}</span>
            </li>
          ))}
        </ul>
      </section>

      {(attendance?.active || attendanceError) && (
        <section className="panel-surface workspace-history">
          <h2>{t("dashboard.attendanceSummary")}</h2>
          {attendance?.active ? (
            <p className="muted">
              {attendance.on_break
                ? (locale === "mn" ? "Завсарлага дээр" : "On break")
                : attendance.open_session
                  ? (locale === "mn" ? "Идэвхтэй ээлж" : "Active shift")
                  : (locale === "mn" ? "Ээлж хаагдсан / бүртгэлгүй" : "No open shift")}
              {attendance.last_action ? ` · ${attendance.last_action}` : ""}
              {attendance.work_start && attendance.work_end ? ` · ${attendance.work_start}–${attendance.work_end}` : ""}
            </p>
          ) : null}
          {attendance?.active && (
            <AttendanceAction data={attendance} reload={() => setAttendanceRevision((value) => value + 1)} />
          )}
        </section>
      )}

      <MyTasksPanel title={t("dashboard.myTasks")} rows={scopedTasks} today={today}
        locale={locale === "mn" ? "mn" : "en"} onOpen={(id) => setOpenTask(id)} />

      <section className="panel-surface workspace-history">
        <h2><Link to="/projects">{t("nav.projects")}</Link></h2>
        {!visibleProjects.length && <p>{t("empty.projects")}</p>}
        <div className="mementos-widget-list">{visibleProjects.map((row) => <div key={row.id} style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
            <button type="button" className="linkish" aria-label={row.name} onClick={() => setOpenProject(row.id)}>{row.name}</button>
            <Status value={row.status} map={projectStatus} />
          </div>
          <div className="muted" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span>{row.brand.name}</span>
            <span>{formatYyMmDd(row.due_date)}</span>
            <span className="mementos-avatar-stack" title={row.manager?.name}>
              <span className="mementos-person-avatar" aria-hidden="true">{initials(row.manager?.name)}</span>
            </span>
          </div>
          <div className="mementos-status-bar" style={{ color: lifecycleColor(row.status) }} aria-label={`${row.progress || 0}%`}>
            <i style={{ width: `${Math.max(0, Math.min(100, row.progress || 0))}%` }} />
          </div>
        </div>)}</div>
      </section>

      {decisions && <section className="panel-surface workspace-history">
        <h2><Link to="/approvals">{t("dashboard.approvals")}</Link></h2>
        {!pendingApprovals.length && <p className="muted">{locale === "mn" ? "Хүлээгдэж буй зөвшөөрөл байхгүй" : "No pending approvals"}</p>}
        <div className="mementos-widget-list">{pendingApprovals.map((row) => <div key={row.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <ShieldCheck size={14} style={{ color: lifecycleColor("review") }} aria-hidden="true" />
          <Link to="/approvals">{row.task.title}</Link>
          <span className="muted">{row.task.project.name}</span>
          {canApproveProject(me) && <span className="muted">CEO</span>}
        </div>)}</div>
      </section>}
    </>}
    {me && <PersonalNote key={me.id} owner={me.id} />}
    {openTask && <TaskDrawer key={openTask} id={openTask} onClose={() => setOpenTask(null)} onChange={() => { void load({ quiet: true }); }} />}
    {openProject && (
      <WorkspaceOverlay title={locale === "mn" ? "Төсөл" : "Project"} onClose={() => { setOpenProject(null); void load({ quiet: true }); }}>
        <ProjectDetailPage projectId={openProject} embedded onChange={() => { void load({ quiet: true }); }} />
      </WorkspaceOverlay>
    )}
  </div>;
}
