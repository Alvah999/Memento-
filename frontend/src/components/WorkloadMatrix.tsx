import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";

type Cell = {
  key: string;
  projects: number;
  tasks: number;
  effort_hours: string;
  workload_percent: number | null;
  density: number;
  flags: string[];
};
type Row = {
  person: { id: string; name: string; email: string; department: string; weekly_hours: number };
  totals: { projects: number; tasks: number; effort_hours: string; workload_percent: number | null };
  cells: Cell[];
};
type WorkloadPayload = {
  granularity: string;
  columns: string[];
  legend: { id: string; label: string }[];
  summary: { people: number; conflict_people: number; overload_people: number; conflicts: number };
  rows: Row[];
};
type Detail = {
  day: string;
  granularity?: string;
  range_start?: string;
  range_end?: string;
  items: {
    id: string;
    title: string;
    status: string;
    project: { id: string; name: string; brand: string };
    start: string;
    end: string;
    estimated_hours: string;
    date_only: boolean;
    url: string;
  }[];
  overlaps: { left_id: string; right_id: string; kind: string }[];
};

const GRANULARITIES = [
  ["day", "Day"],
  ["week", "Week"],
  ["month", "Month"],
  ["year", "Year"],
] as const;

function heat(density: number, conflict: boolean) {
  if (conflict) return "var(--conflict-soft)";
  if (density <= 0) return "transparent";
  const alpha = Math.min(0.55, 0.08 + density * 0.4);
  return `rgba(113, 72, 216, ${alpha})`;
}

