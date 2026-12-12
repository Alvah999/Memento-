import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale } from "../lib/i18n";
import { useApp } from "../App";
import { KpiPuppy } from "../components/KpiPuppy";
import { LivingClock } from "../components/LivingClock";
import { toZonedDateTimeInput } from "../lib/timezone";
import { formatYyMmDd } from "../lib/displayDate";
import {
  attendanceClock, attendanceCorrection, attendanceCorrectionCancel, attendanceCorrectionDecide, attendanceCorrectionInbox,
  attendanceData, attendanceLocationInbox, attendanceLocationResolve, attendanceRequest, attendanceRequestCancel,
  attendanceRequestDecide, attendanceRequestInbox,
  kpiData, kpiHistory, kpiTeamData, publishAttendancePolicy, workspaceDirectory,
  type AttendanceAction as EventAction, type AttendanceCorrectionInboxRow, type AttendanceLocationFlag,
  type AttendanceRequestInboxRow, type AttendanceRequestKind, type AttendanceRequestStatus, type AttendanceWorkspace,
  type KpiHistoryRow, type KpiTeam, type KpiWorkspace, type WorkspacePerson,
} from "../lib/workspace";

const currentMonth = () => toZonedDateTimeInput(new Date().toISOString()).day.slice(0, 7);
const labels = {
  mn: {
    in: "Ирц бүртгэх", out: "Явц бүртгэх", inactive: "Ирцийн бодлого идэвхгүй байна.",
    location: "Байршлын зөвшөөрөл шаардлагатай.", week: "7 хоног", month: "Сар",
    correction: "Залруулга хүсэх", submitted: "Хүсэлт илгээгдсэн", hours: "Ажилласан цаг", breakdown: "Задаргаа",
    task: "Ажлын оноо", attendance: "Ирцийн оноо", overdue: "Хоцорсон даалгавар", impact: "Тайлангийн үнэлгээ",
    late: "Хоцорсон минут", absent: "Тасалсан өдөр", noKpi: "Гүйцэтгэлийн бодлого идэвхгүй байна.",
    partial: "Зарим оноо энэ сард бэлэн болоогүй байна.", arrival: "Ирсэн", departure: "Явсан",
    breakStart: "Завсарлага эхлэх", breakEnd: "Завсарлага дуусах", overtime: "Илүү цаг эхлэх",
    openState: "Ажлын цаг нээлттэй", closedState: "Ажлын цаг хаалттай", onBreakState: "Завсарлагаанд",
    overtimeState: "Илүү цаг бүртгэгдсэн",
    myRequests: "Миний хүсэлтүүд", newRequest: "Шинэ хүсэлт", kindLabel: "Төрөл", fromDay: "Эхлэх өдөр",
    toDay: "Дуусах өдөр", note: "Тайлбар", send: "Илгээх", cancel: "Цуцлах", noRequests: "Энэ сард хүсэлт байхгүй.",
    reviewRequests: "Хүсэлтийн хяналт", reviewCorrections: "Залруулгын хяналт", noPending: "Хүлээгдэж буй мөр байхгүй.",
    approve: "Зөвшөөрөх", reject: "Татгалзах", decisionNote: "Шийдвэрийн тайлбар",
    policy: "Ирцийн бодлого", policyHint: "Батлагдсан бодлого байхгүй. Тохиргоог бөглөж нийтэлнэ үү.",
    policyCurrent: "Одоогийн бодлого:", policyEffective: "Хүчин төгөлдөр өдөр", workStart: "Ажил эхлэх",
    workEnd: "Ажил дуусах", breakWindows: "Завсарлагын цонх", addBreak: "Завсарлага нэмэх", removeBreak: "Хасах",
    start: "Эхлэл", end: "Төгсгөл", weekends: "Амралтын өдрүүд", holidays: "Баярын өдрүүд",
    holidaysHint: "ISO огноонуудыг мөр эсвэл таслалаар тусгаарлана.", tracked: "Хянагдах ажилтнууд",
    geofence: "Байршлын хүрээ хязгаарлах", latitude: "Өргөрөг", longitude: "Уртраг", radius: "Радиус (м)",
    accuracy: "Хамгийн их алдаа (м)", retention: "Байршил хадгалах хоног",
    retentionHint: "Хоосон үлдээвэл байршил хадгалахгүй.", kpiRules: "KPI дүрэм идэвхжүүлэх",
    publish: "Бодлого нийтлэх", dayDetail: "Өдрийн дэлгэрэнгүй", overtimeMin: "Илүү цаг (мин)",
    weekendDays: "Амралтын өдөр ажилласан", holidayDays: "Баярын өдөр ажилласан", lateBlocks: "Хоцролын блок",
    history: "Сарын түүх", team: "Багийн KPI", noTeam: "Багийн KPI идэвхгүй байна.", score: "Оноо", name: "Нэр",
    cancelCorrection: "Залруулга цуцлах",
    ceoStage: "CEO-ийн эцсийн баталгаа",
    managerStage: "Менежерийн хяналт", locationReview: "Байршлын хяналт", resolve: "Хянаж дуусгах",
    reviewPending: "Байршил хяналт хүлээж байна", unavailable: "Байршил тодорхойгүй", outside: "Хүрээнээс гадуур",
    accuracyLow: "Байршлын алдаа хэт өндөр", locationFlagged: "Ирцийг бүртгэсэн. Байршил баталгаажаагүй тул CEO-д хянуулахаар тэмдэглэлээ.",
    managerNote: "Менежерийн тэмдэглэл",
  },
  en: {
    in: "Clock in", out: "Clock out", inactive: "Attendance policy is inactive.",
    location: "Location permission is required.", week: "Week", month: "Month",
    correction: "Request correction", submitted: "Correction submitted", hours: "Hours worked", breakdown: "Breakdown",
    task: "Work score", attendance: "Attendance score", overdue: "Overdue tasks", impact: "Report impact",
    late: "Minutes late", absent: "Absent days", noKpi: "KPI policy is inactive.",
    partial: "Some scores are not ready for this month yet.", arrival: "Arrival", departure: "Departure",
    breakStart: "Start break", breakEnd: "End break", overtime: "Start overtime",
    openState: "Shift open", closedState: "Shift closed", onBreakState: "On break",
    overtimeState: "Overtime declared",
    myRequests: "My requests", newRequest: "New request", kindLabel: "Kind", fromDay: "Start day",
    toDay: "End day", note: "Note", send: "Submit", cancel: "Cancel", noRequests: "No requests this month.",
    reviewRequests: "Request review", reviewCorrections: "Correction review", noPending: "No pending rows.",
    approve: "Approve", reject: "Reject", decisionNote: "Decision note",
    policy: "Attendance policy", policyHint: "No approved policy yet. Fill in the settings and publish.",
    policyCurrent: "Current policy:", policyEffective: "Effective on", workStart: "Work start",
    workEnd: "Work end", breakWindows: "Break windows", addBreak: "Add break", removeBreak: "Remove",
    start: "Start", end: "End", weekends: "Weekend days", holidays: "Holidays",
    holidaysHint: "Separate ISO dates with new lines or commas.", tracked: "Tracked members",
    geofence: "Enforce a location radius", latitude: "Latitude", longitude: "Longitude", radius: "Radius (m)",
    accuracy: "Max accuracy (m)", retention: "Location retention days",
    retentionHint: "Leave empty to store no locations.", kpiRules: "Enable KPI rules",
    publish: "Publish policy", dayDetail: "Daily detail", overtimeMin: "Overtime (min)",
    weekendDays: "Weekend work", holidayDays: "Holiday work", lateBlocks: "Late blocks",
    history: "Month history", team: "Team KPI", noTeam: "Team KPI is inactive.", score: "Score", name: "Name",
    cancelCorrection: "Cancel correction", ceoStage: "CEO final approval", managerStage: "Manager review",
    locationReview: "Location review",
    resolve: "Mark reviewed", reviewPending: "Location review pending", unavailable: "Location unavailable",
    outside: "Outside office radius", accuracyLow: "Location accuracy too low",
    locationFlagged: "Attendance recorded. The location check failed, so the event is flagged for CEO review.",
    managerNote: "Manager note",
  },
};
const kindLabels: Record<AttendanceRequestKind, { mn: string; en: string }> = {
  leave: { mn: "Чөлөө", en: "Leave" },
  wfh: { mn: "Алсаас ажиллах", en: "Work from home" },
  business_trip: { mn: "Ажлын томилолт", en: "Business trip" },
  overtime: { mn: "Илүү цаг", en: "Overtime" },
};
const statusLabels: Record<AttendanceRequestStatus, { mn: string; en: string }> = {
  pending: { mn: "Хүлээгдэж байна", en: "Pending" },
  manager_approved: { mn: "Менежер зөвшөөрсөн", en: "Manager approved" },
  approved: { mn: "Зөвшөөрсөн", en: "Approved" },
  rejected: { mn: "Татгалзсан", en: "Rejected" },
  cancelled: { mn: "Цуцалсан", en: "Cancelled" },
};
const weekday = {
  mn: ["Ням", "Дав", "Мяг", "Лха", "Пүр", "Баа", "Бям"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};
const ruleFields = [
  { key: "overduePenalty", mn: "Хоцорлын хасалт", en: "Overdue penalty" },
  { key: "positiveImpact", mn: "Эерэг нөлөө", en: "Positive impact" },
  { key: "negativeImpact", mn: "Сөрөг нөлөө", en: "Negative impact" },
  { key: "latePenalty", mn: "Хоцролын хасалт", en: "Late penalty" },
  { key: "absencePenalty", mn: "Тасаллын хасалт", en: "Absence penalty" },
  { key: "weekendWorkBonus", mn: "Амралтын өдрийн нэмэгдэл", en: "Weekend work bonus" },
  { key: "holidayWorkBonus", mn: "Баярын өдрийн нэмэгдэл", en: "Holiday work bonus" },
  { key: "overtimeBonusPerHour", mn: "Илүү цагийн нэмэгдэл (цаг)", en: "Overtime bonus per hour" },
  { key: "lateBlockMinutes", mn: "Хоцролын блок (мин)", en: "Late block minutes" },
];
const ruleFlags = [
  { key: "flexibleShiftEnabled", mn: "Уян цагийн горим", en: "Flexible shift" },
  { key: "flexibleShiftNeutralizeLate", mn: "Уян цагт хоцролыг арилгах", en: "Flexible shift neutralizes late" },
];
type Mutate = (operation: () => Promise<unknown>) => Promise<boolean>;

function location(copy: { location: string }) {
  return new Promise<GeolocationCoordinates>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(copy.location));
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve(coords), () => reject(new Error(copy.location)),
      { maximumAge: 0, timeout: 12000, enableHighAccuracy: true });
  });
}

