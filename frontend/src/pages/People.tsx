import { useEffect, useState } from "react";
import { WorkloadMatrix } from "../components/WorkloadMatrix";
import { listPeople, type PersonRow, type TeamRow } from "../lib/data";
import { mn, roleLabel } from "../lib/mn";

export function PeoplePage() {
  const [rows, setRows] = useState<PersonRow[]>([]);
  const [teams, setTeams] = useState<TeamRow[]>([]);
  useEffect(() => {
    listPeople().then((data) => {
      setRows(data.results);
      setTeams(data.teams);
    });
  }, []);
  return (
    <div className="page">
      <div className="page-head"><h1>{mn.nav.people}</h1></div>
      <div className="mementos-people-grid">
        {rows.map((row) => (
          <article key={row.id} className="mementos-person-card">
            <div className="mementos-person-avatar" aria-hidden="true">
              {row.name.trim().slice(0, 1).toUpperCase()}
            </div>
            <div>
              <strong>{row.name}</strong>
              <div className="muted" style={{ fontSize: 12 }}>{row.email}</div>
            </div>
            <div>
              <span className="mementos-role-badge">{roleLabel[row.role] || row.role}</span>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              {row.position || "—"}
              {row.department ? ` · ${row.department}` : ""}
            </div>
            <div style={{ display: "grid", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <span className="muted">{mn.nav.tasks}</span>
                <span className="font-mono-tabular">{row.open_tasks}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                <span className="muted">{mn.nav.workload}</span>
                <span className="font-mono-tabular">
                  {row.workload_percent === null ? mn.label.unknown : `${row.workload_percent}%`}
                  {row.workload_percent !== null && row.workload_percent > 100 ? " · хэтэрсэн" : ""}
                </span>
              </div>
              <div className="mementos-progress-track" aria-hidden="true">
                <span
                  style={{
                    width: `${Math.min(row.workload_percent || 0, 100)}%`,
                    background: (row.workload_percent || 0) > 100 ? "var(--danger)" : undefined,
                  }}
                />
              </div>
            </div>
          </article>
        ))}
        {rows.length === 0 && <div className="card empty">{mn.empty.people}</div>}
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Баг</h2>
        {teams.map((team) => (
          <p key={team.id} style={{ marginTop: 10 }}>
            <b>{team.name}</b>
            <span className="muted"> · {team.members.map((member) => member.name).join(", ") || "Гишүүн байхгүй"}</span>
          </p>
        ))}
        {teams.length === 0 && <p className="muted">Баг бүртгэгдээгүй.</p>}
      </div>
      <section className="panel-surface" style={{ marginTop: 16 }}>
        <h2>{mn.nav.workload}</h2>
        <WorkloadMatrix />
      </section>
    </div>
  );
}