function localISODate(value = new Date()) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function WorkloadMatrix({ compact = false }: { compact?: boolean }) {
  const { toast } = useApp();
  const { brand, isAll } = useBrand();
  const [granularity, setGranularity] = useState<(typeof GRANULARITIES)[number][0]>("month");
  const [anchor, setAnchor] = useState(() => localISODate());
  const [data, setData] = useState<WorkloadPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<{ personId: string; day: string; name: string } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  useEffect(() => {
    let stop = false;
    setLoading(true);
    const params = new URLSearchParams({ granularity, anchor });
    if (!isAll) params.set("brand", brand);
    api<WorkloadPayload>(`/workload/?${params}`)
      .then((payload) => {
        if (!stop) setData(payload);
      })
      .catch((error) => catchError(error, toast))
      .finally(() => {
        if (!stop) setLoading(false);
      });
    return () => {
      stop = true;
    };
  }, [granularity, anchor, brand, isAll, toast]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let stop = false;
    const params = new URLSearchParams({
      person: selected.personId,
      day: selected.day,
      granularity,
    });
    if (!isAll) params.set("brand", brand);
    api<Detail>(`/workload/detail/?${params}`)
      .then((payload) => {
        if (!stop) setDetail(payload);
      })
      .catch((error) => catchError(error, toast));
    return () => {
      stop = true;
    };
  }, [selected, granularity, brand, isAll, toast]);

  const columnLabels = useMemo(() => {
    if (!data) return [];
    return data.columns.map((key) => {
      const d = new Date(`${key}T00:00:00`);
      if (granularity === "day") return String(d.getDate());
      if (granularity === "week") return `W${Math.ceil((((d.getTime() - new Date(d.getFullYear(), 0, 1).getTime()) / 86400000) + 1) / 7)}`;
      if (granularity === "year") return String(d.getFullYear());
      return d.toLocaleString("en", { month: "short" });
    });
  }, [data, granularity]);

  if (loading && !data) return <div className="card empty">Loading workload…</div>;
  if (!data) return <div className="card empty">Workload data unavailable.</div>;

  return (
    <div className={`workload ${compact ? "compact" : ""}`}>
      <div className="workload-toolbar">
        <div className="toolbar">
          {GRANULARITIES.map(([value, label]) => (
            <button key={value} type="button" className={`btn ${granularity === value ? "" : "ghost"}`} onClick={() => setGranularity(value)}>
              {label}
            </button>
          ))}
        </div>
        <input type="date" value={anchor} onChange={(event) => setAnchor(event.target.value)} aria-label="Anchor date" />
        <div className="workload-summary muted">
          {data.summary.people} people · {data.summary.conflict_people} conflict · {data.summary.overload_people} overload
        </div>
      </div>

      <div className="workload-legend" aria-label="Workload legend">
        {data.legend.map((item) => (
          <span key={item.id} className={`legend-item legend-${item.id}`}>
            <i />
            {item.label}
          </span>
        ))}
      </div>

      <div className="workload-scroll" role="grid" aria-label="Employee workload matrix">
        <table className="workload-table">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Totals</th>
              {columnLabels.map((label, index) => (
                <th key={data.columns[index]} scope="col">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.person.id}>
                <th scope="row">
                  <div className="person-cell">
                    <strong>{row.person.name}</strong>
                    <span className="muted">{row.person.department || row.person.email}</span>
                  </div>
                </th>
                <td>
                  <div className="totals-cell">
                    <span title="Unique projects">P {row.totals.projects}</span>
                    <span title="Unique tasks">T {row.totals.tasks}</span>
                    <span title="Workload percent">
                      {row.totals.workload_percent === null ? "Unknown" : `${row.totals.workload_percent}%`}
                    </span>
                  </div>
                </td>
                {row.cells.map((cell) => {
                  const conflict = cell.flags.includes("conflict") || cell.flags.includes("capacity_overload");
                  return (
                    <td key={cell.key}>
                      <button
                        type="button"
                        className={`matrix-cell ${conflict ? "conflict" : ""}`}
                        style={{ background: heat(cell.density, conflict) }}
                        title={`${cell.projects} projects · ${cell.tasks} tasks`}
                        onClick={() => setSelected({ personId: row.person.id, day: cell.key, name: row.person.name })}
                      >
                        <span className="count-p" aria-label={`${cell.projects} projects`}>
                          {cell.projects}
                        </span>
                        <span className="sep">/</span>
                        <span className="count-t" aria-label={`${cell.tasks} tasks`}>
                          {cell.tasks}
                        </span>
                        {conflict && <span className="conflict-dot" aria-label="Conflict" />}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            {data.rows.length === 0 && (
              <tr>
                <td colSpan={2 + data.columns.length} className="empty">
                  No people in scope for this period.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <aside className="workload-drawer card" aria-label="Overlap details">
          <div className="page-head" style={{ alignItems: "center" }}>
            <div>
              <p className="muted">{selected.name}</p>
              <h2>
                {detail?.range_start && detail?.range_end && detail.range_start !== detail.range_end
                  ? `${detail.range_start} → ${detail.range_end}`
                  : selected.day}
              </h2>
            </div>
            <button type="button" className="btn ghost" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>
          {!detail && <div className="empty">Loading details…</div>}
          {detail && detail.items.length === 0 && <div className="empty">No scheduled assignments in this period.</div>}
          {detail && detail.items.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Project</th>
                    <th>Window</th>
                    <th>Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link to={item.url}>{item.title}</Link>
                        {item.date_only && <div className="muted">date-only coincidence</div>}
                      </td>
                      <td>
                        {item.project.name}
                        <div className="muted">{item.project.brand}</div>
                      </td>
                      <td>
                        {item.start} → {item.end}
                      </td>
                      <td>{item.estimated_hours}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {detail.overlaps.length > 0 && (
                <p className="muted" style={{ marginTop: 10 }}>
                  {detail.overlaps.length} overlap pair(s) detected for this period.
                </p>
              )}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

export function WorkloadKpiCard() {
  const { toast } = useApp();
  const { brand, isAll } = useBrand();
  const [summary, setSummary] = useState<{ conflict_people: number; overload_people: number; conflicts: number } | null>(null);
  useEffect(() => {
    const params = new URLSearchParams({ granularity: "month", anchor: localISODate() });
    if (!isAll) params.set("brand", brand);
    api<WorkloadPayload>(`/workload/?${params}`)
      .then((payload) => setSummary(payload.summary))
      .catch((error) => catchError(error, toast));
  }, [brand, isAll, toast]);
  if (!summary) return null;
  return (
    <article className="card kpi">
      <span className="muted">Conflicts</span>
      <b>{summary.conflicts}</b>
      <span className="muted">
        {summary.conflict_people} people · {summary.overload_people} overload
      </span>
    </article>
  );
}