export function AttendanceAction({ data, reload }: { data: AttendanceWorkspace; reload: () => void }) {
  const { locale } = useLocale();
  const copy = labels[locale];
  const [pending, setPending] = useState<EventAction | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [performed, setPerformed] = useState<{ day: string; action: EventAction }>();
  const requests = useRef(new Map<string, string>());
  useEffect(() => { setPerformed(undefined); }, [data]);
  if (!data.active) return null;
  const done = performed?.day === data.today ? performed.action : null;
  const open = done === "clock_in" ? true
    : done === "clock_out" || done === "wfh" || done === "business_trip" || done === "leave" ? false
    : data.open_session;
  const onBreak = done === "break_start" ? true : done === "break_end" ? false : data.on_break;
  const overtime = done === "overtime_start" ? true : data.overtime_declared;
  const logged = (action: EventAction) => done === action || data.today_events.some((event) => event.action === action);
  const approved = new Set(data.requests
    .filter((request) => request.status === "approved" && request.start_day <= data.today && request.end_day >= data.today)
    .map((request) => request.kind));
  async function run(action: EventAction) {
    if (pending) return;
    setPending(action);
    setError("");
    setNotice("");
    const key = data.today + ":" + action;
    const id = requests.current.get(key) ?? crypto.randomUUID();
    requests.current.set(key, id);
    try {
      // A denied or unavailable location never blocks attendance: the event is
      // recorded without coordinates and flagged for CEO review.
      let coords: GeolocationCoordinates | null = null;
      let flagged = false;
      if (data.requires_location && (action === "clock_in" || action === "clock_out")) {
        try { coords = await location(copy); } catch { flagged = true; }
      }
      await attendanceClock(id, action, coords && { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy });
      requests.current.delete(key);
      setPerformed({ day: data.today, action });
      if (flagged) setNotice(copy.locationFlagged);
      reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(null);
    }
  }
  const button = (action: EventAction, label: string, primary = false) => <button type="button"
    className={primary ? "btn primary" : "btn"} disabled={pending !== null} aria-busy={pending === action}
    onClick={() => void run(action)}>{label}</button>;
  return <>
    <div className="toolbar">
      {!open && button("clock_in", copy.in, true)}
      {open && !onBreak && button("break_start", copy.breakStart)}
      {open && onBreak && button("break_end", copy.breakEnd)}
      {open && !overtime && button("overtime_start", copy.overtime)}
      {open && button("clock_out", copy.out)}
      {!open && !logged("wfh") && approved.has("wfh") && button("wfh", kindLabels.wfh[locale])}
      {!open && !logged("business_trip") && button("business_trip", kindLabels.business_trip[locale])}
      {!open && !logged("leave") && approved.has("leave") && button("leave", kindLabels.leave[locale])}
    </div>
    <p className="muted" role="status">{open ? (onBreak ? copy.onBreakState : copy.openState) : copy.closedState}
      {overtime && " · " + copy.overtimeState}</p>
    {notice && <p className="muted" role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </>;
}

const startsWork = (action: AttendanceWorkspace["events"][number]["action"]) =>
  action === "clock_in" || action === "wfh" || action === "business_trip";
const endsWork = (action: AttendanceWorkspace["events"][number]["action"]) =>
  action === "clock_out" || action === "shift_auto_end";

function dayHours(events: AttendanceWorkspace["events"]) {
  let opened: number | undefined;
  let breakStart: number | undefined;
  let breaks = 0;
  let elapsed = 0;
  for (const event of events) {
    const at = Date.parse(event.at);
    if (startsWork(event.action) && opened === undefined) opened = at;
    if (opened === undefined) continue;
    if (event.action === "break_start") breakStart ??= at;
    if ((event.action === "break_end" || endsWork(event.action)) && breakStart !== undefined) {
      breaks += Math.max(0, at - breakStart);
      breakStart = undefined;
    }
    if (endsWork(event.action)) {
      elapsed += Math.max(0, at - opened - breaks);
      opened = undefined;
      breaks = 0;
    }
  }
  return elapsed / 3600000;
}

function RequestsPanel({ data, mutate, busy }: { data: AttendanceWorkspace; mutate: Mutate; busy: boolean }) {
  const { locale } = useLocale();
  const copy = labels[locale];
  const [kind, setKind] = useState<AttendanceRequestKind>("leave");
  const [start, setStart] = useState(data.today);
  const [end, setEnd] = useState(data.today);
  const [note, setNote] = useState("");
  const id = useRef<string>();
  if (!data.active && data.requests.length === 0) return null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    id.current ??= crypto.randomUUID();
    if (await mutate(() => attendanceRequest(id.current!, kind, start, end, note))) {
      id.current = undefined;
      setNote("");
    }
  }
  return <section className="panel-surface workspace-history">
    <div className="page-head"><h2>{copy.myRequests}</h2></div>
    {data.active && <form onSubmit={submit}>
      <h3>{copy.newRequest}</h3>
      <div className="toolbar">
        <label>{copy.kindLabel}<select value={kind} onChange={(event) => setKind(event.target.value as AttendanceRequestKind)}>
          {(Object.keys(kindLabels) as AttendanceRequestKind[]).map((value) =>
            <option key={value} value={value}>{kindLabels[value][locale]}</option>)}
        </select></label>
        <label>{copy.fromDay}<input type="date" required value={start} onChange={(event) => {
          setStart(event.target.value);
          if (end < event.target.value) setEnd(event.target.value);
        }} /></label>
        <label>{copy.toDay}<input type="date" required min={start} value={end}
          onChange={(event) => setEnd(event.target.value)} /></label>
        <label>{copy.note}<input maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        <button type="submit" className="btn primary" disabled={busy}>{copy.send}</button>
      </div>
    </form>}
    {data.requests.length === 0 ? <p className="muted">{copy.noRequests}</p> : <div className="mementos-widget-list">
      {data.requests.map((request) => <div className="toolbar" key={request.id}>
        <strong>{kindLabels[request.kind][locale]}</strong>
        <span>{request.start_day} – {request.end_day}</span>
        <span className="badge">{statusLabels[request.status][locale]}</span>
        {request.note && <span className="muted">{request.note}</span>}
        {request.status === "manager_approved" && request.manager_note &&
          <span className="muted">{copy.managerNote}: {request.manager_note}</span>}
        {request.status !== "pending" && request.status !== "manager_approved" && request.decision_note &&
          <span className="muted">{request.decision_note}</span>}
        {request.status === "pending" && <button type="button" className="btn" disabled={busy}
          onClick={() => void mutate(() => attendanceRequestCancel(request.id))}>{copy.cancel}</button>}
      </div>)}
    </div>}
  </section>;
}

