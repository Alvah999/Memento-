import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { mnt } from "../api";
import { useBrand } from "../brand";
import {
  getDashboardSummary,
  getFinanceSummary,
  listProjects,
  listTasks,
  type DashboardSummary,
  type ProjectListRow,
  type TaskListRow,
} from "../lib/data";
import { mn, taskStatus } from "../lib/mn";
import { Status } from "../ui";
import { useApp } from "../App";

type FinanceRow = {
  project: { brand: { name: string } };
  contract_amount: string;
  received: string;
  receivable: string;
  expense: string;
  profit: string;
};

export function DashboardPage() {
  const { me } = useApp();
  const { matches, isAll, brand } = useBrand();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [tasks, setTasks] = useState<TaskListRow[]>([]);
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [financeRows, setFinanceRows] = useState<FinanceRow[]>([]);

  useEffect(() => {
    if (!me) return;
    getDashboardSummary().then(setData);
    listTasks({ mine: me.role === "employee", me }).then(setTasks);
    listProjects().then(setProjects);
    if (me.permissions.finance) {
      getFinanceSummary().then((rows) => setFinanceRows(rows.projects));
    }
  }, [me]);

  const scopedTasks = useMemo(() => tasks.filter((row) => matches(row.project.brand)), [tasks, matches]);
  const scopedProjects = useMemo(() => projects.filter((row) => matches(row.brand.name)), [projects, matches]);
  const upcoming = useMemo(() => {
    if (isAll) return data?.upcoming || [];
    return scopedTasks
      .filter((row) => row.status !== "done")
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .slice(0, 8)
      .map((row) => ({ id: row.id, title: row.title, due_date: row.due_date, status: row.status, assignee: row.assignee }));
  }, [isAll, data, scopedTasks]);

  const taskCounts = useMemo(() => {
    if (isAll && data) {
      const counts: Record<string, number> = { overdue: data.tasks.overdue || 0 };
      for (const key of Object.keys(taskStatus)) counts[key] = data.tasks[key] || 0;
      return counts;
    }
    const counts: Record<string, number> = { overdue: 0 };
    for (const key of Object.keys(taskStatus)) counts[key] = 0;
    for (const row of scopedTasks) {
      counts[row.status] = (counts[row.status] || 0) + 1;
      if (row.overdue && row.status !== "done") counts.overdue += 1;
    }
    return counts;
  }, [isAll, data, scopedTasks]);

  const finance = useMemo(() => {
    if (!me?.permissions.finance) return null;
    if (isAll) return data?.finance || null;
    const scoped = financeRows.filter((row) => matches(row.project.brand.name));
    return {
      contract_amount: String(scoped.reduce((sum, row) => sum + Number(row.contract_amount || 0), 0)),
      received: String(scoped.reduce((sum, row) => sum + Number(row.received || 0), 0)),
      receivable: String(scoped.reduce((sum, row) => sum + Number(row.receivable || 0), 0)),
      expense: String(scoped.reduce((sum, row) => sum + Number(row.expense || 0), 0)),
      profit: String(scoped.reduce((sum, row) => sum + Number(row.profit || 0), 0)),
    };
  }, [me?.permissions.finance, isAll, data, financeRows, matches]);

  const brandRows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of scopedProjects) {
      counts.set(row.brand.name, (counts.get(row.brand.name) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [scopedProjects]);

  if (!data || !me) return <div className="page" role="status">{mn.toast.loading}</div>;
  const activeProjects = isAll ? data.projects.active : scopedProjects.filter((row) => row.status === "in_progress").length;
  const openTasks = Object.entries(taskCounts).reduce((sum, [key, value]) => (key === "done" || key === "overdue" ? sum : sum + value), 0);

  return (
    <div className="page">
      <div className="page-head">
        <h1>{mn.nav.dashboard}{!isAll ? ` · ${brand}` : ""}</h1>
      </div>
      <section className="kpis">
        <article className="stat-card"><span className="muted">{mn.nav.projects}</span><b>{activeProjects}</b></article>
        <article className="stat-card"><span className="muted">{mn.nav.tasks}</span><b>{openTasks}</b></article>
        <article className="stat-card"><span className="muted">{mn.nav.approvals}</span><b>{isAll ? data.approvals_pending : taskCounts.in_review || 0}</b></article>
        {finance && <article className="stat-card"><span className="muted">{mn.label.receivable}</span><b>{mnt(finance.receivable)}</b></article>}
      </section>
      <section className="grid-2">
        <article className="list-panel">
          <h2>{mn.nav.brand}</h2>
          {brandRows.map(([name, count]) => (
            <div key={name} className="row">{name} · {count}</div>
          ))}
          {brandRows.length === 0 && <div className="empty">{mn.empty.projects}</div>}
        </article>
        <article className="list-panel">
          <h2>{mn.nav.tasks}</h2>
          {upcoming.slice(0, 6).map((row) => (
            <div key={row.id} className="row row-task">
              <Link to={`/tasks?task=${row.id}`}>{row.title}</Link>
              <span className="muted">{row.due_date}</span>
            </div>
          ))}
          {upcoming.length === 0 && <div className="empty">{mn.empty.tasks}</div>}
        </article>
      </section>
      {upcoming.length > 0 && (
        <section className="list-panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{mn.nav.tasks}</th>
                  <th>Төлөв</th>
                  <th>{mn.field.due}</th>
                  <th>{mn.field.assignee}</th>
                </tr>
              </thead>
              <tbody>
                {upcoming.map((row) => (
                  <tr key={row.id}>
                    <td><Link to={`/tasks?task=${row.id}`}>{row.title}</Link></td>
                    <td><Status value={row.status} /></td>
                    <td>{row.due_date}</td>
                    <td>{row.assignee.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
