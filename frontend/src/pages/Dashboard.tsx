import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, mnt, taskStatus } from "../api";
import { useBrand } from "../brand";
import { Status } from "../ui";
import { useApp } from "../App";
import { WorkloadKpiCard } from "../components/WorkloadMatrix";

type Summary = {
  projects: { total: number; active: number; planned: number; done: number };
  tasks: Record<string, number>;
  approvals_pending: number;
  finance: null | { contract_amount: string; received: string; receivable: string; expense: string; profit: string };
  upcoming: { id: string; title: string; due_date: string; status: string; assignee: { name: string } }[];
  workload: { hours: string; capacity: number; percent: number | null };
  refreshed_at: string;
};

type TaskRow = { id: string; title: string; due_date: string; status: string; overdue: boolean; assignee: { name: string }; project: { brand: string } };
type ProjectRow = { id: string; status: string; brand: { name: string } };
type FinanceRow = { project: { brand: { name: string } }; contract_amount: string; received: string; receivable: string; expense: string; profit: string };

export function DashboardPage() {
  const { me } = useApp();
  const { matches, isAll, brand } = useBrand();
  const [data, setData] = useState<Summary | null>(null);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [financeRows, setFinanceRows] = useState<FinanceRow[]>([]);

  useEffect(() => {
    if (!me) return;
    api<Summary>("/dashboard/summary/").then(setData);
    const taskQuery = me.role === "employee" ? "/tasks/?mine=1" : "/tasks/";
    api<{ results: TaskRow[] }>(taskQuery).then((rows) => setTasks(rows.results));
    api<{ results: ProjectRow[] }>("/projects/").then((rows) => setProjects(rows.results));
    if (me.permissions.finance) {
      api<{ projects: FinanceRow[] }>("/finance/summary/").then((rows) => setFinanceRows(rows.projects));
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

  if (!data || !me) return <div className="page">Ачаалж байна…</div>;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">MEMENTO OS · {brand}</p>
          <h1>{me.permissions.finance ? "Өнөөдрийн зураг" : "Миний ажил"}</h1>
          <p className="muted">{me.organization.name}</p>
        </div>
        <p className="muted">Шинэчлэгдсэн {data.refreshed_at.slice(0, 16).replace("T", " ")}</p>
      </div>
      <section className="kpis">
        <article className="card kpi"><span className="muted">Төсөл</span><b>{isAll ? data.projects.total : scopedProjects.length}</b><span className="muted">{(isAll ? data.projects.active : scopedProjects.filter((row) => row.status === "in_progress").length)} хэрэгжиж буй</span></article>
        <article className="card kpi"><span className="muted">Хяналтад</span><b>{taskCounts.in_review || 0}</b><span className="muted">{isAll ? data.approvals_pending : "—"} хүлээгдэж буй</span></article>
        <article className="card kpi"><span className="muted">Хугацаа хэтэрсэн</span><b>{taskCounts.overdue || 0}</b></article>
        <article className="card kpi"><span className="muted">Ачаалал</span><b>{data.workload.percent ?? "—"}%</b><span className="muted">{data.workload.hours} / {data.workload.capacity} цаг</span></article>
        <WorkloadKpiCard />
      </section>
      <section className="grid-2">
        <article className="card">
          <h2>Ойрын ажил</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ажил</th><th>Төлөв</th><th>Дуусах</th><th>Хариуцагч</th></tr></thead>
              <tbody>
                {upcoming.map((row) => (
                  <tr key={row.id}>
                    <td><Link to={`/tasks?task=${row.id}`}>{row.title}</Link></td>
                    <td><Status value={row.status} /></td>
                    <td>{row.due_date}</td>
                    <td>{row.assignee.name}</td>
                  </tr>
                ))}
                {upcoming.length === 0 && <tr><td colSpan={4} className="empty">Нээлттэй ажил алга.</td></tr>}
              </tbody>
            </table>
          </div>
        </article>
        <article className="card">
          <h2>Ажлын төлөв</h2>
          {Object.keys(taskStatus).map((key) => (
            <div key={key} style={{ marginTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>{taskStatus[key]}</span><b>{taskCounts[key] || 0}</b></div>
              <div className="barline"><span style={{ width: `${Math.min(100, (taskCounts[key] || 0) * 20)}%` }} /></div>
            </div>
          ))}
          {finance && (
            <div style={{ marginTop: 18 }}>
              <h3>Санхүү</h3>
              <p>Авлага <b>{mnt(finance.receivable)}</b></p>
              <p>Тооцоолсон ашиг <b>{mnt(finance.profit)}</b></p>
              <p className="muted">Үнэ {mnt(finance.contract_amount)} · төлсөн {mnt(finance.received)} · зардал {mnt(finance.expense)}</p>
            </div>
          )}
        </article>
      </section>
    </div>
  );
}
