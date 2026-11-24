import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";

type Cell = {
  key: string;
  projects: number;
  tasks: number;
  flags: string[];
};
type Row = {
  person: { id: string; name: string; email: string; department: string };
  totals: { projects: number; tasks: number; effort_hours: string; workload_percent: number | null };
  cells: Cell[];
};
type WorkloadPayload = {
  columns: string[];
  rows: Row[];
  summary: { people: number; conflict_people: number; overload_people: number; conflicts: number };
};
type Detail = {
  day: string;
  range_start?: string;
  range_end?: string;
  items: {
    id: string;
    title: string;
    status: string;
    project: { id: string; name: string; brand: string };
    start: string;
    end: string;
    url: string;
  }[];
  overlaps: { left_id: string; right_id: string; kind: string }[];
};

type Span = "week" | "month" | "year";

function localISODate(value = new Date()) {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function weekBounds(anchor: string) {
  const monday = new Date(`${anchor}T00:00:00`);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return localISODate(day);
  });
}

function monthAnchorsForKeys(keys: string[]) {
  const months = new Set<string>();
  for (const key of keys) {
    months.add(`${key.slice(0, 7)}-01`);
  }
  return [...months];
}

function mergeWorkload(payloads: WorkloadPayload[]): WorkloadPayload {
  const columns = [...new Set(payloads.flatMap((payload) => payload.columns))].sort();
  const byPerson = new Map<string, Row>();
  for (const payload of payloads) {
    for (const row of payload.rows) {
      const existing = byPerson.get(row.person.id);
      if (!existing) {
        byPerson.set(row.person.id, { ...row, cells: [...row.cells] });
        continue;
      }
      const cellMap = new Map(existing.cells.map((cell) => [cell.key, cell]));
      for (const cell of row.cells) cellMap.set(cell.key, cell);
      existing.cells = [...cellMap.values()];
      existing.totals = {
        projects: Math.max(existing.totals.projects, row.totals.projects),
        tasks: Math.max(existing.totals.tasks, row.totals.tasks),
        effort_hours: existing.totals.effort_hours,
        workload_percent:
          existing.totals.workload_percent === null
            ? row.totals.workload_percent
            : Math.max(existing.totals.workload_percent, row.totals.workload_percent ?? 0),
      };
    }
  }
  const summary = payloads.reduce(
    (acc, payload) => ({
      people: Math.max(acc.people, payload.summary.people),
      conflict_people: Math.max(acc.conflict_people, payload.summary.conflict_people),
      overload_people: Math.max(acc.overload_people, payload.summary.overload_people),
      conflicts: Math.max(acc.conflicts, payload.summary.conflicts),
    }),
    { people: 0, conflict_people: 0, overload_people: 0, conflicts: 0 },
  );
  return { columns, rows: [...byPerson.values()], summary };
}

function formatColumnLabel(key: string, span: Span) {
  const date = new Date(`${key}T00:00:00`);
  if (span === "year") return date.toLocaleString("en", { month: "short" });
  if (span === "month") return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return date.toLocaleDateString("en-US", { weekday: "short", day: "numeric" });
}

