import { useRef, useState, type CSSProperties, type ReactNode } from "react";

export type Schedule = { start: string; due: string };
type Edge = "move" | "start" | "due";

export function shiftDay(day: string, delta: number): string {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function shiftRange(range: Schedule, mode: Edge, delta: number): Schedule {
  const start = mode === "due" ? range.start : shiftDay(range.start, delta);
  const due = mode === "start" ? range.due : shiftDay(range.due, delta);
  if (start <= due) return { start, due };
  return mode === "start" ? { start: due, due } : { start, due: start };
}

export function TimelineRangeBar({ dates, position, days, enabled, onSave, children }: {
  dates: Schedule;
  position: (range: Schedule) => CSSProperties;
  days: number;
  enabled: boolean;
  onSave: (range: Schedule, previous: Schedule) => Promise<void>;
  children: ReactNode;
}) {
  const state = useRef<{ pointer: number; x: number; width: number; mode: Edge; dates: Schedule } | null>(null);
  const lock = useRef(false);
  const [preview, setPreview] = useState<Schedule | null>(null);

  function previewAt(x: number) {
    const input = state.current!;
    return shiftRange(input.dates, input.mode, Math.round((x - input.x) * days / input.width));
  }

  async function commit(next: Schedule, previous: Schedule) {
    if (lock.current || (next.start === previous.start && next.due === previous.due)) return;
    lock.current = true;
    try { await onSave(next, previous); } finally { lock.current = false; }
  }

  return (
    <span className="mementos-timeline-bar" style={{ ...position(preview ?? dates), touchAction: enabled ? "none" : undefined }}
      data-schedule-start={(preview ?? dates).start} data-schedule-due={(preview ?? dates).due}
      onPointerDown={(event) => {
        if (!enabled || lock.current || event.button !== 0) return;
        const width = event.currentTarget.parentElement?.clientWidth;
        if (!width) return;
        const mode = (event.target as HTMLElement).closest<HTMLElement>("[data-date-edge]")?.dataset.dateEdge as Edge | undefined;
        state.current = { pointer: event.pointerId, x: event.clientX, width, mode: mode ?? "move", dates };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (state.current?.pointer === event.pointerId) setPreview(previewAt(event.clientX));
      }}
      onPointerUp={(event) => {
        if (state.current?.pointer !== event.pointerId) return;
        const next = previewAt(event.clientX);
        const previous = state.current.dates;
        state.current = null;
        setPreview(null);
        void commit(next, previous);
      }}
      onPointerCancel={() => { state.current = null; setPreview(null); }}
      onLostPointerCapture={() => { state.current = null; setPreview(null); }}>
      {children}
      {enabled && (["start", "due"] as const).map((edge) => (
        <button key={edge} type="button" data-date-edge={edge} className="timeline-date-handle"
          aria-label={edge === "start" ? "Эхлэх огноог өөрчлөх" : "Дуусах огноог өөрчлөх"}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            void commit(shiftRange(dates, edge, event.key === "ArrowLeft" ? -1 : 1), dates);
          }}
        />
      ))}
    </span>
  );
}
