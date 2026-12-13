import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../api";
import { useApp } from "../App";
import { useBrand } from "../brand";
import { shiftDay, TimelineRangeBar } from "../components/TimelineRangeBar";
import { listProjects, type ProjectListRow } from "../lib/data";
import { useLocale } from "../lib/i18n";
import { callRpc } from "../lib/supabase/rpc";
import { localWallToIso, toZonedDateTimeInput } from "../lib/timezone";
import { formatYyMmDdTime } from "../lib/displayDate";
import { equipmentData, purchaseData, purchaseReceiptUrl, saveEquipmentAsset, uploadPurchaseReceipt, type EquipmentBooking, type EquipmentWorkspace, type PurchaseRequest, type PurchaseWorkspace } from "../lib/workspace";

const copy = {
  en: { asset: "Equipment", registry: "Asset registry", book: "Reserve", history: "Booking history", timeline: "Booking timeline", project: "Project", brand: "Brand", start: "Starts", end: "Ends", save: "Save", cancel: "Cancel reservation", add: "Add asset", category: "Category", purpose: "Purpose", serial: "Serial number", registration: "Registration number", value: "Value", purchases: "Purchases", item: "Item", estimate: "Estimated total", reason: "Reason", submit: "Submit request", forward: "Forward to CEO", approve: "Approve", return: "Return", record: "Record purchase", actual: "Actual total", date: "Purchase date", classification: "Classification", receipt: "Receipt", upload: "Upload receipt", open: "Open receipt", verify: "Verify receipt", post: "Post to ledger", rental: "External rentals", vendor: "Vendor", total: "Total", busy: "Reserved", overlap: "One or more assets are already reserved during this time.", empty: "No records", submitted: "Submitted", forwarded: "Forwarded", approved: "Approved", returned: "Returned", awaiting_receipt: "Awaiting receipt", recorded: "Recorded", verified: "Verified", posted: "Posted", cancelled: "Cancelled" },
  mn: { asset: "Төхөөрөмж", registry: "Төхөөрөмжийн бүртгэл", book: "Захиалах", history: "Захиалгын түүх", timeline: "Захиалгын хуваарь", project: "Төсөл", brand: "Брэнд", start: "Эхлэх", end: "Дуусах", save: "Хадгалах", cancel: "Захиалга цуцлах", add: "Төхөөрөмж нэмэх", category: "Ангилал", purpose: "Зориулалт", serial: "Серийн дугаар", registration: "Улсын дугаар", value: "Үнийн дүн", purchases: "Худалдан авалт", item: "Бараа", estimate: "Төсөвт дүн", reason: "Шалтгаан", submit: "Хүсэлт илгээх", forward: "Захиралд илгээх", approve: "Батлах", return: "Буцаах", record: "Худалдан авалт бүртгэх", actual: "Бодит дүн", date: "Авсан огноо", classification: "Ангилал", receipt: "Баримт", upload: "Баримт оруулах", open: "Баримт нээх", verify: "Баримт шалгах", post: "Санхүүд бүртгэх", rental: "Гадаад түрээс", vendor: "Нийлүүлэгч", total: "Нийт дүн", busy: "Захиалсан", overlap: "Энэ хугацаанд сонгосон төхөөрөмж захиалгатай байна.", empty: "Бүртгэл байхгүй", submitted: "Илгээсэн", forwarded: "Хянасан", approved: "Баталсан", returned: "Буцаасан", awaiting_receipt: "Баримт хүлээж байна", recorded: "Бүртгэсэн", verified: "Шалгасан", posted: "Санхүүд бүртгэсэн", cancelled: "Цуцалсан" },
};
type Copy = typeof copy.en;
type Mutate = (operation: () => Promise<unknown>) => Promise<boolean>;
const form = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); return new FormData(event.currentTarget); };
const val = (data: FormData, name: string) => String(data.get(name) || "");
const wall = (value: string) => { const [day, time] = value.split("T"); return localWallToIso(day, time); };
const inputDate = (value: string) => { const { day, time } = toZonedDateTimeInput(value); return day + "T" + time; };
const daysBetween = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 86400000;

