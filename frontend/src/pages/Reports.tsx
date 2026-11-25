import { useEffect, useMemo, useState } from "react";
import { Check, Download, FileSpreadsheet, FileText, FilterX, Lock } from "lucide-react";
import { api, download, taskStatus, type Me } from "../api";
import { useBrand } from "../brand";
import { listProjects, listTasks, type ProjectListRow, type TaskListRow } from "../lib/data";
import { catchError, useApp } from "../App";
import { formatMnDate } from "../ui";

type Tab = "project" | "mine";

type PersonAgg = {
  id: string;
  name: string;
  position: string;
  assigned: number;
  done: number;
  overdue: number;
  rate: number;
};

type PeopleRow = {
  id: string;
  name: string;
  position: string;
};

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

function parseDay(value?: string | null) {
  if (!value) return null;
  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function daysBetween(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function todayLocal() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function inRange(iso: string | null | undefined, from: string, to: string) {
  if (!from && !to) return true;
  const day = parseDay(iso);
  if (!day) return !from && !to;
  if (from) {
    const start = parseDay(from);
    if (start && day < start) return false;
  }
  if (to) {
    const end = parseDay(to);
    if (end && day > end) return false;
  }
  return true;
}

function statusLabel(status: string) {
  return taskStatus[status] || status;
}

function pct(done: number, total: number) {
  if (!total) return 0;
  return Math.round((done * 1000) / total) / 10;
}

function sparkPoints(values: number[], width = 320, height = 110) {
  if (!values.length) return "";
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  return values
    .map((value, index) => {
      const x = 20 + (index * (width - 40)) / Math.max(values.length - 1, 1);
      const y = 95 - ((value - min) / span) * 70;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function ReportsPage() {
  const { me, toast } = useApp();
  const { brand, isAll, matches } = useBrand();
  const canProject = Boolean(me?.permissions.finance || me?.permissions.manage);
  const [tab, setTab] = useState<Tab>(canProject ? "project" : "mine");
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [tasks, setTasks] = useState<TaskListRow[]>([]);
  const [myTasks, setMyTasks] = useState<TaskListRow[]>([]);
  const [people, setPeople] = useState<PeopleRow[]>([]);
  const [projectId, setProjectId] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!canProject && tab === "project") setTab("mine");
  }, [canProject, tab]);

  useEffect(() => {
    let stop = false;
    (async () => {
      try {
        const [projectRows, taskRows, mineRows] = await Promise.all([
          listProjects(),
          listTasks(),
          listTasks({ mine: true, me }),
        ]);
        if (stop) return;
        setProjects(projectRows);
        setTasks(taskRows);
        setMyTasks(mineRows);
      } catch (error) {
        catchError(error, toast);
      } finally {
        if (!stop) setLoaded(true);
      }
    })();
    return () => {
      stop = true;
    };
  }, [me, toast]);

  useEffect(() => {
    if (!canProject) return;
    let stop = false;
    api<{ results: PeopleRow[] }>("/people/")
      .then((data) => {
        if (!stop) setPeople(data.results || []);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [canProject]);

  const brandOptions = useMemo(() => {
    const names = new Set<string>();
    for (const row of projects) {
      if (row.brand?.name) names.add(row.brand.name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "mn"));
  }, [projects]);

  const visibleProjects = useMemo(() => {
    return projects.filter((row) => {
      if (!matches(row.brand.name)) return false;
      if (brandFilter && row.brand.name !== brandFilter) return false;
      if (projectId && row.id !== projectId) return false;
      if (statusFilter && row.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        if (!row.name.toLowerCase().includes(q) && !row.brand.name.toLowerCase().includes(q)) return false;
      }
      if (dateFrom || dateTo) {
        const startOk = inRange(row.start_date, dateFrom, dateTo);
        const dueOk = inRange(row.due_date, dateFrom, dateTo);
        if (!startOk && !dueOk) return false;
      }
      return true;
    });
  }, [projects, matches, brandFilter, projectId, statusFilter, query, dateFrom, dateTo]);

  const selectedProject = useMemo(() => {
    if (projectId) return visibleProjects.find((row) => row.id === projectId) || projects.find((row) => row.id === projectId) || null;
    return visibleProjects[0] || null;
  }, [projectId, visibleProjects, projects]);

  const projectTasks = useMemo(() => {
    if (!selectedProject) return [] as TaskListRow[];
    return tasks.filter((task) => {
      const sameId = Boolean(task.project.id && task.project.id === selectedProject.id);
      const sameName = Boolean(task.project.name && task.project.name === selectedProject.name);
      if (!sameId && !sameName) return false;
      if (statusFilter && task.status !== statusFilter) return false;
      if (dateFrom || dateTo) return inRange(task.due_date, dateFrom, dateTo);
      return true;
    });
  }, [tasks, selectedProject, dateFrom, dateTo, statusFilter]);

  const projectStats = useMemo(() => computeTaskStats(projectTasks, selectedProject), [projectTasks, selectedProject]);

  const employeeRows = useMemo(() => {
    const map = new Map<string, PersonAgg>();
    for (const task of projectTasks) {
      const key = task.assignee.id || task.assignee.name || "—";
      const person = people.find((row) => row.id === task.assignee.id || row.name === task.assignee.name);
      const current = map.get(key) || {
        id: key,
        name: task.assignee.name || "—",
        position: person?.position || "",
        assigned: 0,
        done: 0,
        overdue: 0,
        rate: 0,
      };
      current.assigned += 1;
      if (task.status === "done") current.done += 1;
      if (task.overdue) current.overdue += 1;
      map.set(key, current);
    }
    return [...map.values()]
      .map((row) => ({ ...row, rate: pct(row.done, row.assigned) }))
      .sort((a, b) => b.rate - a.rate || a.name.localeCompare(b.name, "mn"));
  }, [projectTasks, people]);

  const myFiltered = useMemo(() => {
    return myTasks.filter((task) => {
      if (!isAll && !matches(task.project.brand)) return false;
      if (brandFilter && task.project.brand !== brandFilter) return false;
      if (projectId && task.project.id && task.project.id !== projectId) return false;
      if (projectId && !task.project.id) {
        const project = projects.find((row) => row.id === projectId);
        if (project && task.project.name !== project.name) return false;
      }
      if (statusFilter && task.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        if (
          !task.title.toLowerCase().includes(q) &&
          !(task.project.name || "").toLowerCase().includes(q) &&
          !task.project.brand.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      if (dateFrom || dateTo) return inRange(task.due_date, dateFrom, dateTo);
      return true;
    });
  }, [myTasks, isAll, matches, brandFilter, projectId, projects, statusFilter, query, dateFrom, dateTo]);

  const myStats = useMemo(() => {
    const projectIds = new Set(
      myFiltered.map((task) => task.project.id || task.project.name || "").filter(Boolean),
    );
    const done = myFiltered.filter((task) => task.status === "done");
    const onTime = done.filter((task) => !task.overdue);
    return {
      projects: projectIds.size,
      assigned: myFiltered.length,
      done: done.length,
      active: myFiltered.filter((task) => task.status === "in_progress" || task.status === "in_review").length,
      overdue: myFiltered.filter((task) => task.overdue).length,
      onTimeRate: pct(onTime.length, done.length || 1),
      completion: pct(done.length, myFiltered.length),
      history: [...myFiltered]
        .sort((a, b) => String(b.due_date).localeCompare(String(a.due_date)))
        .slice(0, 12),
      weekly: buildSeries(myFiltered, 6, "week"),
      monthly: buildSeries(myFiltered, 5, "month"),
    };
  }, [myFiltered]);

  const hasActiveFilters = Boolean(brandFilter || projectId || dateFrom || dateTo || query || statusFilter);
  const empty =
    loaded &&
    (tab === "project"
      ? !selectedProject || visibleProjects.length === 0
      : hasActiveFilters && myFiltered.length === 0);

  function clearFilters() {
    setBrandFilter("");
    setProjectId("");
    setDateFrom("");
    setDateTo("");
    setQuery("");
    setStatusFilter("");
  }

  function exportCsv() {
    if (tab === "project") {
      if (!selectedProject) return;
      const header = ["Ажилтан", "Албан тушаал", "Оноосон", "Дууссан", "Хэтэрсэн", "Гүйцэтгэл %"];
      const rows = employeeRows.map((row) => [
        row.name,
        row.position,
        String(row.assigned),
        String(row.done),
        String(row.overdue),
        String(row.rate),
      ]);
      downloadCsv(`memento-project-${selectedProject.name}`, header, rows);
      return;
    }
    const header = ["Ажил", "Төсөл", "Брэнд", "Төлөв", "Дуусах"];
    const rows = myFiltered.map((task) => [
      task.title,
      task.project.name || "",
      task.project.brand,
      statusLabel(task.status),
      formatMnDate(task.due_date),
    ]);
    downloadCsv("memento-my-report", header, rows);
  }

  function exportServer(format: "xlsx" | "pdf") {
    const kind = tab === "mine" ? "tasks" : "employees";
    download(`/reports/${kind}/?format=${format}`, `memento-${kind}.${format}`).catch((error) =>
      catchError(error, toast),
    );
  }

  const projectChoices = useMemo(() => {
    return projects.filter((row) => {
      if (!matches(row.brand.name)) return false;
      if (brandFilter && row.brand.name !== brandFilter) return false;
      return true;
    });
  }, [projects, matches, brandFilter]);

  return (
    <div className="page report-page">
      <header className="report-head">
        <div className="report-head-main">
          <h1>Тайлан</h1>
          {tab === "mine" ? (
            <span className="report-lock">
              <Lock size={14} strokeWidth={2} aria-hidden="true" />
              Зөвхөн танд харагдана
            </span>
          ) : null}
        </div>
        <div className="report-exports">
          {canProject ? (
            <>
              <button type="button" className="btn ghost" onClick={() => exportServer("xlsx")}>
                <FileSpreadsheet size={16} strokeWidth={1.9} aria-hidden="true" />
                Excel
              </button>
              <button type="button" className="btn" onClick={() => exportServer("pdf")}>
                <FileText size={16} strokeWidth={1.9} aria-hidden="true" />
                PDF
              </button>
            </>
          ) : (
            <button type="button" className="btn ghost" onClick={exportCsv}>
              <Download size={16} strokeWidth={1.9} aria-hidden="true" />
              CSV
            </button>
          )}
        </div>
      </header>

      <div className="report-tabs" role="tablist" aria-label="Тайлангийн төрөл">
        {canProject ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "project"}
            className={tab === "project" ? "is-active" : ""}
            onClick={() => setTab("project")}
          >
            Төслийн тайлан
          </button>
        ) : null}
        <button
          type="button"
          role="tab"
          aria-selected={tab === "mine"}
          className={tab === "mine" ? "is-active" : ""}
          onClick={() => setTab("mine")}
        >
          Миний тайлан
        </button>
      </div>

      <section className="report-filters">
        <label>
          <span className="sr-only">Брэнд</span>
          <select value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)} aria-label="Брэнд">
            <option value="">{isAll ? "Бүх брэнд" : `Брэнд: ${brand}`}</option>
            {brandOptions.map((name) => (
              <option key={name} value={name}>
                Брэнд: {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Төсөл</span>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="Төсөл">
            <option value="">{tab === "mine" ? "Миний бүх төсөл" : "Бүх төсөл"}</option>
            {projectChoices.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Эхлэх</span>
          <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} aria-label="Хугацаа эхлэх" />
        </label>
        <label>
          <span className="sr-only">Дуусах</span>
          <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} aria-label="Хугацаа дуусах" />
        </label>
        <label>
          <span className="sr-only">Төлөв</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Төлөв">
            <option value="">Бүх төлөв</option>
            {Object.entries(taskStatus).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="report-search">
          <span className="sr-only">Хайх</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Хайх..."
            aria-label="Хайх"
          />
        </label>
        <button type="button" className="btn ghost" onClick={exportCsv}>
          Экспорт
        </button>
      </section>

      {(brandFilter || projectId || dateFrom || dateTo || query || statusFilter) && (
        <div className="report-chips">
          {brandFilter ? (
            <button type="button" className="report-chip" onClick={() => setBrandFilter("")}>
              Брэнд: {brandFilter} <span aria-hidden="true">×</span>
            </button>
          ) : null}
          {projectId ? (
            <button type="button" className="report-chip" onClick={() => setProjectId("")}>
              Төсөл: {projects.find((row) => row.id === projectId)?.name || projectId} <span aria-hidden="true">×</span>
            </button>
          ) : null}
          {statusFilter ? (
            <button type="button" className="report-chip" onClick={() => setStatusFilter("")}>
              Төлөв: {statusLabel(statusFilter)} <span aria-hidden="true">×</span>
            </button>
          ) : null}
          {dateFrom || dateTo ? (
            <span className="report-chip mono">
              {formatMnDate(dateFrom) || "…"} — {formatMnDate(dateTo) || "…"}
            </span>
          ) : null}
          <button type="button" className="btn ghost" onClick={clearFilters}>
            Шүүлтүүр цэвэрлэх
          </button>
        </div>
      )}

      {empty ? (
        <div className="report-empty-grid">
          <section className="report-empty">
            <span className="report-empty-icon" aria-hidden="true">
              <FilterX size={24} strokeWidth={1.8} />
            </span>
            <h2>Тохирох тайлан олдсонгүй</h2>
            <p>Сонгосон шүүлтүүрт тохирох төсөл эсвэл даалгавар байхгүй байна. Шүүлтүүрээ цэвэрлээд дахин шалгана уу.</p>
            <button type="button" className="btn ghost" onClick={clearFilters}>
              Шүүлтүүр цэвэрлэх
            </button>
          </section>
          <ExportPreview
            title={tab === "mine" ? "Миний тайлан" : "Төслийн тайлан"}
            rangeLabel={`${formatMnDate(dateFrom) || "…"} — ${formatMnDate(dateTo) || "…"}`}
            projects={tab === "mine" ? myStats.projects : visibleProjects.length}
            completion={tab === "mine" ? myStats.completion : projectStats.completion}
            role={me}
            onExcel={canProject ? () => exportServer("xlsx") : exportCsv}
            onPdf={canProject ? () => exportServer("pdf") : exportCsv}
          />
        </div>
      ) : tab === "project" && selectedProject ? (
        <ProjectReport
          project={selectedProject}
          stats={projectStats}
          employees={employeeRows}
          me={me}
        />
      ) : (
        <MyReport me={me} stats={myStats} />
      )}
    </div>
  );
}

function computeTaskStats(projectTasks: TaskListRow[], project: ProjectListRow | null) {
  const total = projectTasks.length;
  const done = projectTasks.filter((task) => task.status === "done").length;
  const active = projectTasks.filter((task) => task.status === "in_progress" || task.status === "in_review").length;
  const todo = projectTasks.filter((task) => task.status === "todo").length;
  const overdue = projectTasks.filter((task) => task.overdue).length;
  const completion = project?.progress != null ? Number(project.progress) : pct(done, total);
  const start = parseDay(project?.start_date);
  const due = parseDay(project?.due_date);
  const today = todayLocal();
  let elapsedDays = 0;
  let totalDays = 0;
  let remainingDays: number | null = null;
  if (start && due) {
    totalDays = Math.max(daysBetween(start, due), 1);
    elapsedDays = Math.min(Math.max(daysBetween(start, today), 0), totalDays);
    remainingDays = Math.max(daysBetween(today, due), 0);
  }
  return {
    total,
    done,
    active,
    todo,
    overdue,
    completion,
    accepted: total,
    elapsedDays,
    totalDays,
    remainingDays,
    timePct: totalDays ? Math.min(100, Math.round((elapsedDays * 1000) / totalDays) / 10) : 0,
  };
}

function buildSeries(tasks: TaskListRow[], buckets: number, mode: "week" | "month") {
  const today = todayLocal();
  const values: number[] = [];
  for (let i = buckets - 1; i >= 0; i -= 1) {
    const end = new Date(today);
    if (mode === "week") end.setDate(today.getDate() - i * 7);
    else end.setMonth(today.getMonth() - i);
    const start = new Date(end);
    if (mode === "week") start.setDate(end.getDate() - 6);
    else start.setMonth(end.getMonth() - 1);
    const count = tasks.filter((task) => {
      if (task.status !== "done") return false;
      const day = parseDay(task.due_date);
      if (!day) return false;
      return day >= start && day <= end;
    }).length;
    values.push(count);
  }
  return values;
}

function downloadCsv(name: string, header: string[], rows: string[][]) {
  const lines = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","));
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function ProjectReport({
  project,
  stats,
  employees,
  me,
}: {
  project: ProjectListRow;
  stats: ReturnType<typeof computeTaskStats>;
  employees: PersonAgg[];
  me: Me | null;
}) {
  return (
    <div className="report-body">
      <section className="report-identity">
        <div>
          <span className="report-brand">Брэнд: {project.brand.name}</span>
          <h2>{project.name}</h2>
          <p>Төслийн менежер: {project.manager?.name || "—"}</p>
        </div>
        <div className="report-dates">
          <div>
            Эхэлсэн: <strong>{formatMnDate(project.start_date) || "—"}</strong>
          </div>
          <div>
            Дуусах: <strong>{formatMnDate(project.due_date) || "—"}</strong>
          </div>
        </div>
      </section>

      <section className="report-primary">
        <div>
          <span className="report-metric-label">Төслийн гүйцэтгэл</span>
          <div className="report-metric-value tabular">{stats.completion}%</div>
          <p className="muted tabular">
            {stats.total} ажлаас {stats.done} ажил дууссан
          </p>
          <div className="report-bar">
            <span style={{ width: `${Math.min(stats.completion, 100)}%` }} />
          </div>
        </div>
        <div className="report-primary-split">
          <span className="report-metric-label">Үлдсэн хугацаа</span>
          <div className="report-metric-value tabular">
            {stats.remainingDays == null ? "—" : `${stats.remainingDays} хоног`}
          </div>
          <p className="muted tabular">
            {stats.totalDays
              ? `${stats.totalDays} хоногоос ${stats.elapsedDays} хоног өнгөрсөн`
              : "Хугацаа тохируулаагүй"}
          </p>
          <div className="report-bar muted">
            <span style={{ width: `${Math.min(stats.timePct, 100)}%` }} />
          </div>
        </div>
      </section>

      <section className="report-stat-grid">
        <Stat label="Нийт оноосон ажил" value={`${stats.total} ажил`} />
        <Stat label="Хүлээн авсан ажил" value={`${stats.accepted} ажил`} />
        <Stat label="Дуусгасан ажил" value={`${stats.done} ажил`} tone="success" />
        <Stat label="Хийгдэж буй ажил" value={`${stats.active} ажил`} tone="primary" />
        <Stat label="Эхлээгүй ажил" value={`${stats.todo} ажил`} />
        <Stat label="Хугацаа хэтэрсэн ажил" value={`${stats.overdue} ажил`} tone="danger" />
      </section>

      <section className="report-timeline">
        <h3>Төслийн хугацаа</h3>
        <div className="report-timeline-track">
          <div className="report-timeline-fill" style={{ width: `${Math.min(stats.completion, 100)}%` }} />
        </div>
        <div className="report-timeline-meta tabular">
          <span>{formatMnDate(project.start_date) || "—"}</span>
          <span>{stats.completion}% гүйцэтгэл · {me?.name}</span>
          <span>{formatMnDate(project.due_date) || "—"}</span>
        </div>
      </section>

      <section className="report-people">
        <h3>Ажилтнуудын гүйцэтгэл</h3>
        <div className="report-table-wrap">
          <table className="report-table">
            <thead>
              <tr>
                <th className="sticky-col">Ажилтан</th>
                <th>Албан тушаал</th>
                <th className="num">Оноосон</th>
                <th className="num">Дууссан</th>
                <th className="num">Хэтэрсэн</th>
                <th className="num">Гүйцэтгэлийн хувь</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((row) => (
                <tr key={row.id}>
                  <td className="sticky-col">
                    <div className="report-person">
                      <span className="report-avatar">{initials(row.name)}</span>
                      <span>{row.name}</span>
                    </div>
                  </td>
                  <td className="muted">{row.position || "—"}</td>
                  <td className="num tabular">{row.assigned}</td>
                  <td className="num tabular success">{row.done}</td>
                  <td className={`num tabular${row.overdue ? " danger" : ""}`}>{row.overdue}</td>
                  <td className="num tabular">{row.rate}%</td>
                </tr>
              ))}
              {employees.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty">
                    Энэ төсөлд ажилтан/даалгавар алга.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function MyReport({
  me,
  stats,
}: {
  me: Me | null;
  stats: {
    projects: number;
    assigned: number;
    done: number;
    active: number;
    overdue: number;
    onTimeRate: number;
    completion: number;
    history: TaskListRow[];
    weekly: number[];
    monthly: number[];
  };
}) {
  const weekPts = sparkPoints(stats.weekly);
  const monthPts = sparkPoints(stats.monthly);
  return (
    <div className="report-body">
      <section className="report-kpi-grid">
        <Kpi label="Миний төслүүд" value={String(stats.projects)} />
        <Kpi label="Оноосон / Авсан" value={`${stats.assigned} / ${stats.assigned}`} />
        <Kpi label="Дууссан" value={String(stats.done)} tone="success" />
        <Kpi label="Хийгдэж буй" value={String(stats.active)} tone="primary" />
        <Kpi label="Хэтэрсэн" value={String(stats.overdue)} />
        <Kpi label="Хугацаандаа" value={`${stats.onTimeRate}%`} tone="success" />
        <Kpi label="Миний гүйцэтгэл" value={`${stats.completion}%`} tone="primary" highlight />
      </section>

      <section className="report-charts">
        <div className="report-chart">
          <h2>Долоо хоногийн гүйцэтгэл</h2>
          <svg viewBox="0 0 320 110" className="report-spark" aria-hidden="true">
            <line x1="10" y1="25" x2="310" y2="25" stroke="#EFECF7" strokeWidth="1" />
            <line x1="10" y1="60" x2="310" y2="60" stroke="#EFECF7" strokeWidth="1" />
            <line x1="10" y1="95" x2="310" y2="95" stroke="#EFECF7" strokeWidth="1" />
            {weekPts ? <polyline fill="none" stroke="#7046E8" strokeWidth="2.5" strokeLinecap="round" points={weekPts} /> : null}
          </svg>
        </div>
        <div className="report-chart">
          <h2>Сарын гүйцэтгэл</h2>
          <svg viewBox="0 0 320 110" className="report-spark" aria-hidden="true">
            <line x1="10" y1="25" x2="310" y2="25" stroke="#EFECF7" strokeWidth="1" />
            <line x1="10" y1="60" x2="310" y2="60" stroke="#EFECF7" strokeWidth="1" />
            <line x1="10" y1="95" x2="310" y2="95" stroke="#EFECF7" strokeWidth="1" />
            {monthPts ? <polyline fill="none" stroke="#5B35C9" strokeWidth="2.5" strokeLinecap="round" points={monthPts} /> : null}
          </svg>
        </div>
      </section>

      <section className="report-history">
        <div className="report-history-head">
          <h2>Миний даалгаврын түүх</h2>
          <span className="muted">{me?.name}</span>
        </div>
        <div className="report-history-list">
          {stats.history.map((task) => (
            <div key={task.id} className="report-history-row">
              <div>
                <strong>{task.title}</strong>
                <p>
                  {task.project.name || "—"} • {task.project.brand}
                </p>
              </div>
              <div className="report-history-meta">
                <span className="tabular mono">{formatMnDate(task.due_date)}</span>
                <span className={`report-status st-${task.status}`}>{statusLabel(task.status)}</span>
              </div>
            </div>
          ))}
          {stats.history.length === 0 ? <p className="empty">Даалгавар алга.</p> : null}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" | "primary" | "danger" }) {
  return (
    <div className="report-stat">
      <div className="report-metric-label">{label}</div>
      <div className={`report-stat-value tabular${tone ? ` ${tone}` : ""}`}>{value}</div>
    </div>
  );
}

function Kpi({
  label,
  value,
  tone,
  highlight,
}: {
  label: string;
  value: string;
  tone?: "success" | "primary";
  highlight?: boolean;
}) {
  return (
    <div className={`report-kpi${highlight ? " is-highlight" : ""}`}>
      <span className={`report-metric-label${tone === "primary" ? " primary" : ""}`}>{label}</span>
      <strong className={`tabular${tone ? ` ${tone}` : ""}`}>{value}</strong>
    </div>
  );
}

function ExportPreview({
  title,
  rangeLabel,
  projects,
  completion,
  role,
  onExcel,
  onPdf,
}: {
  title: string;
  rangeLabel: string;
  projects: number;
  completion: number;
  role: Me | null;
  onExcel: () => void;
  onPdf: () => void;
}) {
  return (
    <section className="report-export-card">
      <div className="report-export-head">
        <h2>Экспорт урьдчилж харах</h2>
        <span className="report-export-badge">PDF / XLSX</span>
      </div>
      <div className="report-export-preview">
        <div className="report-export-title">
          <strong>MEMENTO OS — {title}</strong>
          <span className="mono tabular">{formatMnDate(new Date().toISOString().slice(0, 10))}</span>
        </div>
        <p className="muted">Зөвшөөрөгдсөн эрх: {role?.name || "—"}</p>
        <div className="report-export-rows">
          <div>
            <span>Хугацаа:</span>
            <span className="mono tabular">{rangeLabel}</span>
          </div>
          <div>
            <span>Нийт төсөл:</span>
            <span className="mono tabular">{projects}</span>
          </div>
          <div>
            <span>Гүйцэтгэл:</span>
            <span className="mono tabular">{completion}%</span>
          </div>
        </div>
      </div>
      <div className="report-export-actions">
        <button type="button" className="btn ghost" onClick={onExcel}>
          Excel татах
        </button>
        <button type="button" className="btn" onClick={onPdf}>
          PDF татах
        </button>
      </div>
      <p className="muted report-export-note">
        <Check size={14} strokeWidth={2} aria-hidden="true" /> Экспорт нь зөвшөөрөгдсөн өгөгдөл дээр суурилна.
      </p>
    </section>
  );
}
