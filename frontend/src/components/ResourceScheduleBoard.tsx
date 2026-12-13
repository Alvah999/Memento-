import { WorkTypeIcon } from "./WorkTypeIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatMnDate } from "../ui";

export type ScheduleTask = {
  id: string;
  title: string;
  start_date: string | null;
  due_date: string;
  estimated_hours?: string | null;
  project: { id?: string; name?: string; brand: string };
  assignee: { id?: string; name: string };
};

export type SchedulePerson = {
  id: string;
  name: string;
  position?: string;
};

type Granularity = "day" | "week" | "month";
type GroupBy = "employee" | "project";

type Props = {
  tasks: ScheduleTask[];
  people?: SchedulePerson[];
  canReschedule?: boolean;
  onOpenTask: (id: string) => void;
  onReschedule?: (id: string, start: string, end: string) => Promise<void>;
};

const DAY_MS = 86_400_000;
const WEEKDAYS_MN = ["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"];
const MONTHS_MN = ["1-р сар", "2-р сар", "3-р сар", "4-р сар", "5-р сар", "6-р сар", "7-р сар", "8-р сар", "9-р сар", "10-р сар", "11-р сар", "12-р сар"];

const PASTELS = [
  { bg: "#EDE7FF", text: "#3D2A8C" },
  { bg: "#DFF3F0", text: "#1F5C4E" },
  { bg: "#FFF0DC", text: "#8A5A12" },
  { bg: "#FCE7EF", text: "#8A2F4E" },
  { bg: "#E8F1FF", text: "#274A8A" },
  { bg: "#F3EFFF", text: "#5B35C9" },
  { bg: "#EEF8E8", text: "#3F6B28" },
  { bg: "#FFF5E8", text: "#9A5B18" },
];

const CARD_H = 56;
const CARD_GAP = 6;
const ROW_PAD = 10;
const SIDE_W = 220;