function ProjectPicker({ projects, selected, change, label }: {
  projects: ProjectListRow[]; selected: string; change: (id: string) => void; label: string;
}) {
  return <label>{label}<select value={selected} required onChange={(event) => change(event.target.value)}>
    <option value="">—</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
  </select></label>;
}

function PeriodFields({ words, start, end }: { words: Copy; start?: string; end?: string }) {
  return <><label>{words.start}<input name="start" type="datetime-local" required defaultValue={start && inputDate(start)} /></label>
    <label>{words.end}<input name="end" type="datetime-local" required defaultValue={end && inputDate(end)} /></label></>;
}

function Composer({ children, submit, disabled, label }: {
  children: ReactNode; submit: (data: FormData, id: string) => Promise<boolean>; disabled: boolean; label: string;
}) {
  const id = useRef<string>();
  return <form className="toolbar workspace-form" onSubmit={async (event) => {
    const element = event.currentTarget;
    const data = form(event);
    id.current ??= crypto.randomUUID();
    if (await submit(data, id.current)) { id.current = undefined; element.reset(); }
  }}>
    {children}<button className="btn primary" disabled={disabled}>{label}</button>
  </form>;
}

function PurchaseRow({ row, words, pending, mutate, policy }: {
  row: PurchaseRequest; words: Copy; pending: boolean; mutate: Mutate; policy: PurchaseWorkspace;
}) {
  const [url, setUrl] = useState("");
  const transition = (action: string, more: Record<string, unknown> = {}) => callRpc("rpc_purchase_transition", {
    p_id: row.id, p_version: row.version, p_action: action, ...more,
  });
  const action = (allowed: boolean, name: string, label: string) => allowed &&
    <button type="button" className="btn" disabled={pending} onClick={() => void mutate(() => transition(name))}>{label}</button>;
  return <section className="workspace-history">
    <div className="toolbar"><strong>{row.item}</strong><span>{words[row.status as keyof Copy] || row.status}</span>
      <span>{row.estimate.toLocaleString()}</span>{row.actual != null && <span>{words.actual} {row.actual.toLocaleString()}</span>}
      {action(row.can_forward, "forward", words.forward)}
      {action(row.can_decide, "approve", words.approve)}
      {action(row.can_decide, "return", words.return)}
      {row.can_view_receipt && row.receipt_path && <button type="button" className="btn" disabled={pending} onClick={() =>
        void mutate(async () => setUrl(await purchaseReceiptUrl(row.receipt_path!)))}>{words.open}</button>}
      {url && <a href={url} target="_blank" rel="noreferrer">{words.receipt}</a>}
      {action(row.can_verify, "verify", words.verify)}
      {action(row.can_post, "post", words.post)}
    </div>
    <p>{row.reason}</p>
    {row.can_record && <form className="toolbar workspace-form" onSubmit={(event) => {
      const data = form(event);
      void mutate(() => transition("record", { p_actual: Number(data.get("actual")), p_date: val(data, "date"), p_classification: val(data, "classification") || null }));
    }}>
      <label>{words.actual}<input type="number" name="actual" min="0.01" step="0.01" required /></label>
      <label>{words.date}<input type="date" name="date" required defaultValue={toZonedDateTimeInput(new Date().toISOString()).day} /></label>
      {!!Object.keys(policy.classifications).length && <label>{words.classification}<select name="classification">
        <option value="">—</option>{Object.keys(policy.classifications).map((name) => <option key={name}>{name}</option>)}
      </select></label>}
      <button className="btn primary" disabled={pending}>{words.record}</button>
    </form>}
    {row.can_upload && row.receipt_path && <form className="toolbar workspace-form" onSubmit={(event) => {
      const file = form(event).get("receipt");
      if (file instanceof File && row.receipt_path) void mutate(async () => {
        await uploadPurchaseReceipt(row.receipt_path!, file);
        await transition("finalize");
      });
    }}>
      <label>{words.receipt}<input name="receipt" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" required /></label>
      <button className="btn primary" disabled={pending}>{words.upload}</button>
    </form>}
  </section>;
}