function ReviewPanel({ data, month, revision, mutate, busy }: {
  data: AttendanceWorkspace; month: string; revision: number; mutate: Mutate; busy: boolean;
}) {
  const { locale } = useLocale();
  const copy = labels[locale];
  const [requests, setRequests] = useState<AttendanceRequestInboxRow[]>([]);
  const [corrections, setCorrections] = useState<AttendanceCorrectionInboxRow[]>([]);
  const [flags, setFlags] = useState<AttendanceLocationFlag[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setError("");
    if (data.can_review_request) {
      attendanceRequestInbox(month).then((rows) => { if (live) setRequests(rows); })
        .catch((reason) => { if (live) setError(reason instanceof Error ? reason.message : String(reason)); });
    } else setRequests([]);
    if (data.can_review_correction) {
      attendanceCorrectionInbox(month).then((rows) => { if (live) setCorrections(rows); })
        .catch((reason) => { if (live) setError(reason instanceof Error ? reason.message : String(reason)); });
    } else setCorrections([]);
    if (data.can_review_location) {
      attendanceLocationInbox(month).then((rows) => { if (live) setFlags(rows); })
        .catch((reason) => { if (live) setError(reason instanceof Error ? reason.message : String(reason)); });
    } else setFlags([]);
    return () => { live = false; };
  }, [data.can_review_request, data.can_review_correction, data.can_review_location, month, revision]);
  if (!data.can_review_request && !data.can_review_correction && !data.can_review_location) return null;
  const failureLabel = (failure: string | null) => failure === "outside" ? copy.outside
    : failure === "accuracy" ? copy.accuracyLow : copy.unavailable;
  const stage = data.request_stage === "manager_review" ? copy.managerStage
    : data.request_stage === "ceo_final" ? copy.ceoStage : copy.reviewRequests;
  const note = (id: string) => notes[id] ?? "";
  const field = (id: string) => <input aria-label={copy.decisionNote} maxLength={2000} value={note(id)}
    onChange={(event) => setNotes({ ...notes, [id]: event.target.value })} />;
  const buttons = (decide: (decision: "approved" | "rejected") => void) => <>
    <button type="button" className="btn primary" disabled={busy} onClick={() => decide("approved")}>{copy.approve}</button>
    <button type="button" className="btn" disabled={busy} onClick={() => decide("rejected")}>{copy.reject}</button>
  </>;
  return <section className="panel-surface workspace-history">
    {error && <p role="alert">{error}</p>}
    {data.can_review_request && <>
      <h3>{stage}</h3>
      {requests.length === 0 ? <p className="muted">{copy.noPending}</p> : requests.map((row) => <div className="toolbar" key={row.id}>
        <strong>{row.name}</strong>
        <span>{kindLabels[row.kind][locale]}</span>
        <span>{row.start_day} – {row.end_day}</span>
        {row.note && <span className="muted">{row.note}</span>}
        {row.manager_note && <span className="muted">{copy.managerNote}: {row.manager_note}</span>}
        {field(row.id)}
        {buttons((decision) => void mutate(() => attendanceRequestDecide(row.id, decision, note(row.id))))}
      </div>)}
    </>}
    {data.can_review_correction && <>
      <h3>{copy.reviewCorrections}</h3>
      {corrections.length === 0 ? <p className="muted">{copy.noPending}</p> : corrections.map((row) => <div className="toolbar" key={row.id}>
        <strong>{row.name}</strong>
        <time>{row.work_day}</time>
        <span className="muted">{row.reason}</span>
        {field(row.id)}
        {buttons((decision) => void mutate(() => attendanceCorrectionDecide(row.id, decision, note(row.id))))}
      </div>)}
    </>}
    {data.can_review_location && <>
      <h3>{copy.locationReview}</h3>
      {flags.length === 0 ? <p className="muted">{copy.noPending}</p> : flags.map((row) => <div className="toolbar" key={row.id}>
        <strong>{row.name}</strong>
        <time>{row.work_day}</time>
        <span>{row.action === "clock_in" ? copy.in : row.action === "clock_out" ? copy.out : row.action}</span>
        <span className="badge">{failureLabel(row.location_failure)}</span>
        {field(row.id)}
        <button type="button" className="btn primary" disabled={busy}
          onClick={() => void mutate(() => attendanceLocationResolve(row.id, note(row.id)))}>{copy.resolve}</button>
      </div>)}
    </>}
  </section>;
}

