/** Product scheduling timezone (unless org settings override). */
export const SCHEDULE_TZ = "Asia/Ulaanbaatar";

const pad = (n: number) => String(n).padStart(2, "0");

/** Calendar parts for an instant in SCHEDULE_TZ. */
export function zonedParts(iso: string, timeZone = SCHEDULE_TZ): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  // Date-only anchors stay on that calendar day (no UTC midnight shift).
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [year, month, day] = iso.split("-").map(Number);
    return { year, month, day, hour: 0, minute: 0 };
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { year: 1970, month: 1, day: 1, hour: 0, minute: 0 };
  }
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

export function toZonedDateTimeInput(iso: string, timeZone = SCHEDULE_TZ) {
  const p = zonedParts(iso, timeZone);
  return {
    day: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    time: `${pad(p.hour)}:${pad(p.minute)}`,
  };
}

/**
 * Build an ISO timestamptz for a local wall time in SCHEDULE_TZ.
 * Uses the zone's offset on that calendar day (handles +08 / DST-less UB).
 */
export function localWallToIso(day: string, time: string, timeZone = SCHEDULE_TZ): string {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  // Probe noon UTC on that day to read the zone offset without date wrap ambiguity.
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const inZone = zonedParts(probe.toISOString(), timeZone);
  const asUtc = Date.UTC(inZone.year, inZone.month - 1, inZone.day, inZone.hour, inZone.minute, 0);
  const offsetMs = asUtc - probe.getTime();
  const wallUtc = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0) - offsetMs;
  return new Date(wallUtc).toISOString();
}