export function EquipmentPage() {
  const { me } = useApp();
  const { brandId, brands, matchesId, isAll } = useBrand();
  const { locale, t } = useLocale();
  const [search] = useSearchParams();
  const projectContext = search.get("expenses");
  const words = copy[locale];
  const [equipment, setEquipment] = useState<EquipmentWorkspace>();
  const [purchases, setPurchases] = useState<PurchaseWorkspace>();
  const [allProjects, setProjects] = useState<ProjectListRow[]>([]);
  const [selectedProject, setProject] = useState("");
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const mutationInFlight = useRef(false);
  const [error, setError] = useState("");
  const [loadedBrand, setLoadedBrand] = useState("");
  const [weekStart, setWeekStart] = useState(() => toZonedDateTimeInput(new Date().toISOString()).day);
  const projects = allProjects.filter((project) => (projectContext ? project.id === projectContext : matchesId(project.brand.id)) &&
    !project.archived && !["archived", "done"].includes(project.status));
  const project = projects.find((row) => row.id === selectedProject) ?? (projects.length === 1 ? projects[0] : undefined);
  const scope = projectContext || isAll ? null : brandId;
  const requests = purchases?.requests.filter((row) => !projectContext || row.project_id === projectContext) || [];
  const rentals = purchases?.rentals.filter((row) => !projectContext || row.project_id === projectContext) || [];
  const canRegister = me && ["manager", "super_admin", "ceo"].includes(me.role);
  const availableBrands = brands.filter((brand) => brand.id !== "all" && matchesId(brand.id));

  useEffect(() => {
    let live = true;
    Promise.all([equipmentData(scope), purchaseData(scope), listProjects()]).then(([assets, requests, rows]) => {
      if (!live) return;
      setEquipment(assets); setPurchases(requests); setProjects(rows); setLoadedBrand(brandId);
    }).catch((reason) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [brandId, scope, revision]);

  const mutate: Mutate = async (operation) => {
    if (mutationInFlight.current) return false;
    mutationInFlight.current = true;
    setPending(true); setError("");
    try {
      await operation();
      setRevision((value) => value + 1);
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(reason instanceof ApiError && reason.code === "equipment_overlap" ? words.overlap : message);
      return false;
    } finally { mutationInFlight.current = false; setPending(false); }
  };
  const nameOf = (id: string) => equipment?.assets.find((asset) => asset.id === id)?.name || words.asset;
  function checkAvailability(ids: string[], start: string, end: string, current?: EquipmentBooking) {
    const overlaps = (slot: { starts_at: string; ends_at: string }) =>
      Date.parse(slot.starts_at) < Date.parse(end) && Date.parse(slot.ends_at) > Date.parse(start);
    if (equipment?.occupancy.some((slot) => ids.includes(slot.asset_id) && overlaps(slot)) ||
      equipment?.bookings.some((row) => row.id !== current?.id && !row.cancelled_at &&
        row.assets.some((id) => ids.includes(id)) && overlaps(row))) {
      throw new Error(words.overlap);
    }
  }
  const bookingUpdate = (row: EquipmentBooking, start?: string, end?: string) => mutate(() => {
    if (start && end) checkAvailability(row.assets, start, end, row);
    return callRpc("rpc_change_equipment_booking", {
      p_id: row.id, p_version: row.version, p_start: start, p_end: end, p_cancel: !start,
    });
  });
  const timeline = Array.from({ length: 7 }, (_, index) => shiftDay(weekStart, index));

  return <div className="page">
    <div className="page-head"><h1>{projectContext ? words.purchases : t("nav.equipment")}</h1></div>
    {error && <p role="alert">{error}</p>}
    {(!equipment || !purchases || loadedBrand !== brandId) && !error && <p role="status">{t("toast.loading")}</p>}
    {equipment && purchases && loadedBrand === brandId && <>
    {!projectContext && <><section className="panel-surface workspace-history">
      <h2>{words.registry}</h2>
      <div className="mementos-widget-list">{equipment.assets.filter((asset) => !asset.archived).map((asset) => asset.can_edit
        ? <form key={asset.id + ":" + asset.version} className="toolbar" onSubmit={(event) => {
          const data = form(event);
          void mutate(() => saveEquipmentAsset({
            p_id: asset.id, p_brand_id: asset.brand_id, p_name: val(data, "name"), p_version: asset.version,
            p_category: val(data, "category") || null, p_purpose: val(data, "purpose") || null,
            p_serial_number: val(data, "serial_number") || null,
            p_registration_number: val(data, "registration_number") || null,
            p_value: val(data, "value") ? Number(data.get("value")) : null,
          }));
        }}><input name="name" defaultValue={asset.name} aria-label={words.asset} required maxLength={160} />
          <input name="category" defaultValue={asset.category ?? ""} aria-label={words.category} maxLength={80} />
          <input name="purpose" defaultValue={asset.purpose ?? ""} aria-label={words.purpose} maxLength={500} />
          <input name="serial_number" defaultValue={asset.serial_number ?? ""} aria-label={words.serial} maxLength={120} />
          <input name="registration_number" defaultValue={asset.registration_number ?? ""} aria-label={words.registration} maxLength={120} />
          <input name="value" type="number" min="0" step="0.01" defaultValue={asset.value ?? ""} aria-label={words.value} />
          <button className="btn" disabled={pending}>{words.save}</button></form>
        : <div key={asset.id}>{asset.name}{asset.serial_number && <small> · {asset.serial_number}</small>}</div>)}</div>
      {canRegister && availableBrands.length > 0 && <Composer label={words.add} disabled={pending} submit={(data, id) => mutate(() =>
        saveEquipmentAsset({
          p_id: id, p_brand_id: val(data, "brand"), p_name: val(data, "name"),
          p_category: val(data, "category") || null, p_purpose: val(data, "purpose") || null,
          p_serial_number: val(data, "serial_number") || null,
          p_registration_number: val(data, "registration_number") || null,
          p_value: val(data, "value") ? Number(data.get("value")) : null,
        }))}>
        <label>{words.asset}<input name="name" required maxLength={160} /></label>
        <label>{words.brand}<select name="brand" defaultValue={scope || undefined} required>
          {availableBrands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
        </select></label>
        <label>{words.category}<input name="category" maxLength={80} /></label>
        <label>{words.purpose}<input name="purpose" maxLength={500} /></label>
        <label>{words.serial}<input name="serial_number" maxLength={120} /></label>
        <label>{words.registration}<input name="registration_number" maxLength={120} /></label>
        <label>{words.value}<input name="value" type="number" min="0" step="0.01" /></label>
      </Composer>}
    </section>
    <section className="panel-surface workspace-history">
      <h2>{words.timeline}</h2>
      <label>{words.start}<input type="date" value={weekStart} onChange={(event) => event.target.value && setWeekStart(event.target.value)} /></label>
      <div className="workspace-booking-scroll">
      <div className="workspace-booking-week">{timeline.map((day) => {
        const available = equipment.occupancy.filter((slot) => Date.parse(slot.starts_at) < Date.parse(localWallToIso(day, "00:00")) + 86400000
          && Date.parse(slot.ends_at) > Date.parse(localWallToIso(day, "00:00")));
        return <div key={day} className="workspace-history">
          <time>{day.slice(5)}</time>{available.map((slot) => <small key={slot.asset_id + slot.starts_at}>{nameOf(slot.asset_id)} · {words.busy}</small>)}
        </div>;
      })}</div>
      {equipment.bookings.filter((row) => !row.cancelled_at).map((row) => {
        const start = toZonedDateTimeInput(row.starts_at);
        const end = toZonedDateTimeInput(row.ends_at);
        const lastOccupiedDay = end.time === "00:00" ? shiftDay(end.day, -1) : end.day;
        if (start.day > timeline[6] || lastOccupiedDay < weekStart) return null;
        const names = row.assets.map(nameOf).join(", ");
        return <div className="workspace-reservation-lane mementos-timeline-track" key={row.id}>
          <TimelineRangeBar dates={{ start: start.day, due: lastOccupiedDay }} days={7} enabled={row.can_edit && !pending}
            position={({ start, due }) => {
              const left = Math.min(6, Math.max(0, daysBetween(weekStart, start)));
              const right = Math.max(left + 1, Math.min(7, daysBetween(weekStart, due) + 1));
              return { left: left * 100 / 7 + "%", width: (right - left) * 100 / 7 + "%" };
            }}
            onSave={async (next, previous) => {
              const movedStart = new Date(Date.parse(row.starts_at) + daysBetween(previous.start, next.start) * 86400000).toISOString();
              const movedEnd = new Date(Date.parse(row.ends_at) + daysBetween(previous.due, next.due) * 86400000).toISOString();
              await bookingUpdate(row, movedStart, movedEnd);
            }}><span className="mementos-timeline-bar-label" title={names}>{names}</span></TimelineRangeBar>
        </div>;
      })}
      </div>
      {projects.length > 1 && <ProjectPicker projects={projects} selected={project?.id || ""} change={setProject} label={words.project} />}
      {project && <Composer key={project.id} label={words.book} disabled={pending} submit={(data, id) => mutate(() => {
        const ids = data.getAll("asset").map(String);
        const start = wall(val(data, "start")), end = wall(val(data, "end"));
        checkAvailability(ids, start, end);
        return callRpc("rpc_book_equipment", { p_id: id, p_project_id: project.id, p_asset_ids: ids, p_start: start, p_end: end });
      })}>
        <fieldset><legend>{words.asset}</legend>{equipment.assets.filter((asset) => !asset.archived && asset.brand_id === project.brand.id)
          .map((asset) => <label key={asset.id}><input name="asset" type="checkbox" value={asset.id} /> {asset.name}</label>)}</fieldset>
        <PeriodFields words={words} />
      </Composer>}
      <h3>{words.history}</h3>
      {!equipment.bookings.length && <p>{words.empty}</p>}
      {equipment.bookings.map((row) => <div key={row.id + ":" + row.version} className="workspace-history">
        <strong>{row.assets.map(nameOf).join(", ")}</strong>
        {row.can_edit && !row.cancelled_at ? <form className="toolbar workspace-form" onSubmit={(event) => {
          const data = form(event);
          void bookingUpdate(row, wall(val(data, "start")), wall(val(data, "end")));
        }}><PeriodFields words={words} start={row.starts_at} end={row.ends_at} />
          <button className="btn" disabled={pending}>{words.save}</button>
          <button className="btn" type="button" disabled={pending} onClick={() => void bookingUpdate(row)}>{words.cancel}</button>
        </form> : <p>{formatYyMmDdTime(row.starts_at)} – {formatYyMmDdTime(row.ends_at)} {row.cancelled_at && words.cancelled}</p>}
      </div>)}
    </section></>}
    <section className="panel-surface workspace-history">
      {!projectContext && <h2>{words.purchases}</h2>}
      {me?.role === "employee" && project && <Composer key={project.id} label={words.submit} disabled={pending} submit={(data, id) => mutate(() =>
        callRpc("rpc_submit_purchase", { p_id: id, p_project_id: project.id, p_item: val(data, "item"), p_estimate: Number(data.get("estimate")), p_reason: val(data, "reason") }))}>
        <label>{words.item}<input name="item" required maxLength={180} /></label>
        <label>{words.estimate}<input name="estimate" type="number" min="0.01" step="0.01" required /></label>
        <label>{words.reason}<input name="reason" required maxLength={2000} /></label>
      </Composer>}
      {!requests.length && <p>{words.empty}</p>}
      {requests.map((row) => <PurchaseRow key={row.id} row={row} policy={purchases} words={words} pending={pending} mutate={mutate} />)}
    </section>
    {(purchases.external_enabled || !!rentals.length) && <section className="panel-surface workspace-history">
      <h2>{words.rental}</h2>
      {purchases.external_enabled && me?.permissions.finance && project && <Composer key={project.id} disabled={pending} label={words.save} submit={(data, id) => mutate(() =>
        callRpc("rpc_record_external_rental", { p_id: id, p_project_id: project.id, p_vendor: val(data, "vendor"), p_start: wall(val(data, "start")), p_end: wall(val(data, "end")), p_total: Number(data.get("total")) }))}>
        <label>{words.vendor}<input name="vendor" required /></label><PeriodFields words={words} />
        <label>{words.total}<input type="number" name="total" min="0.01" step="0.01" required /></label>
      </Composer>}
      {rentals.map((rental) => <div key={rental.id}>{rental.vendor} · {formatYyMmDdTime(rental.starts_at)} – {formatYyMmDdTime(rental.ends_at)} · {rental.total.toLocaleString()}</div>)}
    </section>}
    </>}
  </div>;
}