function PolicyEditor({ data, mutate, busy }: { data: AttendanceWorkspace; mutate: Mutate; busy: boolean }) {
  const { locale } = useLocale();
  const copy = labels[locale];
  const policy = data.policy;
  // Owner-approved defaults: Mon–Fri 10:00–19:00 with a 13:00–14:00 break.
  const [breaks, setBreaks] = useState<{ start: string; end: string }[]>(
    policy ? policy.break_windows : [{ start: "13:00", end: "14:00" }]);
  const [tracked, setTracked] = useState<string[]>(policy?.tracked_users ?? []);
  const [weekends, setWeekends] = useState<number[]>(policy ? policy.weekends : [0, 6]);
  const [geofence, setGeofence] = useState(policy?.geofence != null);
  const [kpi, setKpi] = useState(policy?.kpi_rules != null);
  const [directory, setDirectory] = useState<WorkspacePerson[]>([]);
  useEffect(() => {
    let live = true;
    workspaceDirectory().then((rows) => { if (live) setDirectory(rows); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const rules = policy?.kpi_rules ?? {};
  const time = (value: string | undefined) => (value ?? "").slice(0, 5);
  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "").trim();
    await mutate(() => publishAttendancePolicy({
      effective_on: value("effective_on"),
      work_start: value("work_start"),
      work_end: value("work_end"),
      break_windows: breaks.map(({ start, end }) => ({ start, end })),
      weekends,
      holidays: value("holidays").split(/[\s,]+/).map((day) => day.trim()).filter(Boolean),
      tracked_users: tracked,
      geofence: geofence ? {
        latitude: Number(value("latitude")), longitude: Number(value("longitude")),
        radius_m: Number(value("radius_m")), max_accuracy_m: Number(value("max_accuracy_m")),
      } : null,
      retention_days: geofence && value("retention_days") ? Number(value("retention_days")) : null,
      kpi_rules: kpi ? {
        overduePenalty: Number(value("overduePenalty")),
        positiveImpact: Number(value("positiveImpact")),
        negativeImpact: Number(value("negativeImpact")),
        latePenalty: Number(value("latePenalty")),
        absencePenalty: Number(value("absencePenalty")),
        weekendWorkBonus: Number(value("weekendWorkBonus")),
        holidayWorkBonus: Number(value("holidayWorkBonus")),
        overtimeBonusPerHour: Number(value("overtimeBonusPerHour")),
        lateBlockMinutes: Number(value("lateBlockMinutes")),
        flexibleShiftEnabled: form.get("flexibleShiftEnabled") === "on",
        flexibleShiftNeutralizeLate: form.get("flexibleShiftNeutralizeLate") === "on",
      } : null,
    }));
  }
  return <section className="panel-surface workspace-history">
    <h2>{copy.policy}</h2>
    {!policy && <p className="muted">{copy.policyHint}</p>}
    {policy && <p className="muted">{copy.policyCurrent} {formatYyMmDd(policy.effective_on)} ({time(policy.work_start)}–{time(policy.work_end)})</p>}
    <form onSubmit={publish}>
      <div className="toolbar">
        <label>{copy.policyEffective}<input name="effective_on" type="date" required defaultValue={policy?.effective_on ?? ""} /></label>
        <label>{copy.workStart}<input name="work_start" type="time" required defaultValue={time(policy?.work_start) || "10:00"} /></label>
        <label>{copy.workEnd}<input name="work_end" type="time" required defaultValue={time(policy?.work_end) || "19:00"} /></label>
      </div>
      <h3>{copy.breakWindows}</h3>
      {breaks.map((slot, index) => <div className="toolbar" key={index}>
        <label>{copy.start}<input type="time" required value={slot.start}
          onChange={(event) => setBreaks(breaks.map((entry, at) => at === index ? { ...entry, start: event.target.value } : entry))} /></label>
        <label>{copy.end}<input type="time" required value={slot.end}
          onChange={(event) => setBreaks(breaks.map((entry, at) => at === index ? { ...entry, end: event.target.value } : entry))} /></label>
        <button type="button" className="btn" onClick={() => setBreaks(breaks.filter((_, at) => at !== index))}>{copy.removeBreak}</button>
      </div>)}
      <button type="button" className="btn" onClick={() => setBreaks([...breaks, { start: "", end: "" }])}>{copy.addBreak}</button>
      <h3>{copy.weekends}</h3>
      <div className="toolbar">{weekday[locale].map((name, index) => <button key={name} type="button" className="btn"
        aria-pressed={weekends.includes(index)} onClick={() => setWeekends(weekends.includes(index)
          ? weekends.filter((day) => day !== index) : [...weekends, index].sort((a, b) => a - b))}>{name}</button>)}</div>
      <label>{copy.holidays}<textarea name="holidays" defaultValue={(policy?.holidays ?? []).join("\n")} /></label>
      <p className="muted">{copy.holidaysHint}</p>
      <h3>{copy.tracked}</h3>
      <div className="toolbar">{directory.map((person) => <label key={person.id}>
        <input type="checkbox" checked={tracked.includes(person.id)} onChange={() => setTracked(tracked.includes(person.id)
          ? tracked.filter((id) => id !== person.id) : [...tracked, person.id])} /> {person.name} ({person.position})</label>)}</div>
      <label><input type="checkbox" checked={geofence} onChange={(event) => setGeofence(event.target.checked)} /> {copy.geofence}</label>
      {geofence && <>
        <div className="toolbar">
          <label>{copy.latitude}<input name="latitude" type="number" step="any" required defaultValue={policy?.geofence?.latitude ?? ""} /></label>
          <label>{copy.longitude}<input name="longitude" type="number" step="any" required defaultValue={policy?.geofence?.longitude ?? ""} /></label>
          <label>{copy.radius}<input name="radius_m" type="number" min={10} max={5000} step="any" required defaultValue={policy?.geofence?.radius_m ?? ""} /></label>
          <label>{copy.accuracy}<input name="max_accuracy_m" type="number" min={1} step="any" required defaultValue={policy?.geofence?.max_accuracy_m ?? ""} /></label>
          <label>{copy.retention}<input name="retention_days" type="number" min={1} defaultValue={policy?.retention_days ?? ""} /></label>
        </div>
        <p className="muted">{copy.retentionHint}</p>
      </>}
      <label><input type="checkbox" checked={kpi} onChange={(event) => setKpi(event.target.checked)} /> {copy.kpiRules}</label>
      {kpi && <div className="toolbar">
        {ruleFields.map((rule) => <label key={rule.key}>{rule[locale]}
          <input name={rule.key} type="number" step="any" required min={rule.key === "lateBlockMinutes" ? 1 : undefined}
            defaultValue={typeof rules[rule.key] === "number" ? String(rules[rule.key]) : ""} /></label>)}
        {ruleFlags.map((flag) => <label key={flag.key}>
          <input name={flag.key} type="checkbox" defaultChecked={rules[flag.key] === true} /> {flag[locale]}</label>)}
      </div>}
      <button type="submit" className="btn primary" disabled={busy}>{copy.publish}</button>
    </form>
  </section>;
}

export function AttendancePage() {
  const { locale, t } = useLocale();
  const copy = labels[locale];
  const [data, setData] = useState<AttendanceWorkspace | null>(null);
  const [period, setPeriod] = useState(currentMonth);
  const [week, setWeek] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const correction = useRef<string>();
  const reload = () => setRevision((value) => value + 1);
  async function mutate(operation: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await operation();
      setRevision((value) => value + 1);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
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
      const arrived = events.find((event) => startsWork(event.action));
      const left = events.filter((event) => endsWork(event.action)).at(-1);
      const corrections = data.corrections.filter((entry) => entry.work_day === day);
      const pending = corrections.find((entry) => entry.status === "pending");
      return <section className="workspace-history" key={day}>
        <div className="toolbar"><time dateTime={day}>{formatYyMmDd(day)}</time>
          {arrived && <span>{copy.arrival} {toZonedDateTimeInput(arrived.at).time}</span>}
          {left && <span>{copy.departure} {toZonedDateTimeInput(left.at).time}</span>}
          {arrived && left && <span>{copy.hours} {dayHours(events).toFixed(2)}</span>}
          {events.some((event) => event.review_status === "pending") &&
            <span className="badge">{copy.reviewPending}</span>}
          {corrections.map((entry) => <span className="badge" key={entry.id}>
            {statusLabels[entry.status as AttendanceRequestStatus]?.[locale] ?? entry.status}
            {entry.decision_note && <span> · {entry.decision_note}</span>}
            {entry.status === "pending" && <button type="button" className="btn" disabled={busy}
              onClick={() => void mutate(() => attendanceCorrectionCancel(entry.id))}>{copy.cancelCorrection}</button>}
          </span>)}
          {!pending && data.active && (!arrived || !left) && day < data.today &&
            <button type="button" className="btn" aria-expanded={selected === day} onClick={() => { setSelected(selected === day ? "" : day); setReason(""); correction.current = undefined; }}>{copy.correction}</button>}
        </div>
        {selected === day && <form className="toolbar" onSubmit={async (event) => {
          event.preventDefault();
          correction.current ??= crypto.randomUUID();
          if (await mutate(() => attendanceCorrection(correction.current!, day, reason))) setSelected("");
        }}>
          <input aria-label={copy.correction} required maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} />
          <button type="submit" className="btn primary" disabled={busy}>{copy.correction}</button>
        </form>}
      </section>;
    })}</div>}
    <RequestsPanel data={data} mutate={mutate} busy={busy} />
    <ReviewPanel data={data} month={period + "-01"} revision={revision} mutate={mutate} busy={busy} />
    {data.can_publish_policy && <PolicyEditor key={data.policy?.id ?? "new"} data={data} mutate={mutate} busy={busy} />}
    </>}
  </div>;
}

