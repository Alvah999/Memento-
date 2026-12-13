import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "../App";
import { useBrand } from "../brand";
import { canApproveProject, canDecideApprovals } from "../lib/authz";
import { listApprovals, listProjects, listTasks, type ApprovalListRow, type ProjectListRow, type TaskListRow } from "../lib/data";
import { useLocale } from "../lib/i18n";
import { toZonedDateTimeInput } from "../lib/timezone";
import { DashboardFinal, type DashboardRequest } from "../components/DashboardFinal";
import { WorkspaceOverlay } from "../components/WorkspaceOverlay";
import { TaskDrawer } from "./Tasks";
import { ProjectDetailPage } from "./Projects";

export function DashboardPage() {
  const { me } = useApp();
  const { matches } = useBrand();
  const { t, locale } = useLocale();
  const [tasks, setTasks] = useState<TaskListRow[]>([]);
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalListRow[]>([]);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [openProject, setOpenProject] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const local = toZonedDateTimeInput(new Date().toISOString());
  const today = local.day;
  const hour = Number(local.time.slice(0, 2));
  const greeting = locale === "mn"
    ? (hour < 12 ? "Өглөөний мэнд" : hour < 18 ? "Өдрийн мэнд" : "Оройн мэнд")
    : (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
  const decisions = canDecideApprovals(me);
  const getToday = useCallback(() => toZonedDateTimeInput(new Date().toISOString()).day, []);

  async function load(opts?: { quiet?: boolean }) {
    if (!me) return;
    if (!opts?.quiet) setLoading(true);
    setError("");
    setRequestError("");
    if (decisions) setRequestLoading(true);
    try {
      const [taskRows, projectRows] = await Promise.all([
        listTasks({ mine: true, me }),
        listProjects(),
      ]);
      setTasks(taskRows);
      setProjects(projectRows);
      if (decisions) {
        try {
          setApprovals(await listApprovals());
        } catch (reason) {
          setApprovals([]);
          setRequestError(reason instanceof Error ? reason.message : String(reason));
        } finally {
          setRequestLoading(false);
        }
      } else {
        setApprovals([]);
        setRequestLoading(false);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setRequestLoading(false);
    } finally {
      if (!opts?.quiet) setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [me, decisions]);

  const scopedTasks = tasks.filter((row) => matches(row.project.brand) && !row.project.archived);
  const personalProjects = new Set(scopedTasks.map((row) => row.project.id));
  const visibleProjects = projects.filter((row) => matches(row.brand.name) && !row.archived &&
    (personalProjects.has(row.id) || row.manager?.id === me?.id));

  const pendingDashboardRequests = useMemo<DashboardRequest[]>(() => {
    if (!decisions) return [];
    const projectRequests: DashboardRequest[] = canApproveProject(me)
      ? projects
          .filter((row) => row.status === "planned" && !row.archived && matches(row.brand.name))
          .map((row) => ({
            id: "project:" + row.id,
            title: row.name,
            onOpen: () => setOpenProject(row.id),
          }))
      : [];
    const taskRequests: DashboardRequest[] = approvals
      .filter((row) => matches(row.task.project.brand))
      .map((row) => ({
        id: "task:" + row.id,
        title: row.task.title,
        href: "/approvals" as const,
      }));
    return [...projectRequests, ...taskRequests];
  }, [approvals, decisions, matches, me, projects]);

  return (
    <>
      <DashboardFinal
        greeting={me ? greeting + ", " + me.name : t("nav.dashboard")}
        today={today}
        getToday={getToday}
        locale={locale === "mn" ? "mn" : "en"}
        tasks={scopedTasks}
        projects={visibleProjects.map((row) => ({
          id: row.id,
          name: row.name,
          progress: typeof row.progress === "number" ? row.progress : null,
          due_date: row.due_date ?? null,
          status: row.status,
          archived: row.archived,
        }))}
        requests={pendingDashboardRequests}
        onOpenTask={setOpenTask}
        onOpenProject={setOpenProject}
        loading={loading}
        error={error || undefined}
        requestsLoading={requestLoading}
        requestsError={requestError || undefined}
      />
      {openTask && (
        <TaskDrawer
          key={openTask}
          id={openTask}
          onClose={() => setOpenTask(null)}
          onChange={() => { void load({ quiet: true }); }}
        />
      )}
      {openProject && (
        <WorkspaceOverlay
          title={locale === "mn" ? "Төсөл" : "Project"}
          onClose={() => { setOpenProject(null); void load({ quiet: true }); }}
        >
          <ProjectDetailPage projectId={openProject} embedded onChange={() => { void load({ quiet: true }); }} />
        </WorkspaceOverlay>
      )}
    </>
  );
}
