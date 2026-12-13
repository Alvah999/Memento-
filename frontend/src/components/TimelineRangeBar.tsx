import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { formatYyMmDd } from "../lib/displayDate";
import { shiftDay, shiftRange } from "../lib/calendarOccupancy";

export type Schedule = { start: string; due: string };
type Edge = "move" | "start" | "due";

export { shiftDay, shiftRange };

export function TimelineRangeBar({ dates, position, days, enabled, onSave, handles, children, ...workAttrs }: {
  dates: Schedule;
  position: (range: Schedule) => CSSProperties;
  days: number;
  enabled: boolean;
  onSave: (range: Schedule, previous: Schedule) => Promise<void>;
  handles?: { start?: boolean; due?: boolean };
  children: ReactNode;
  "data-work-status"?: string;
  "data-work-kind"?: string;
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
      {...workAttrs}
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
      {preview && (preview.start !== dates.start || preview.due !== dates.due) ? (
        <span className="mementos-timeline-bar-meta">{formatYyMmDd(preview.start)}–{formatYyMmDd(preview.due)}</span>
      ) : null}
      {enabled && (["start", "due"] as const).filter((edge) => handles?.[edge] !== false).map((edge) => (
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
