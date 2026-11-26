import { useEffect, useState } from "react";
import { api } from "../api";
import { WorkloadMatrix } from "../components/WorkloadMatrix";
import { mn, roleLabel } from "../lib/mn";

type Person = {
  id: string;
  name: string;
  email: string;
  position: string;
  department: string;
  employment_status: string;
  skills: string;
  open_tasks: number;
  done_tasks: number;
  workload_percent: number | null;
  role: string;
};
type Team = { id: string; name: string; members: { name: string }[] };

export function PeoplePage() {
  const [rows, setRows] = useState<Person[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  useEffect(() => {
    api<{ results: Person[]; teams: Team[] }>("/people/").then((data) => {
      setRows(data.results);
      setTeams(data.teams);
    });
  }, []);
  return (
    <div className="page">
      <div className="page-head"><h1>{mn.nav.workload}</h1></div>
      <div className="grid-2">
        <div className="card table-wrap">
          <table>
            <thead><tr><th>{mn.field.name}</th><th>Албан тушаал</th><th>Эрх</th><th>{mn.nav.tasks}</th><th>{mn.nav.workload}</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}<div className="muted">{row.email}</div></td>
                  <td>{row.position}<div className="muted">{row.department}</div></td>
                  <td>{roleLabel[row.role] || row.role}</td>
                  <td>{row.open_tasks}</td>
                  <td>
                    {row.workload_percent === null ? mn.label.unknown : `${row.workload_percent}%`}
                    {row.workload_percent !== null && row.workload_percent > 100 ? " · хэтэрсэн" : ""}
                    <div className="barline"><span style={{ width: `${Math.min(row.workload_percent || 0, 100)}%`, background: (row.workload_percent || 0) > 100 ? "#9f1239" : undefined }} /></div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="empty">{mn.empty.people}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Баг</h2>
          {teams.map((team) => (
            <p key={team.id}><b>{team.name}</b> · {team.members.map((member) => member.name).join(", ")}</p>
          ))}
        </div>
      </div>
      <section className="panel-surface">
        <h2>{mn.nav.workload}</h2>
        <WorkloadMatrix />
      </section>
    </div>
  );
}