function parseISO(value: string) {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

function toISO(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function startOfWeek(date: Date) {
  const next = startOfDay(date);
  next.setDate(next.getDate() - next.getDay());
  return next;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function daysBetween(a: Date, b: Date) {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY_MS);
}

function hashColor(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return PASTELS[hash % PASTELS.length];
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

function taskSpan(task: ScheduleTask) {
  const end = parseISO(task.due_date);
  const start = parseISO(task.start_date || task.due_date);
  return { start: startOfDay(start), end: startOfDay(end) };
}

function assignLanes(items: { id: string; start: Date; end: Date }[]) {
  const sorted = [...items].sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime());
  const laneEnds: Date[] = [];
  const lanes: Record<string, number> = {};
  for (const item of sorted) {
    let lane = laneEnds.findIndex((end) => end < item.start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    lanes[item.id] = lane;
  }
  return { lanes, laneCount: Math.max(1, laneEnds.length) };
}

type Column = { key: string; label: string; sub?: string; start: Date; end: Date; weekend?: boolean };

function buildColumns(anchor: Date, granularity: Granularity): Column[] {
  if (granularity === "day") {
    const start = addDays(startOfDay(anchor), -7);
    return Array.from({ length: 42 }, (_, index) => {
      const day = addDays(start, index);
      const weekend = day.getDay() === 0 || day.getDay() === 6;
      return {
        key: toISO(day),
        label: String(day.getDate()),
        sub: WEEKDAYS_MN[day.getDay()],
        start: day,
        end: day,
        weekend,
      };
    });
  }
  if (granularity === "week") {
    const start = startOfWeek(addDays(anchor, -21));
    return Array.from({ length: 16 }, (_, index) => {
      const weekStart = addDays(start, index * 7);
      const weekEnd = addDays(weekStart, 6);
      return {
        key: toISO(weekStart),
        label: `${weekStart.getDate()}`,
        sub: MONTHS_MN[weekStart.getMonth()],
        start: weekStart,
        end: weekEnd,
      };
    });
  }
  const start = startOfMonth(new Date(anchor.getFullYear(), anchor.getMonth() - 3, 1));
  return Array.from({ length: 12 }, (_, index) => {
    const month = new Date(start.getFullYear(), start.getMonth() + index, 1);
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    return {
      key: `${month.getFullYear()}-${month.getMonth()}`,
      label: MONTHS_MN[month.getMonth()],
      sub: String(month.getFullYear()),
      start: month,
      end,
    };
  });
}

function colWidth(granularity: Granularity) {
  if (granularity === "day") return 46;
  if (granularity === "week") return 88;
  return 110;
}

export function ResourceScheduleBoard({ tasks, people = [], canReschedule = false, onOpenTask, onReschedule }: Props) {
  const [granularity, setGranularity] = useState<Granularity>("day");
  const [groupBy, setGroupBy] = useState<GroupBy>("employee");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const scrollRef = useRef<HTMLDivElement>(null);
  const movedPointer = useRef(false);
  const [drag, setDrag] = useState<null | {
    id: string;
    mode: "move" | "resize-start" | "resize-end";
    originX: number;
    start: Date;
    end: Date;
    previewStart: Date;
    previewEnd: Date;
  }>(null);

  const columns = useMemo(() => buildColumns(anchor, granularity), [anchor, granularity]);
  const unit = colWidth(granularity);
  const rangeStart = columns[0]?.start || startOfDay(new Date());
  const rangeEnd = columns[columns.length - 1]?.end || rangeStart;
  const totalDays = Math.max(1, daysBetween(rangeStart, rangeEnd) + 1);
  const timelineWidth = columns.length * unit;

  const peopleMap = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);

  const groups = useMemo(() => {
    if (groupBy === "project") {
      const map = new Map<string, { id: string; name: string; subtitle: string; tasks: ScheduleTask[] }>();
      for (const task of tasks) {
        const id = task.project.id || task.project.name || task.project.brand || "project";
        const current = map.get(id) || {
          id,
          name: task.project.name || task.project.brand || "Төсөл",
          subtitle: task.project.brand,
          tasks: [],
        };
        current.tasks.push(task);
        map.set(id, current);
      }
      return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "mn"));
    }
    const map = new Map<string, { id: string; name: string; subtitle: string; tasks: ScheduleTask[] }>();
    for (const task of tasks) {
      const id = task.assignee.id || task.assignee.name || "unassigned";
      const profile = task.assignee.id ? peopleMap.get(task.assignee.id) : undefined;
      const current = map.get(id) || {
        id,
        name: task.assignee.name || "Тодорхойгүй",
        subtitle: profile?.position || "Ажилтан",
        tasks: [],
      };
      current.tasks.push(task);
      map.set(id, current);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "mn"));
  }, [tasks, groupBy, peopleMap]);

  const today = startOfDay(new Date());
  const todayOffset = daysBetween(rangeStart, today);
  const todayVisible = todayOffset >= 0 && todayOffset <= totalDays;
  const todayLeft = (todayOffset / totalDays) * timelineWidth;

  useEffect(() => {
    const node = scrollRef.current;
    if (!node || !todayVisible) return;
    const target = Math.max(0, todayLeft - node.clientWidth * 0.35);
    node.scrollLeft = target;
  }, [granularity, anchor]); // eslint-disable-line react-hooks/exhaustive-deps

  function shift(dir: -1 | 1) {
    if (granularity === "day") setAnchor((value) => addDays(value, dir * 14));
    else if (granularity === "week") setAnchor((value) => addDays(value, dir * 28));
    else setAnchor((value) => new Date(value.getFullYear(), value.getMonth() + dir * 3, 1));
  }

  function pxForDate(date: Date) {
    const clamped = Math.min(Math.max(daysBetween(rangeStart, date), 0), totalDays);
    return (clamped / totalDays) * timelineWidth;
  }

  function dragDates(current: NonNullable<typeof drag>, x: number) {
    const delta = Math.round(((x - current.originX) / timelineWidth) * totalDays);
    if (current.mode === "move") return { start: addDays(current.start, delta), end: addDays(current.end, delta) };
    if (current.mode === "resize-start") {
      const start = addDays(current.start, delta);
      return { start: start > current.end ? current.end : start, end: current.end };
    }
    const end = addDays(current.end, delta);
    return { start: current.start, end: end < current.start ? current.start : end };
  }

  async function commitDrag(x: number) {
    if (!drag || !onReschedule) {
      setDrag(null);
      return;
    }
    const dates = dragDates(drag, x);
    const start = toISO(dates.start);
    const end = toISO(dates.end);
    setDrag(null);
    if (start === toISO(drag.start) && end === toISO(drag.end)) return;
    await onReschedule(drag.id, start, end);
  }

  useEffect(() => {
    if (!drag) return;
    function onMove(event: PointerEvent) {
      setDrag((current) => {
        if (!current) return current;
        if (Math.abs(event.clientX - current.originX) > 4) movedPointer.current = true;
        const dates = dragDates(current, event.clientX);
        return { ...current, previewStart: dates.start, previewEnd: dates.end };
      });
    }
    function onUp(event: PointerEvent) {
      void commitDrag(event.clientX);
    }
    function cancel() { setDrag(null); }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [drag, timelineWidth, totalDays]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthBands = useMemo(() => {
    const bands: { key: string; label: string; left: number; width: number }[] = [];
    let cursor = 0;
    while (cursor < columns.length) {
      const col = columns[cursor];
      const label =
        granularity === "month"
          ? `${col.sub} · ${col.label}`
          : `${MONTHS_MN[col.start.getMonth()]} ${col.start.getFullYear()}`;
      let span = 1;
      while (
        cursor + span < columns.length &&
        columns[cursor + span].start.getMonth() === col.start.getMonth() &&
        columns[cursor + span].start.getFullYear() === col.start.getFullYear()
      ) {
        span += 1;
      }
      bands.push({ key: `${label}-${cursor}`, label, left: cursor * unit, width: span * unit });
      cursor += span;
    }
    return bands;
  }, [columns, granularity, unit]);

  return (
    <div className="schedule-board">
      <div className="schedule-toolbar">
        <div className="schedule-toolbar-group">
          <button type="button" className="btn ghost" onClick={() => shift(-1)} aria-label="Өмнөх">
            <ChevronLeft size={16} />
          </button>
          <button type="button" className="btn ghost" onClick={() => setAnchor(startOfDay(new Date()))}>
            Өнөөдөр
          </button>
          <button type="button" className="btn ghost" onClick={() => shift(1)} aria-label="Дараах">
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="schedule-toolbar-group segmented" role="tablist" aria-label="Хугацааны харагдац">
          {(
            [
              ["day", "Өдрөөр"],
              ["week", "Долоо хоногоор"],
              ["month", "Сараар"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={granularity === value}
              className={`btn ${granularity === value ? "active" : "ghost"}`}
              onClick={() => setGranularity(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="schedule-toolbar-group segmented" role="tablist" aria-label="Бүлэглэлт">
          {(
            [
              ["employee", "Ажилтнаар"],
              ["project", "Төслөөр"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={groupBy === value}
              className={`btn ${groupBy === value ? "active" : "ghost"}`}
              onClick={() => setGroupBy(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tasks.length === 0 ? (
        <div className="schedule-empty">Хугацаатай даалгавар алга</div>
      ) : (
        <div className="schedule-scroll" ref={scrollRef}>
          <div
            className="schedule-grid"
            style={{ width: SIDE_W + timelineWidth, gridTemplateColumns: `${SIDE_W}px ${timelineWidth}px` }}
          >
            <div className="schedule-corner sticky-left sticky-top">
              {groupBy === "employee" ? "Ажилтан" : "Төсөл"}
            </div>
            <div className="schedule-timeline-head sticky-top" style={{ width: timelineWidth }}>
              <div className="schedule-month-row" style={{ width: timelineWidth }}>
                {monthBands.map((band) => (
                  <div key={band.key} className="schedule-month-band" style={{ left: band.left, width: band.width }}>
                    {band.label}
                  </div>
                ))}
              </div>
              <div className="schedule-day-row" style={{ width: timelineWidth }}>
                {columns.map((column) => (
                  <div
                    key={column.key}
                    className={`schedule-day-cell ${column.weekend ? "is-weekend" : ""}`}
                    style={{ width: unit }}
                  >
                    <strong>{column.label}</strong>
                    {column.sub ? <span>{column.sub}</span> : null}
                  </div>
                ))}
              </div>
            </div>

            {groups.map((group) => {
              const laid = group.tasks.map((task) => {
                const span = taskSpan(task);
                const preview =
                  drag && drag.id === task.id
                    ? { start: drag.previewStart, end: drag.previewEnd }
                    : span;
                return { task, ...preview };
              });
              const { lanes, laneCount } = assignLanes(laid.map((row) => ({ id: row.task.id, start: row.start, end: row.end })));
              const rowHeight = ROW_PAD * 2 + laneCount * CARD_H + (laneCount - 1) * CARD_GAP;

              return (
                <div className="schedule-row" key={group.id} style={{ height: rowHeight }}>
                  <div className="schedule-resource sticky-left" style={{ height: rowHeight }}>
                    <div className="schedule-avatar" aria-hidden="true">
                      {initials(group.name)}
                    </div>
                    <div className="schedule-resource-text">
                      <strong className="mfp-typed-title">{groupBy==="project"&&<WorkTypeIcon kind="project"/>}{group.name}</strong>
                      <span>{group.subtitle}</span>
                    </div>
                  </div>
                  <div className="schedule-track" style={{ width: timelineWidth, height: rowHeight }}>
                    {columns.map((column) => (
                      <div
                        key={column.key}
                        className={`schedule-gridline ${column.weekend ? "is-weekend" : ""}`}
                        style={{ width: unit }}
                      />
                    ))}
                    {todayVisible && <div className="schedule-today" style={{ left: todayLeft }} />}
                    {laid.map(({ task, start, end }) => {
                      const color = hashColor(task.project.id || task.project.name || task.project.brand);
                      const left = pxForDate(start);
                      const right = pxForDate(addDays(end, 1));
                      const width = Math.max(unit * 0.85, right - left - 4);
                      const lane = lanes[task.id] || 0;
                      const top = ROW_PAD + lane * (CARD_H + CARD_GAP);
                      const hours = task.estimated_hours && Number(task.estimated_hours) > 0 ? `${task.estimated_hours}ц` : null;
                      return (
                        <div
                          key={task.id}
                          className={`schedule-card ${drag?.id === task.id ? "is-dragging" : ""}`}
                          style={{
                            left,
                            width,
                            top,
                            background: color.bg,
                            color: color.text,
                            touchAction: canReschedule && onReschedule ? "none" : undefined,
                          }}
                          title={task.title}
                          onClick={() => {
                            if (drag || movedPointer.current) {
                              movedPointer.current = false;
                              return;
                            }
                            onOpenTask(task.id);
                          }}
                          onPointerDown={(event) => {
                            if (!canReschedule || !onReschedule || event.button !== 0) return;
                            if ((event.target as HTMLElement).dataset.resize === "1") return;
                            event.preventDefault();
                            event.stopPropagation();
                            movedPointer.current = false;
                            setDrag({
                              id: task.id,
                              mode: "move",
                              originX: event.clientX,
                              start,
                              end,
                              previewStart: start,
                              previewEnd: end,
                            });
                          }}
                        >
                          <strong className="schedule-card-title mfp-typed-title"><WorkTypeIcon kind="task"/><span>{task.title}</span></strong>
                          <span className="schedule-card-meta">
                            {formatMnDate(toISO(start))} — {formatMnDate(toISO(end))}
                            {hours ? ` · ${hours}` : ""}
                          </span>
                          {canReschedule && onReschedule ? (["start", "end"] as const).map((edge) => (
                            <button
                              key={edge}
                              type="button"
                              className={`schedule-resize schedule-resize-${edge}`}
                              data-resize="1"
                              aria-label={edge === "start" ? "Эхлэх огноог өөрчлөх" : "Дуусах огноог өөрчлөх"}
                              onClick={(event) => event.stopPropagation()}
                              onPointerDown={(event) => {
                                if (event.button !== 0) return;
                                event.preventDefault();
                                event.stopPropagation();
                                setDrag({
                                  id: task.id,
                                  mode: edge === "start" ? "resize-start" : "resize-end",
                                  originX: event.clientX,
                                  start,
                                  end,
                                  previewStart: start,
                                  previewEnd: end,
                                });
                              }}
                            />
                          )) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
