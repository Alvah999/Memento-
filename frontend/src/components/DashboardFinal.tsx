import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatYyMmDd } from "../lib/displayDate";
import { deadlineInfo, orderedMyWork, type DeadlineTask } from "./dashboardPriority";
import "./dashboard-final.css";

type Locale = "mn" | "en";
export type DashboardTask = DeadlineTask & { title: string; project?: { name?: string } };
export type DashboardProject = { id: string; name: string; progress?: number | null };
/** Each request must be a real, authorized pending record with an existing open action. */
export type DashboardRequest = { id: string; title: string } & (
  { onOpen: () => void; href?: never } | { href: string; onOpen?: never }
);

const copy = {
  mn: { work: "Миний ажил", projects: "Төслүүд", requests: "Хүсэлтүүд", noWork: "Ажил байхгүй.", noProjects: "Төсөл байхгүй.", noRequests: "Хүлээгдэж буй хүсэлт байхгүй.", loading: "Ачаалж байна…", urgent: "Яаралтай", watch: "Анхаарах", normal: "Хэвийн", undated: "Хугацаа байхгүй", today: "Өнөөдөр" },
  en: { work: "My work", projects: "Projects", requests: "Requests", noWork: "No work.", noProjects: "No projects.", noRequests: "No pending requests.", loading: "Loading…", urgent: "Urgent", watch: "Attention", normal: "Normal", undated: "No deadline", today: "Today" },
};

export type DashboardFinalProps = {
  greeting: string;
  /** Current YYYY-MM-DD from the existing Asia/Ulaanbaatar scheduling helper. */
  today: string;
  locale: Locale;
  tasks: readonly DashboardTask[];
  projects: readonly DashboardProject[];
  requests: readonly DashboardRequest[];
  onOpenTask: (id: string) => void;
  onOpenProject: (id: string) => void;
  /** Optional callback returns current local app day, including across midnight. */
  getToday?: () => string;
  loading?: boolean;
  requestsLoading?: boolean;
  error?: string;
  requestsError?: string;
};

export function DashboardFinal(props: DashboardFinalProps) {
  const { greeting, today, locale, tasks, projects, requests, onOpenTask, onOpenProject, getToday, loading, requestsLoading, error, requestsError } = props;
  const [currentDay, setCurrentDay] = useState(today);
  const t = copy[locale];
  useEffect(() => {
    setCurrentDay(getToday?.() ?? today);
    if (!getToday) return;
    const update = () => setCurrentDay(getToday());
    const timer = window.setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", update); };
  }, [today, getToday]);
  const work = orderedMyWork(tasks, currentDay);
  return (
    <div className="page mementos-dashboard-final" aria-busy={Boolean(loading)}>
      <header className="mdf-greeting"><h1>{greeting}</h1></header>
      {error && <p role="alert" className="mdf-error">{error}</p>}
      {loading && <p role="status" className="mdf-muted">{t.loading}</p>}
      {!error && (
        <>
          <section className="mdf-section" aria-labelledby="mdf-work">
            <h2 id="mdf-work">{t.work}</h2>
            <div className="mdf-surface">
              {loading && !work.length ? <p className="mdf-empty">{t.loading}</p> :
              !work.length ? <p className="mdf-empty">{t.noWork}</p> :
                <ul className="mdf-list">{work.map(task => {
                  const { urgency, days } = deadlineInfo(task.due_date, currentDay);
                  const date = days === null ? "—" : formatYyMmDd(task.due_date!);
                  return <li key={task.id}>
                    <button type="button" className="mdf-row" onClick={() => onOpenTask(task.id)}
                      aria-label={[task.title, task.project?.name, t[urgency], date].filter(Boolean).join(" · ")}
                      data-urgency={urgency}>
                      <span className="mdf-dot" aria-hidden="true" />
                      <span className="mdf-name" title={task.project?.name}>{task.title}</span>
                      <time className="mdf-date" dateTime={days === null ? undefined : task.due_date!} title={t[urgency]}>{date}</time>
                    </button>
                  </li>;
                })}</ul>}
            </div>
          </section>
          <section className="mdf-section" aria-labelledby="mdf-projects">
            <h2 id="mdf-projects">{t.projects}</h2>
            <div className="mdf-surface">
              {loading && !projects.length ? <p className="mdf-empty">{t.loading}</p> :
              !projects.length ? <p className="mdf-empty">{t.noProjects}</p> :
                <ul className="mdf-list">{projects.map(project => {
                  const progress = typeof project.progress === "number" && Number.isFinite(project.progress)
                    ? Math.min(100, Math.max(0, project.progress)) : null;
                  return <li key={project.id}>
                    <button className="mdf-row mdf-project" type="button" onClick={() => onOpenProject(project.id)}>
                      <span className="mdf-name">{project.name}</span>
                      <span className="mdf-percent">{progress === null ? "—" : Math.round(progress) + "%"}</span>
                      {progress !== null && <progress max={100} value={progress} aria-label={project.name} />}
                    </button>
                  </li>;
                })}</ul>}
            </div>
          </section>
        </>
      )}
      <section className="mdf-section" aria-labelledby="mdf-requests">
        <h2 id="mdf-requests">{t.requests}{requests.length > 0 && <span className="mdf-count">{requests.length}</span>}</h2>
        <div className="mdf-surface">
          {requestsError && <p role="alert" className="mdf-error">{requestsError}</p>}
          {requestsLoading && <p role="status" className="mdf-empty">{t.loading}</p>}
          {!requestsLoading && !requestsError && requests.length === 0 && <p className="mdf-empty">{t.noRequests}</p>}
          {requests.length > 0 && <ul className="mdf-list">{requests.map(request => <li key={request.id}>
            {request.onOpen ? <button type="button" className="mdf-row" onClick={request.onOpen}><span className="mdf-name">{request.title}</span><span className="mdf-chevron" aria-hidden="true">›</span></button>
            : <Link className="mdf-row" to={request.href}><span className="mdf-name">{request.title}</span><span className="mdf-chevron" aria-hidden="true">›</span></Link>}
          </li>)}</ul>}
        </div>
      </section>
    </div>
  );
}
