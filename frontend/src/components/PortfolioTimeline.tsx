import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";

type Project = {
  id: string;
  name: string;
  status: string;
  priority: string;
  archived: boolean;
  start_date: string;
  due_date: string;
  progress: number;
  brand: { id: string; name: string; color: string };
  manager: { name: string; id: string };
};

type Scale = "month" | "quarter" | "year";

const SCALE_LABEL: Record<Scale, string> = {
  month: "Сар",
  quarter: "Улирал",
  year: "Жил",
};

function localISODate(value = new Date()) {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDay(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00`);
}

function daysBetween(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function periodWindow(scale: Scale, anchor: Date) {
  if (scale === "year") {
    const start = new Date(anchor.getFullYear(), 0, 1);
    const end = new Date(anchor.getFullYear(), 11, 31);
    const columns: Date[] = [];
    for (let month = 0; month < 12; month += 1) columns.push(new Date(anchor.getFullYear(), month, 1));
    return { start, end, columns, label: (d: Date) => d.toLocaleString("mn-MN", { month: "short" }) };
  }
  if (scale === "quarter") {
    const q = Math.floor(anchor.getMonth() / 3);
    const start = new Date(anchor.getFullYear(), q * 3, 1);
    const end = new Date(anchor.getFullYear(), q * 3 + 3, 0);
    const columns: Date[] = [];
    for (let cursor = new Date(start); cursor <= end; cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 7)) {
      columns.push(new Date(cursor));
    }
    return {
      start,
      end,
      columns,
      label: (d: Date) => d.toLocaleDateString("mn-MN", { month: "short", day: "numeric" }),
    };
  }
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const columns: Date[] = [];
  for (let day = 1; day <= end.getDate(); day += 3) columns.push(new Date(anchor.getFullYear(), anchor.getMonth(), day));
  return { start, end, columns, label: (d: Date) => String(d.getDate()) };
}

function shiftAnchor(scale: Scale, anchor: Date, direction: -1 | 1) {
  if (scale === "year") return new Date(anchor.getFullYear() + direction, 0, 1);
  if (scale === "quarter") return new Date(anchor.getFullYear(), anchor.getMonth() + direction * 3, 1);
  return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
}

function isAtRisk(project: Project, today: Date) {
  if (project.status === "done" || project.archived) return false;
  const due = parseDay(project.due_date);
  if (due < today && project.progress < 100) return true;
  if (project.priority === "urgent" || project.priority === "high") return project.progress < 80;
  return false;
}

function barGeometry(project: Project, periodStart: Date, periodEnd: Date, span: number) {
  const start = parseDay(project.start_date);
  const end = parseDay(project.due_date);
  if (end < periodStart || start > periodEnd) return null;
  const clippedStart = start < periodStart ? periodStart : start;
  const clippedEnd = end > periodEnd ? periodEnd : end;
  const left = Math.max(0, Math.min(100, (daysBetween(periodStart, clippedStart) / span) * 100));
  const width = Math.max(2, Math.min(100 - left, ((daysBetween(clippedStart, clippedEnd) + 1) / span) * 100));
  return { left, width };
}

export function PortfolioTimeline() {
  const { toast } = useApp();
  const { matches, isAll, brand } = useBrand();
  const [rows, setRows] = useState<Project[]>([]);
  const [scale, setScale] = useState<Scale>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const [selected, setSelected] = useState<string | null>(null);
  const today = useMemo(() => parseDay(localISODate()), []);

  useEffect(() => {
    api<{ results: Project[] }>("/projects/")
      .then((data) => setRows(data.results.filter((row) => !row.archived)))
      .catch((error) => catchError(error, toast));
  }, [toast]);

  const visible = useMemo(() => rows.filter((row) => matches(row.brand.name)), [rows, matches]);
  const period = useMemo(() => periodWindow(scale, anchor), [scale, anchor]);
  const span = Math.max(1, daysBetween(period.start, period.end) + 1);

  const groups = useMemo(() => {
    const map = new Map<string, Project[]>();
    for (const row of visible) {
      const key = row.brand.name;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return [...map.entries()].map(([name, projects]) => ({
      name,
      projects: projects.sort((a, b) => a.start_date.localeCompare(b.start_date)),
    }));
  }, [visible]);

  const active = visible.filter((row) => row.status === "in_progress" || row.status === "planned" || row.status === "in_review").length;
  const atRisk = visible.filter((row) => isAtRisk(row, today)).length;
  const taskEstimate = visible.reduce((sum, row) => sum + Math.max(1, Math.round((row.progress || 0) / 10) + 3), 0);

  return (
    <div className="timeline">
      <div className="timeline-toolbar">
        <div className="muted">
          {isAll ? "Бүх брэнд" : brand} · {active} идэвхтэй төсөл · ~{taskEstimate} ажил · {atRisk} эрсдэлтэй
        </div>
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Хуваарийн хэмжээ">
            {(["month", "quarter", "year"] as Scale[]).map((value) => (
              <button key={value} type="button" className={`btn ${scale === value ? "active" : "ghost"}`} onClick={() => setScale(value)}>
                {SCALE_LABEL[value]}
              </button>
            ))}
          </div>
          <button type="button" className="btn ghost" onClick={() => setAnchor(shiftAnchor(scale, anchor, -1))}>←</button>
          <button type="button" className="btn ghost" onClick={() => setAnchor(new Date())}>Өнөөдөр</button>
          <button type="button" className="btn ghost" onClick={() => setAnchor(shiftAnchor(scale, anchor, 1))}>→</button>
        </div>
      </div>

      <div className="timeline-scroll" role="grid" aria-label="Портфолио хуваарь">
        <div className="timeline-head">
          <div className="timeline-label">Төсөл / Хариуцагч</div>
          <div className="timeline-scale" style={{ gridTemplateColumns: `repeat(${period.columns.length}, minmax(36px, 1fr))` }}>
            {period.columns.map((column) => (
              <div key={column.toISOString()} className="muted">{period.label(column)}</div>
            ))}
          </div>
        </div>

        {groups.map((group) => (
          <div key={group.name} className="timeline-group">
            <div className="timeline-group-title">{group.name}</div>
            {group.projects.map((project) => {
              const geometry = barGeometry(project, period.start, period.end, span);
              const risk = isAtRisk(project, today);
              const progress = Math.max(0, Math.min(100, project.progress || 0));
              return (
                <button
                  key={project.id}
                  type="button"
                  className={`timeline-row ${selected === project.id ? "selected" : ""}`}
                  onClick={() => setSelected(project.id)}
                >
                  <div className="timeline-meta">
                    <strong>{project.name}</strong>
                    <span className="muted">{project.manager.name}</span>
                  </div>
                  <div className="timeline-track">
                    {geometry && (
                      <div className={`timeline-bar ${risk ? "risk" : ""}`} style={{ left: `${geometry.left}%`, width: `${geometry.width}%` }}>
                        <span style={{ width: `${progress}%` }} />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ))}
        {groups.length === 0 && <div className="empty">Энэ брэндийн хүрээнд төсөл алга.</div>}
      </div>

      <p className="muted timeline-legend">Нил ягаан = явц · Ягаан = эрсдэл · Төсөл сонгоод дэлгэрэнгүйг нээнэ</p>
      {selected && (
        <div className="timeline-selected">
          <Link className="btn" to={`/projects/${selected}`}>Төслийн дэлгэрэнгүй</Link>
        </div>
      )}
    </div>
  );
}
