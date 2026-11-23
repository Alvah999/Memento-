import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, mnt, taskStatus } from "../api";
import { Status } from "../ui";
import { useApp } from "../App";

type Summary = {
  projects: { total: number; active: number; planned: number; done: number };
  tasks: Record<string, number>;
  approvals_pending: number;
  finance: null | { contract_amount: string; received: string; receivable: string; expense: string; profit: string };
  upcoming: { id: string; title: string; due_date: string; status: string; assignee: { name: string } }[];
  workload: { hours: string; capacity: number; percent: number | null };
  refreshed_at: string;
};

export function DashboardPage() {
  const { me } = useApp();
  const [data, setData] = useState<Summary | null>(null);
  useEffect(() => {
    api<Summary>("/dashboard/summary/").then(setData);
  }, []);
  if (!data || !me) return <div className="page">Ачаалж байна…</div>;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="muted">{me.organization.name}</p>
          <h1>{me.permissions.finance ? "Өнөөдрийн зураг" : "Миний ажил"}</h1>
        </div>
        <p className="muted">Шинэчлэгдсэн {data.refreshed_at.slice(0, 16).replace("T", " ")}</p>
      </div>
      <section className="kpis">
        <article className="card kpi"><span className="muted">Төсөл</span><b>{data.projects.total}</b><span className="muted">{data.projects.active} хэрэгжиж буй</span></article>
        <article className="card kpi"><span className="muted">Хяналтад</span><b>{data.tasks.in_review || 0}</b><span className="muted">{data.approvals_pending} хүлээгдэж буй</span></article>
        <article className="card kpi"><span className="muted">Хугацаа хэтэрсэн</span><b>{data.tasks.overdue || 0}</b></article>
        <article className="card kpi"><span className="muted">Ачаалал</span><b>{data.workload.percent ?? "—"}%</b><span className="muted">{data.workload.hours} / {data.workload.capacity} цаг</span></article>
      </section>
      <section className="grid-2">
        <article className="card">
          <h2>Ойрын ажил</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ажил</th><th>Төлөв</th><th>Дуусах</th><th>Хариуцагч</th></tr></thead>
              <tbody>
                {data.upcoming.map((row) => (
                  <tr key={row.id}>
                    <td><Link to={`/tasks?task=${row.id}`}>{row.title}</Link></td>
                    <td><Status value={row.status} /></td>
                    <td>{row.due_date}</td>
                    <td>{row.assignee.name}</td>
                  </tr>
                ))}
                {data.upcoming.length === 0 && <tr><td colSpan={4} className="empty">Нээлттэй ажил алга.</td></tr>}
              </tbody>
            </table>
          </div>
        </article>
        <article className="card">
          <h2>Ажлын төлөв</h2>
          {Object.keys(taskStatus).map((key) => (
            <div key={key} style={{ marginTop: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>{taskStatus[key]}</span><b>{data.tasks[key] || 0}</b></div>
              <div className="barline"><span style={{ width: `${Math.min(100, (data.tasks[key] || 0) * 20)}%` }} /></div>
            </div>
          ))}
          {data.finance && (
            <div style={{ marginTop: 18 }}>
              <h3>Санхүү</h3>
              <p>Авлага <b>{mnt(data.finance.receivable)}</b></p>
              <p>Тооцоолсон ашиг <b>{mnt(data.finance.profit)}</b></p>
              <p className="muted">Үнэ {mnt(data.finance.contract_amount)} · төлсөн {mnt(data.finance.received)} · зардал {mnt(data.finance.expense)}</p>
            </div>
          )}
        </article>
      </section>
    </div>
  );
}
