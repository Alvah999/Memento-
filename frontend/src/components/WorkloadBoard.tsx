import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";
import { OverlapExplorer } from "./OverlapExplorer";

type Cell = {
  key: string;
  projects: number;
  tasks: number;
  effort_hours: string;
  workload_percent: number | null;
  flags: string[];
};
type Row = {
  person: { id: string; name: string; email: string; department: string; weekly_hours: number };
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
    estimated_hours: string;
    url: string;
  }[];
  overlaps: { left_id: string; right_id: string; kind: string }[];
};

type Scale = "day" | "month" | "year";

const WEEKDAYS = ["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"];

function localISODate(value = new Date()) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function pct(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

function hours(value: string | undefined) {
  if (!value) return "0ц";
  const num = Number(value);
  if (Number.isNaN(num)) return `${value}ц`;
  return `${num % 1 === 0 ? num : num.toFixed(1)}ц`;
}

export function WorkloadBoard() {
  const { toast } = useApp();
  const { brand, isAll } = useBrand();
  const [scale, setScale] = useState<Scale>("month");
  const [anchor, setAnchor] = useState(() => localISODate());
  const [data, setData] = useState<WorkloadPayload | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showOverlap, setShowOverlap] = useState(false);

  const granularity = scale === "day" ? "day" : scale === "year" ? "year" : "month";
  // For month calendar grid we need day cells of the anchor month
  const fetchGranularity = scale === "month" ? "day" : granularity;

  useEffect(() => {
    let stop = false;
    const params = new URLSearchParams({ granularity: fetchGranularity, anchor });
    if (!isAll) params.set("brand", brand);
    api<WorkloadPayload>(`/workload/?${params}`)
      .then((payload) => {
        if (stop) return;
        setData(payload);
        setPersonId((current) => current && payload.rows.some((row) => row.person.id === current) ? current : payload.rows[0]?.person.id || null);
      })
      .catch((error) => catchError(error, toast));
    return () => {
      stop = true;
    };
  }, [fetchGranularity, anchor, brand, isAll, toast]);

  const person = useMemo(() => data?.rows.find((row) => row.person.id === personId) || null, [data, personId]);

  useEffect(() => {
    if (!personId || !selectedDay) {
      setDetail(null);
      return;
    }
    let stop = false;
    const params = new URLSearchParams({
      person: personId,
      day: selectedDay,
      granularity: scale === "year" ? "year" : scale === "month" ? "day" : "day",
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
  }, [personId, selectedDay, scale, brand, isAll, toast]);

  const monthCells = useMemo(() => {
    if (!person || scale !== "month") return [];
    const base = new Date(`${anchor}T00:00:00`);
    const year = base.getFullYear();
    const month = base.getMonth();
    const first = new Date(year, month, 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    const cellMap = new Map(person.cells.map((cell) => [cell.key, cell]));
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      const key = localISODate(date);
      return {
        key,
        date,
        inMonth: date.getMonth() === month,
        cell: cellMap.get(key),
      };
    });
  }, [person, scale, anchor]);

  if (!data) return <div className="empty">…</div>;

  return (
    <div className={`workload-board ${showOverlap ? "overlap-open" : ""}`}>
      <div className="workload-toolbar">
        <div className="segmented" role="group" aria-label="Үе">
          {(["day", "month", "year"] as Scale[]).map((value) => (
            <button key={value} type="button" className={`btn ${scale === value ? "active" : "ghost"}`} onClick={() => { setScale(value); setSelectedDay(null); }}>
              {value === "day" ? "Өдөр" : value === "month" ? "Сар" : "Жил"}
            </button>
          ))}
        </div>
        <input type="date" value={anchor} onChange={(event) => setAnchor(event.target.value)} aria-label="Өдөр" />
        <button type="button" className={`btn ${showOverlap ? "active" : "ghost"}`} onClick={() => setShowOverlap((value) => !value)}>
          Давхцал{data.summary.conflicts ? ` · ${data.summary.conflicts}` : ""}
        </button>
      </div>

      {showOverlap ? (
        <OverlapExplorer embedded scale={scale === "year" ? "year" : "day"} anchorDate={anchor} />
      ) : (
        <div className="workload-layout">
          <aside className="workload-people" aria-label="Хүмүүс">
            {data.rows.map((row) => {
              const hot = (row.totals.workload_percent || 0) > 100 || row.cells.some((cell) => cell.flags.includes("conflict") || cell.flags.includes("capacity_overload"));
              return (
                <button
                  key={row.person.id}
                  type="button"
                  className={`workload-person ${personId === row.person.id ? "active" : ""} ${hot ? "hot" : ""}`}
                  onClick={() => { setPersonId(row.person.id); setSelectedDay(null); }}
                >
                  <strong>{row.person.name}</strong>
                  <span>{hours(row.totals.effort_hours)} · {pct(row.totals.workload_percent)}</span>
                  <em>{row.totals.tasks} ажил</em>
                </button>
              );
            })}
            {data.rows.length === 0 && <div className="empty">Хүн алга</div>}
          </aside>

          <div className="workload-main">
            {!person && <div className="empty">Хүн сонгоно уу</div>}
            {person && scale === "day" && (
              <DayPanel
                personId={person.person.id}
                anchor={anchor}
                brand={brand}
                isAll={isAll}
                toast={toast}
                summaryCell={person.cells.find((cell) => cell.key === anchor)}
              />
            )}
            {person && scale === "month" && (
              <div className="cal cal-large workload-cal">
                {WEEKDAYS.map((day) => (
                  <strong key={day} className="muted cal-weekday">{day}</strong>
                ))}
                {monthCells.map((cell) => (
                  <button
                    key={cell.key}
                    type="button"
                    className={`day workload-day ${cell.inMonth ? "" : "out"} ${selectedDay === cell.key ? "selected" : ""}`}
                    onClick={() => setSelectedDay(cell.key)}
                  >
                    <b>{cell.date.getDate()}</b>
                    <span className="wl-hours">{hours(cell.cell?.effort_hours || "0")}</span>
                    <span className={`wl-pct ${(cell.cell?.workload_percent || 0) > 100 ? "over" : ""}`}>{pct(cell.cell?.workload_percent ?? 0)}</span>
                    {(cell.cell?.flags.includes("conflict") || cell.cell?.flags.includes("capacity_overload")) && <i className="conflict-dot" />}
                  </button>
                ))}
              </div>
            )}
            {person && scale === "year" && (
              <div className="workload-year">
                {person.cells.map((cell) => {
                  const d = new Date(`${cell.key}T00:00:00`);
                  return (
                    <button
                      key={cell.key}
                      type="button"
                      className={`workload-year-cell ${selectedDay === cell.key ? "selected" : ""}`}
                      onClick={() => setSelectedDay(cell.key)}
                    >
                      <strong>{d.toLocaleString("mn-MN", { month: "short" })}</strong>
                      <span>{hours(cell.effort_hours)}</span>
                      <span className={(cell.workload_percent || 0) > 100 ? "over" : ""}>{pct(cell.workload_percent)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {person && selectedDay && (
              <div className="workload-detail" ref={(node) => node?.scrollIntoView({ behavior: "smooth", block: "nearest" })}>
                <div className="page-head" style={{ alignItems: "center" }}>
                  <h2 style={{ fontSize: 16 }}>{selectedDay}</h2>
                  <button type="button" className="btn ghost" onClick={() => setSelectedDay(null)}>Хаах</button>
                </div>
                {!detail && <div className="empty">…</div>}
                {detail && (
                  <div className="cal-task-list">
                    {detail.items.map((item) => (
                      <Link key={item.id} className="cal-task" to={item.url}>
                        <strong>{item.title}</strong>
                        <span className="muted">{item.project.name} · {hours(item.estimated_hours)}</span>
                      </Link>
                    ))}
                    {detail.items.length === 0 && <div className="empty">Ажил алга</div>}
                    {detail.overlaps.length > 0 && (
                      <div className="workload-overlap-note">{detail.overlaps.length} давхцал</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function DayPanel({
  personId,
  anchor,
  brand,
  isAll,
  toast,
  summaryCell,
}: {
  personId: string;
  anchor: string;
  brand: string;
  isAll: boolean;
  toast: (text: string, bad?: boolean) => void;
  summaryCell?: Cell;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  useEffect(() => {
    let stop = false;
    const params = new URLSearchParams({ person: personId, day: anchor, granularity: "day" });
    if (!isAll) params.set("brand", brand);
    api<Detail>(`/workload/detail/?${params}`)
      .then((payload) => {
        if (!stop) setDetail(payload);
      })
      .catch((error) => catchError(error, toast));
    return () => {
      stop = true;
    };
  }, [personId, anchor, brand, isAll, toast]);

  return (
    <div className="workload-day-panel">
      <div className="workload-day-stats">
        <strong>{hours(summaryCell?.effort_hours || "0")}</strong>
        <span className={(summaryCell?.workload_percent || 0) > 100 ? "over" : ""}>{pct(summaryCell?.workload_percent ?? 0)}</span>
      </div>
      {!detail && <div className="empty">…</div>}
      {detail && (
        <div className="cal-task-list">
          {detail.items.map((item) => (
            <Link key={item.id} className="cal-task" to={item.url}>
              <strong>{item.title}</strong>
              <span className="muted">{item.project.name} · {hours(item.estimated_hours)}</span>
            </Link>
          ))}
          {detail.items.length === 0 && <div className="empty">Ажил алга</div>}
        </div>
      )}
    </div>
  );
}
