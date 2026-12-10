import { useEffect, useRef, useState } from "react";
import { useLocale } from "../lib/i18n";
import { useApp } from "../App";
import { KpiPuppy } from "../components/KpiPuppy";
import { LivingClock } from "../components/LivingClock";
import { callRpc } from "../lib/supabase/rpc";
import { localWallToIso, toZonedDateTimeInput } from "../lib/timezone";
import { attendanceData, kpiData, type AttendanceWorkspace, type KpiWorkspace } from "../lib/workspace";

const currentMonth = () => toZonedDateTimeInput(new Date().toISOString()).day.slice(0, 7);
const labels = {
  mn: { in: "Ирц бүртгэх", out: "Явц бүртгэх", inactive: "Ирцийн бодлого идэвхгүй байна.", location: "Байршлын зөвшөөрөл шаардлагатай.", week: "7 хоног", month: "Сар", correction: "Залруулга хүсэх", submitted: "Хүсэлт илгээгдсэн", hours: "Ажилласан цаг", breakdown: "Задаргаа", task: "Ажлын оноо", attendance: "Ирцийн оноо", overdue: "Хоцорсон даалгавар", impact: "Тайлангийн үнэлгээ", late: "Хоцорсон минут", absent: "Тасалсан өдөр", noKpi: "Гүйцэтгэлийн бодлого идэвхгүй байна.", partial: "Зарим оноо энэ сард бэлэн болоогүй байна.", arrival: "Ирсэн", departure: "Явсан" },
  en: { in: "Clock in", out: "Clock out", inactive: "Attendance policy is inactive.", location: "Location permission is required.", week: "Week", month: "Month", correction: "Request correction", submitted: "Correction submitted", hours: "Hours worked", breakdown: "Breakdown", task: "Work score", attendance: "Attendance score", overdue: "Overdue tasks", impact: "Report impact", late: "Minutes late", absent: "Absent days", noKpi: "KPI policy is inactive.", partial: "Some scores are not ready for this month yet.", arrival: "Arrival", departure: "Departure" },
};

export function AttendanceAction({ data, reload }: { data: AttendanceWorkspace; reload: () => void }) {
  const { locale } = useLocale();
  const copy = labels[locale];
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState<{ day: string; prior: AttendanceWorkspace["last_action"]; action: "clock_in" | "clock_out" }>();
  const request = useRef<{ id: string; day: string; action: "clock_in" | "clock_out" }>();
  const pendingRef = useRef(false);
  useEffect(() => {
    if (confirmed && (confirmed.day !== data.today || confirmed.action === data.last_action)) setConfirmed(undefined);
  }, [confirmed, data.today, data.last_action]);
  if (!data.active) return null;
  const lastAction = confirmed?.day === data.today && confirmed.prior === data.last_action ? confirmed.action : data.last_action;
  const action = lastAction === "clock_in" ? "clock_out" : "clock_in";
  async function clock() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    if (!request.current || request.current.day !== data.today || request.current.action !== action) {
      request.current = { id: crypto.randomUUID(), day: data.today, action };
    }
    try {
      const coords = data.requires_location ? await new Promise<GeolocationCoordinates>((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error(copy.location));
        navigator.geolocation.getCurrentPosition(({ coords }) => resolve(coords), () => reject(new Error(copy.location)),
          { maximumAge: 0, timeout: 12000, enableHighAccuracy: true });
      }) : null;
      await callRpc("rpc_attendance_clock", {
        p_id: request.current.id, p_action: action, p_latitude: coords?.latitude, p_longitude: coords?.longitude, p_accuracy: coords?.accuracy,
      });
      request.current = undefined;
      setConfirmed({ day: data.today, prior: data.last_action, action });
      reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }
  return <><button type="button" className="btn primary" onClick={() => void clock()} disabled={pending} aria-busy={pending}>
    {action === "clock_in" ? copy.in : copy.out}
  </button>{error && <p role="alert">{error}</p>}</>;
}

function dayHours(day: string, events: AttendanceWorkspace["events"]) {
  let opened: AttendanceWorkspace["events"][number] | undefined;
  let elapsed = 0;
  for (const event of events) {
    if (event.action === "clock_in") opened = event;
    if (event.action === "clock_out" && opened) {
      const start = Date.parse(opened.at), end = Date.parse(event.at);
      const breaks = opened.breaks.reduce((total, period) => total + Math.max(0,
        Math.min(end, Date.parse(localWallToIso(day, period.end))) - Math.max(start, Date.parse(localWallToIso(day, period.start)))), 0);
      elapsed += Math.max(0, end - start - breaks);
      opened = undefined;
    }
  }
  return elapsed / 3600000;
}