export function KpiPage() {
  const { me } = useApp();
  const { locale, t } = useLocale();
  const copy = labels[locale];
  const [period, setPeriod] = useState(currentMonth);
  const [data, setData] = useState<KpiWorkspace | null>(null);
  const [error, setError] = useState("");
  const [team, setTeam] = useState<KpiTeam | null>(null);
  const [teamError, setTeamError] = useState("");
  const [history, setHistory] = useState<KpiHistoryRow[]>([]);
  const [historyError, setHistoryError] = useState("");
  useEffect(() => {
    let live = true;
    setError(""); setData(null);
    kpiData(period + "-01").then((result) => { if (live) setData(result); })
      .catch((reason) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [period]);
  useEffect(() => {
    if (!data) return;
    let live = true;
    setHistoryError("");
    kpiHistory(12).then((rows) => { if (live) setHistory(rows); })
      .catch((reason) => { if (live) setHistoryError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { live = false; };
  }, [data]);
  useEffect(() => {
    if (!data?.can_read_team) { setTeam(null); setTeamError(""); return; }
    let live = true;
    setTeam(null);
    setTeamError("");
    kpiTeamData(period + "-01").then((result) => { if (live) setTeam(result); })
      .catch((reason) => { if (live) { setTeam(null); setTeamError(reason instanceof Error ? reason.message : String(reason)); } });
    return () => { live = false; };
  }, [data?.can_read_team, period]);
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
        <dt>{copy.lateBlocks}</dt><dd>{data.attendance.lateBlocks ?? 0}</dd>
        <dt>{copy.absent}</dt><dd>{data.attendance.absentDays}</dd>
        <dt>{copy.weekendDays}</dt><dd>{data.attendance.weekendDays}</dd>
        <dt>{copy.holidayDays}</dt><dd>{data.attendance.holidayDays}</dd>
        <dt>{copy.overtimeMin}</dt><dd>{data.attendance.overtimeMin}</dd></>}
      </dl></details>
    </section>}
    {data?.active && data.days && data.days.length > 0 && <details className="panel-surface workspace-history">
      <summary>{copy.dayDetail}</summary>
      <div className="mementos-widget-list">{data.days.map((day) => <div className="toolbar" key={day.day}>
        <time dateTime={day.day}>{formatYyMmDd(day.day)}</time>
        <span>{copy.late} {day.lateMinutes}</span>
        <span>{copy.overtimeMin} {day.overtimeMin}</span>
        {day.weekendWork && <span className="badge">{copy.weekendDays}</span>}
        {day.holidayWork && <span className="badge">{copy.holidayDays}</span>}
      </div>)}</div>
    </details>}
    {historyError && <p role="alert">{historyError}</p>}
    {history.length > 0 && <section className="panel-surface workspace-history">
      <h2>{copy.history}</h2>
      <div className="mementos-widget-list">{history.map((row) => <div className="toolbar" key={row.month + row.as_of}>
        <time dateTime={row.month}>{formatYyMmDd(row.month.slice(0, 10))}</time>
        <span>{copy.task} {row.task?.score ?? "—"}</span>
        <span>{copy.attendance} {row.attendance?.score ?? "—"}</span>
      </div>)}</div>
    </section>}
    {teamError && <p role="alert">{teamError}</p>}
    {team && <section className="panel-surface workspace-history">
      <h2>{copy.team}</h2>
      {!team.active ? <p className="muted">{copy.noTeam}</p> : <div className="mementos-widget-list">{team.members.map((member) => <div className="toolbar" key={member.user_id}>
        <strong>{member.name}</strong>
        <span>{copy.task} {member.task?.score ?? "—"}</span>
        <span>{copy.attendance} {member.attendance?.score ?? "—"}</span>
      </div>)}</div>}
    </section>}
    {me && <KpiPuppy key={me.id} owner={me.id} />}
  </div>;
}
