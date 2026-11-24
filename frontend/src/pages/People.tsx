import { useEffect, useState } from "react";
import { api, roleLabel } from "../api";
import { WorkloadMatrix } from "../components/WorkloadMatrix";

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
      <div className="page-head"><div><p className="muted">Албан тушаал нь системийн эрх биш</p><h1>Ажилтан</h1></div></div>
      <div className="grid-2">
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Нэр</th><th>Албан тушаал</th><th>Эрх</th><th>Нээлттэй</th><th>Ачаалал</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}<div className="muted">{row.email}</div></td>
                  <td>{row.position}<div className="muted">{row.department}</div></td>
                  <td>{roleLabel[row.role] || row.role}</td>
                  <td>{row.open_tasks}</td>
                  <td>
                    {row.workload_percent === null ? "Тодорхойгүй" : `${row.workload_percent}%`}
                    {row.workload_percent !== null && row.workload_percent > 100 ? " · хэт ачаалал" : ""}
                    <div className="barline"><span style={{ width: `${Math.min(row.workload_percent || 0, 100)}%`, background: (row.workload_percent || 0) > 100 ? "#9f1239" : undefined }} /></div>
                  </td>
                </tr>
              ))}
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
        <p className="eyebrow">PPL · Workload Summary</p>
        <h2>People × period</h2>
        <p className="muted">Unique projects, tasks, planned hours and Unknown capacity by period. Pink = conflict risk only.</p>
        <WorkloadMatrix />
      </section>
    </div>
  );
}