export function AttendancePage() {
  const { locale, t } = useLocale();
  const copy = labels[locale];
  const [data, setData] = useState<AttendanceWorkspace | null>(null);
  const [period, setPeriod] = useState(currentMonth);
  const [week, setWeek] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const correction = useRef<string>();
  const reload = () => setRevision((value) => value + 1);
  useEffect(() => {
    let live = true;
    setError("");
    attendanceData(period + "-01").then((result) => { if (live) setData(result); })
      .catch((reason) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [period, revision]);
  const monthStart = Date.parse(period + "-01");
  const today = Date.parse(data?.today ?? toZonedDateTimeInput(new Date().toISOString()).day);
  const [year, month] = period.split("-").map(Number);
  const total = Math.min(new Date(Date.UTC(year, month, 0)).getUTCDate(), Math.floor((today - monthStart) / 86400000) + 1);
  const days = Array.from({ length: Math.max(0, total) }, (_, i) => new Date(monthStart + 86400000 * i).toISOString().slice(0, 10))
    .slice(week ? -7 : 0).reverse();
  return <div className="page">
    <div className="page-head"><h1>{t("nav.attendance")}</h1></div>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">{t("toast.loading")}</p>}
    {data && <><div className="workspace-clock">
      <LivingClock starts={data.active ? data.work_start : null} ends={data.active ? data.work_end : null} />
      {data.active ? <AttendanceAction data={data} reload={reload} /> : <p>{copy.inactive}</p>}
    </div>
    <div className="toolbar">
      <input type="month" aria-label={copy.month} value={period} max={currentMonth()} onChange={(event) => event.target.value && setPeriod(event.target.value)} />
      <button type="button" className="btn" aria-pressed={week} onClick={() => setWeek(!week)}>{week ? copy.week : copy.month}</button>
    </div>
    {data.month.startsWith(period) && <div className="mementos-widget-list">{days.map((day) => {
      const events = data.events.filter((event) => event.work_day === day);
      const arrived = events.find((event) => event.action === "clock_in");
      const left = events.filter((event) => event.action === "clock_out").at(-1);
      const submitted = data.corrections.find((entry) => entry.work_day === day && entry.status === "pending");
      return <section className="workspace-history" key={day}>
        <div className="toolbar"><time>{day}</time>
          {arrived && <span>{copy.arrival} {toZonedDateTimeInput(arrived.at).time}</span>}
          {left && <span>{copy.departure} {toZonedDateTimeInput(left.at).time}</span>}
          {arrived && left && <span>{copy.hours} {dayHours(day, events).toFixed(2)}</span>}
          {submitted ? <span>{copy.submitted}</span> : data.active && (!arrived || !left) && day < data.today &&
            <button type="button" className="btn" aria-expanded={selected === day} onClick={() => { setSelected(selected === day ? "" : day); setReason(""); correction.current = undefined; }}>{copy.correction}</button>}
        </div>
        {selected === day && <form className="toolbar" onSubmit={async (event) => {
          event.preventDefault();
          setPending(true); setError("");
          correction.current ??= crypto.randomUUID();
          try {
            await callRpc("rpc_attendance_correction", { p_id: correction.current, p_day: day, p_reason: reason });
            setSelected(""); reload();
          } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
          finally { setPending(false); }
        }}>
          <input aria-label={copy.correction} required maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} />
          <button className="btn primary" disabled={pending}>{copy.correction}</button>
        </form>}
      </section>;
    })}</div>}</>}
  </div>;
}

export function KpiPage() {
  const { me } = useApp();
  const { locale, t } = useLocale();
  const copy = labels[locale];
  const [period, setPeriod] = useState(currentMonth);
  const [data, setData] = useState<KpiWorkspace | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setError(""); setData(null);
    kpiData(period + "-01").then((result) => { if (live) setData(result); })
      .catch((reason) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [period]);
  return <div className="page">
    <div className="page-head"><h1>{t("nav.kpi")}</h1></div>
    <input type="month" aria-label={copy.month} value={period} max={currentMonth()} onChange={(event) => event.target.value && setPeriod(event.target.value)} />
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">{t("toast.loading")}</p>}
    {data && !data.active && <p>{copy.noKpi}</p>}
    {data?.active && (!data.task || !data.attendance) && <p role="status">{copy.partial}</p>}
    {data?.active && (data.task || data.attendance) && <section className="panel-surface workspace-history">
      <div className="toolbar">
        {data.task && <strong>{copy.task} {data.task.score}</strong>}
        {data.attendance && <strong>{copy.attendance} {data.attendance.score}</strong>}
      </div>
      <details><summary>{copy.breakdown}</summary><dl>
        {data.task && <><dt>{copy.overdue}</dt><dd>{data.task.overdueCount} ({data.task.overdueDeduction})</dd>
        <dt>{copy.impact}</dt><dd>{data.task.reportImpact}</dd></>}
        {data.attendance && <><dt>{copy.late}</dt><dd>{data.attendance.lateMinutes}</dd>
        <dt>{copy.absent}</dt><dd>{data.attendance.absentDays}</dd></>}
      </dl></details>
    </section>}
    {me && <KpiPuppy key={me.id} owner={me.id} />}
  </div>;
}
