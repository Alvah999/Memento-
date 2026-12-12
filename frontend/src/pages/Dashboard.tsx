import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../App";
import { useBrand } from "../brand";
import { canDecideApprovals } from "../lib/authz";
import { listApprovals, listProjects, listTasks, type ApprovalListRow, type ProjectListRow, type TaskListRow } from "../lib/data";
import { useLocale } from "../lib/i18n";
import { dataBackend } from "../lib/supabase/client";
import { toZonedDateTimeInput } from "../lib/timezone";
import { attendanceData, readDashboardNote, saveDashboardNote, type AttendanceWorkspace } from "../lib/workspace";
import { MyTasksPanel } from "../components/MyTasksPanel";
import { AttendanceAction } from "./Attendance";
import { TaskDrawer } from "./Tasks";
import { ProjectDetailPage } from "./Projects";
import { WorkspaceOverlay } from "../components/WorkspaceOverlay";
import { formatYyMmDd } from "../lib/displayDate";

function PersonalNote({ owner }: { owner: string }) {
  const { t, locale } = useLocale();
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
  return <section className="panel-surface workspace-history">
    <h2>{t("dashboard.notes")}</h2>
    {error && <p role="alert">{error}</p>}
    <form onSubmit={async (event) => {
      event.preventDefault();
      setSaving(true); setError("");
      try {
        if (native) setVersion(await saveDashboardNote(body, version));
        else localStorage.setItem(key, JSON.stringify({ notes: body }));
        setBaseline(body);
      } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
      finally { setSaving(false); }
    }}>
      <textarea className="mementos-notes" value={body} disabled={!loaded || saving}
        maxLength={12000} placeholder={t("dashboard.notesPlaceholder")} aria-label={t("dashboard.notes")}
        onChange={(event) => setBody(event.target.value)} />
      <button className="btn" disabled={!loaded || saving || body === baseline}>{locale === "mn" ? "Хадгалах" : "Save"}</button>
    </form>
  </section>;
}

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
  async function load() {
    if (!me) return;
    setLoading(true); setError("");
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
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [me, decisions]);
  useEffect(() => {
    if (!me || dataBackend() !== "supabase") return;
    let live = true;
    setAttendanceError("");
    attendanceData(null).then((result) => { if (live) setAttendance(result); })
      .catch((reason) => { if (live) setAttendanceError(reason.message); });
    return () => { live = false; };
  }, [me, attendanceRevision]);

  const scopedTasks = tasks.filter((row) => matches(row.project.brand) && !row.project.archived);
  const personalProjects = new Set(scopedTasks.map((row) => row.project.id));
  const visibleProjects = projects.filter((row) => matches(row.brand.name) && !row.archived &&
    (personalProjects.has(row.id) || row.manager?.id === me?.id));

  return <div className="page">
    <header className="page-head"><div><h1>{me ? greeting + ", " + me.name : t("nav.dashboard")}</h1>
      <time dateTime={today}>{formatYyMmDd(today)}</time></div>
      <Link to="/notifications">{t("nav.notifications")}</Link>
      {attendance?.active && <AttendanceAction data={attendance} reload={() => setAttendanceRevision((value) => value + 1)} />}
    </header>
    {attendanceError && <p role="alert">{attendanceError}</p>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">{t("toast.loading")}</p>}
    {!loading && !error && <>
      <MyTasksPanel title={t("dashboard.myTasks")} rows={scopedTasks} today={today}
        locale={locale === "mn" ? "mn" : "en"} onOpen={(id) => setOpenTask(id)} />
      <section className="panel-surface workspace-history">
        <h2><Link to="/projects">{t("nav.projects")}</Link></h2>
        {!visibleProjects.length && <p>{t("empty.projects")}</p>}
        <div className="mementos-widget-list">{visibleProjects.map((row) => <div key={row.id}>
          <button type="button" className="linkish" aria-label={row.name} onClick={() => setOpenProject(row.id)}>{row.name}</button><span>{row.brand.name}</span>
          {typeof row.progress === "number" && <span>{row.progress}%</span>}
        </div>)}</div>
      </section>
      {decisions && <section className="panel-surface workspace-history">
        <h2><Link to="/approvals">{t("nav.approvals")}</Link></h2>
        <div className="mementos-widget-list">{approvals.filter((row) => matches(row.task.project.brand)).map((row) => <div key={row.id}>
          <Link to="/approvals">{row.task.title}</Link><span>{row.task.project.name}</span>
        </div>)}</div>
      </section>}
    </>}
    {me && <PersonalNote key={me.id} owner={me.id} />}
    {openTask && <TaskDrawer key={openTask} id={openTask} onClose={() => setOpenTask(null)} onChange={load} />}
    {openProject && (
      <WorkspaceOverlay title="Төсөл" onClose={() => setOpenProject(null)}>
        <ProjectDetailPage projectId={openProject} embedded />
      </WorkspaceOverlay>
    )}
  </div>;
}
