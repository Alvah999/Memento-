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
  ["day", "Өдөр"],
  ["week", "Долоо хоног"],
  ["month", "Сар"],
  ["year", "Жил"],
] as const;

const LEGEND_MN: Record<string, string> = {
  density: "Нягтын дулаан зураг (тоо)",
  project_concurrency: "Төслийн зэрэгцээ",
  task_concurrency: "Ажлын зэрэгцээ",
  deadline_coincidence: "Нэг өдөр / эцсийн хугацааны давхцал",
  capacity_overload: "Багтаамжийн хэт ачаалал (>100%)",
};

function heatClass(projects: number, conflict: boolean) {
  if (conflict || projects >= 7) return "heat-high conflict";
  if (projects >= 3) return "heat-mid";
  return "";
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
      if (granularity === "week") return `Д${Math.ceil((((d.getTime() - new Date(d.getFullYear(), 0, 1).getTime()) / 86400000) + 1) / 7)}`;
      if (granularity === "year") return String(d.getFullYear());
      return d.toLocaleString("mn-MN", { month: "short" });
    });
  }, [data, granularity]);

  if (loading && !data) return <div className="card empty">Ачааллыг ачаалж байна…</div>;
  if (!data) return <div className="card empty">Ачааллын өгөгдөл алга.</div>;

  return (
    <div className={`workload ${compact ? "compact" : ""}`}>
      <div className="workload-toolbar">
        <div className="segmented" role="group" aria-label="Үе">
          {GRANULARITIES.map(([value, label]) => (
            <button key={value} type="button" className={`btn ${granularity === value ? "active" : "ghost"}`} onClick={() => setGranularity(value)}>
              {label}
            </button>
          ))}
        </div>
        <input type="date" value={anchor} onChange={(event) => setAnchor(event.target.value)} aria-label="Сонгосон өдөр" />
        <div className="workload-summary muted">
          {data.summary.people} хүн · {data.summary.conflict_people} зөрчил · {data.summary.overload_people} хэт ачаалал
        </div>
      </div>

      <div className="workload-legend" aria-label="Ачааллын тайлбар">
        {data.legend.map((item) => (
          <span key={item.id} className={`legend-item legend-${item.id}`}>
            <i />
            {LEGEND_MN[item.id] || item.label}
          </span>
        ))}
      </div>

      <div className="workload-scroll" role="grid" aria-label="Ажилтны ачааллын хүснэгт">
        <table className="workload-table">
          <thead>
            <tr>
              <th scope="col">Хүн</th>
              <th scope="col">Нийт</th>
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
                    <span title="Өвөрмөц төсөл">Т {row.totals.projects}</span>
                    <span title="Өвөрмөц ажил">А {row.totals.tasks}</span>
                    <span title="Ачааллын хувь">
                      {row.totals.workload_percent === null ? "Тодорхойгүй" : `${row.totals.workload_percent}%`}
                    </span>
                  </div>
                </td>
                {row.cells.map((cell) => {
                  const conflict = cell.flags.includes("conflict") || cell.flags.includes("capacity_overload");
                  return (
                    <td key={cell.key}>
                      <button
                        type="button"
                        className={`matrix-cell ${heatClass(cell.projects, conflict)}`}
                        title={`${cell.projects} төсөл · ${cell.tasks} ажил`}
                        onClick={() => setSelected({ personId: row.person.id, day: cell.key, name: row.person.name })}
                      >
                        <span aria-label={`${cell.projects} төсөл`}>{cell.projects} төсөл</span>
                        {conflict && <span className="conflict-dot" aria-label="Зөрчил" />}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            {data.rows.length === 0 && (
              <tr>
                <td colSpan={2 + data.columns.length} className="empty">
                  Энэ үед хүрээнд хүн алга.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <aside className="workload-drawer card" aria-label="Давхцлын дэлгэрэнгүй">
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
              Хаах
            </button>
          </div>
          {!detail && <div className="empty">Дэлгэрэнгүйг ачаалж байна…</div>}
          {detail && detail.items.length === 0 && <div className="empty">Энэ үед хуваарилагдсан ажил алга.</div>}
          {detail && detail.items.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ажил</th>
                    <th>Төсөл</th>
                    <th>Цонх</th>
                    <th>Цаг</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link to={item.url}>{item.title}</Link>
                        {item.date_only && <div className="muted">зөвхөн огнооны давхцал</div>}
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
                  Энэ үед {detail.overlaps.length} давхцлын хос илэрлээ.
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
      <span className="muted">Зөрчил</span>
      <b>{summary.conflicts}</b>
      <span className="muted">
        {summary.conflict_people} хүн · {summary.overload_people} хэт ачаалал
      </span>
    </article>
  );
}
