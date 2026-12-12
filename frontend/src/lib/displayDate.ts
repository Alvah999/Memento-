/** User-facing absolute dates. Storage and `<input type="date">` values stay ISO. */
const ZONE = "Asia/Ulaanbaatar";

function zonedParts(value: string): { year: string; month: string; day: string; time: string } | null {
  const date = new Date(value.includes("T") ? value : value.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE,
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return { year: pick("year"), month: pick("month"), day: pick("day"), time: `${pick("hour")}:${pick("minute")}` };
}

/** YY.MM.DD. A date-only string is not parsed, so it cannot shift across a timezone. */
export function formatYyMmDd(value: string | null | undefined): string {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return `${value.slice(2, 4)}.${value.slice(5, 7)}.${value.slice(8, 10)}`;
  }
  if (/^\d{4}-\d{2}$/.test(value)) return `${value.slice(2, 4)}.${value.slice(5, 7)}`;
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(value)) {
    const parts = zonedParts(value);
    return parts ? `${parts.year}.${parts.month}.${parts.day}` : value;
  }
  return value;
}

/** YY.MM.DD HH:mm in Asia/Ulaanbaatar. */
export function formatYyMmDdTime(value: string | null | undefined): string {
  if (!value) return "";
  const parts = zonedParts(value);
  if (!parts) return formatYyMmDd(value);
  return `${parts.year}.${parts.month}.${parts.day} ${parts.time}`;
}