export function OverlapExplorer() {
  const { toast } = useApp();
  const { brand, isAll } = useBrand();
  const [span, setSpan] = useState<Span>("week");
  const [anchor, setAnchor] = useState(() => localISODate());
  const [data, setData] = useState<WorkloadPayload | null>(null);
  const [selected, setSelected] = useState<{ personId: string; name: string; day: string } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  const granularity = span === "week" ? "day" : span === "month" ? "week" : "month";

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const paramsFor = (dayAnchor: string) => {
          const params = new URLSearchParams({ granularity, anchor: dayAnchor });
          if (!isAll) params.set("brand", brand);
          return params;
        };
        if (span === "week") {
          const week = weekBounds(anchor);
          const payloads = await Promise.all(
            monthAnchorsForKeys(week).map((monthAnchor) => api<WorkloadPayload>(`/workload/?${paramsFor(monthAnchor)}`)),
          );
          if (!stop) setData(mergeWorkload(payloads));
          return;
        }
        const payload = await api<WorkloadPayload>(`/workload/?${paramsFor(anchor)}`);
        if (!stop) setData(payload);
      } catch (error) {
        catchError(error, toast);
      }
    }
    load();
    return () => {
      stop = true;
    };
  }, [granularity, anchor, brand, isAll, toast, span]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let stop = false;
    const params = new URLSearchParams({
      person: selected.personId,
      day: selected.day,
      granularity: span === "week" ? "day" : span === "month" ? "week" : "month",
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
  }, [selected, span, brand, isAll, toast]);

  const columns = useMemo(() => {
    if (!data) return [];
    if (span === "week") return weekBounds(anchor);
    return data.columns;
  }, [data, span, anchor]);

  if (!data) return <div className="empty">Loading overlap explorer…</div>;

  return (
    <div className={`overlap ${selected ? "with-detail" : ""}`}>
      <div className="overlap-main">
        <div className="timeline-toolbar">
          <div className="muted">
            {data.summary.people} people · {data.summary.conflicts} conflicts · {data.summary.overload_people} overload
          </div>
          <div className="toolbar">
            <div className="segmented" role="group" aria-label="Overlap period">
              {(["week", "month", "year"] as Span[]).map((value) => (
                <button key={value} type="button" className={`btn ${span === value ? "active" : "ghost"}`} onClick={() => setSpan(value)}>
                  {value[0].toUpperCase() + value.slice(1)}
                </button>
              ))}
            </div>
            <input type="date" value={anchor} onChange={(event) => setAnchor(event.target.value)} aria-label="Anchor date" />
          </div>
        </div>

        <div className="overlap-scroll" role="grid" aria-label="Overlap explorer">
          <table className="overlap-table">
            <thead>
              <tr>
                <th scope="col">Employee / Active work</th>
                {columns.map((key) => (
                  <th key={key} scope="col">{formatColumnLabel(key, span)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => {
                const cellMap = new Map(row.cells.map((cell) => [cell.key, cell]));
                const totalProjects = row.totals.projects;
                const totalTasks = row.totals.tasks;
                const hot = totalProjects >= 5 || row.cells.some((cell) => cell.flags.includes("conflict") || cell.flags.includes("capacity_overload"));
                return (
                  <tr key={row.person.id}>
                    <th scope="row">
                      <div className="person-cell">
                        <strong>{row.person.name}</strong>
                        <span className={hot ? "load-hot" : "muted"}>
                          {plural(totalProjects, "project", "projects")} · {plural(totalTasks, "task", "tasks")}
                        </span>
                      </div>
                    </th>
                    {columns.map((key) => {
                      const cell = cellMap.get(key) || { key, projects: 0, tasks: 0, flags: [] as string[] };
                      const overlaps = cell.projects + cell.tasks;
                      const high = overlaps >= 6 || cell.flags.includes("conflict") || cell.flags.includes("capacity_overload");
                      const active = selected?.personId === row.person.id && selected.day === key;
                      return (
                        <td key={key}>
                          <button
                            type="button"
                            className={`overlap-cell ${high ? "high" : ""} ${active ? "active" : ""}`}
                            onClick={() => setSelected({ personId: row.person.id, name: row.person.name, day: key })}
                          >
                            <span
                              className="overlap-mark project"
                              style={{ width: `${Math.min(100, Math.max(cell.projects ? 12 : 0, cell.projects * 18))}%` }}
                            />
                            <span
                              className="overlap-mark task"
                              style={{ width: `${Math.min(100, Math.max(cell.tasks ? 12 : 0, cell.tasks * 12))}%` }}
                            />
                            <em>{plural(overlaps, "overlap", "overlaps")}</em>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={1 + columns.length} className="empty">No people in scope.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="cal-legend" aria-label="Overlap legend">
          <span><i style={{ background: "var(--purple)" }} /> Project activity</span>
          <span><i style={{ background: "#4C93E8" }} /> Task overlap</span>
          <span><i style={{ background: "var(--conflict-soft)", border: "1px solid var(--conflict)" }} /> High simultaneous load</span>
        </div>
      </div>

      {selected && (
        <aside className="overlap-detail" aria-label="Selected overlap">
          <div className="page-head" style={{ alignItems: "flex-start" }}>
            <div>
              <p className="lede">Selected overlap</p>
              <h2 style={{ fontSize: 18 }}>
                {formatColumnLabel(selected.day, span)} · {selected.name}
              </h2>
            </div>
            <button type="button" className="btn ghost" onClick={() => setSelected(null)}>Close</button>
          </div>
          {!detail && <div className="empty">Loading…</div>}
          {detail && (
            <>
              <div className="stat-card">
                <span className="muted">Active on this period</span>
                <b style={{ fontSize: 18 }}>
                  {plural(new Set(detail.items.map((item) => item.project.id)).size, "project", "projects")} · {plural(detail.items.length, "task", "tasks")}
                </b>
              </div>
              <h3 style={{ fontSize: 14, marginTop: 8 }}>Simultaneous projects</h3>
              <div className="overlap-list">
                {[...new Map(detail.items.map((item) => [item.project.id, item])).values()].map((item) => (
                  <div key={item.project.id} className={`overlap-item ${item.status === "revision" || item.status === "in_review" ? "warn" : ""}`}>
                    <strong>{item.project.brand} · {item.project.name}</strong>
                    <span className="muted">{item.title}</span>
                  </div>
                ))}
                {detail.items.length === 0 && <div className="muted">No overlapping assignments in this cell.</div>}
              </div>
              <Link className="btn" to="/calendar" onClick={() => setSelected(null)} style={{ marginTop: 12 }}>
                View all overlapping work
              </Link>
            </>
          )}
        </aside>
      )}
    </div>
  );
}
