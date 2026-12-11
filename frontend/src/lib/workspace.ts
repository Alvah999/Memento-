import { listPeople } from "./data";
import { dataBackend, getSupabase } from "./supabase/client";
import { callRpc } from "./supabase/rpc";
import { mapSupabaseError } from "./supabase/errors";

export type WorkspacePerson = { id: string; name: string; position: string; role: string; brands: string[]; open_tasks: number };
export async function workspaceDirectory(): Promise<WorkspacePerson[]> {
  if (dataBackend() === "supabase") return callRpc("rpc_workspace_directory");
  const response = await listPeople();
  return response.results.filter((row) => row.role !== "client").map((row) => ({
    id: row.id, name: row.name, position: row.position, role: row.role, brands: [], open_tasks: row.open_tasks,
  }));
}

export async function readDashboardNote() {
  if (dataBackend() !== "supabase") return null;
  return callRpc<{ body: string; version: number } | null>("rpc_dashboard_note");
}

export async function saveDashboardNote(body: string, version: number) {
  return callRpc<number>("rpc_save_dashboard_note", { p_body: body, p_version: version });
}

export type EquipmentAsset = {
  id: string; brand_id: string; name: string; version: number; archived: boolean; can_edit: boolean;
  category: string | null; purpose: string | null; serial_number: string | null;
  registration_number: string | null; value: number | null;
};
export type EquipmentBooking = {
  id: string; project_id: string; brand_id: string; starts_at: string; ends_at: string; assets: string[]; version: number;
  cancelled_at: string | null; can_edit: boolean;
};
export type EquipmentWorkspace = {
  assets: EquipmentAsset[]; bookings: EquipmentBooking[]; occupancy: { asset_id: string; starts_at: string; ends_at: string }[];
};
export type PurchaseRequest = {
  id: string; project_id: string; brand_id: string; item: string; estimate: number; reason: string; status: string;
  version: number; receipt_path?: string | null; actual?: number | null;
  can_view_receipt: boolean;
  can_upload: boolean; can_forward: boolean; can_decide: boolean; can_record: boolean; can_verify: boolean; can_post: boolean;
};
export type PurchaseWorkspace = {
  external_enabled: boolean; classifications: Record<string, string>; requests: PurchaseRequest[];
  rentals: { id: string; project_id: string; vendor: string; starts_at: string; ends_at: string; total: number }[];
};
export const equipmentData = (brand: string | null) => callRpc<EquipmentWorkspace>("rpc_equipment_workspace", { p_brand_id: brand });
export const purchaseData = (brand: string | null) => callRpc<PurchaseWorkspace>("rpc_purchase_workspace", { p_brand_id: brand });

const EVIDENCE_BUCKET = "finance-evidence";
export async function uploadPurchaseReceipt(path: string, file: File): Promise<void> {
  const storage = getSupabase().storage.from(EVIDENCE_BUCKET);
  const { error } = await storage.upload(path, file, { upsert: false, contentType: file.type });
  if (!error) return;
  if (/duplicate|already exists/i.test(error.message)) {
    const retry = await storage.download(path);
    if (retry.error) mapSupabaseError(retry.error);
    if (retry.data && file.size === retry.data.size) {
      const previous = new Uint8Array(await retry.data.arrayBuffer());
      const current = new Uint8Array(await file.arrayBuffer());
      if (previous.every((byte, index) => byte === current[index])) return;
    }
  }
  mapSupabaseError(error);
}
export async function purchaseReceiptUrl(path: string) {
  const { data, error } = await getSupabase().storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 60);
  if (error) mapSupabaseError(error);
  return data.signedUrl;
}

export type AttendanceAction =
  "clock_in" | "clock_out" | "break_start" | "break_end" | "wfh" | "business_trip" | "leave" | "overtime_start" | "shift_auto_end";
export type AttendanceLocationStatus = "not_required" | "verified" | "failed";
export type AttendanceReviewStatus = "none" | "pending" | "resolved";
export type AttendanceEvent = {
  id: string; work_day: string; at: string; action: AttendanceAction; breaks?: { start: string; end: string }[];
  location_status?: AttendanceLocationStatus; review_status?: AttendanceReviewStatus;
};
export type AttendanceRequestKind = "leave" | "wfh" | "business_trip" | "overtime";
export type AttendanceRequestStatus = "pending" | "manager_approved" | "approved" | "rejected" | "cancelled";
export type AttendanceRequest = {
  id: string; kind: AttendanceRequestKind; start_day: string; end_day: string; note: string;
  status: AttendanceRequestStatus; created_at: string; decision_note: string; manager_note?: string;
};
export type AttendanceRequestInboxRow = AttendanceRequest & { user_id: string; name: string };
export type AttendanceCorrection = { id: string; work_day: string; reason: string; status: string; decision_note?: string };
export type AttendanceCorrectionInboxRow = AttendanceCorrection & { user_id: string; name: string; created_at: string };
export type AttendancePolicy = {
  id: string; effective_on: string; work_start: string; work_end: string;
  break_windows: { start: string; end: string }[]; weekends: number[]; holidays: string[];
  tracked_users: string[]; geofence: { latitude: number; longitude: number; radius_m: number; max_accuracy_m: number } | null;
  retention_days: number | null; kpi_rules: Record<string, number | boolean> | null;
};
export type AttendanceWorkspace = {
  today: string; month: string; active: boolean; requires_location: boolean; work_start: string | null; work_end: string | null;
  last_action: AttendanceAction | null;
  open_session: boolean; on_break: boolean; overtime_declared: boolean;
  events: AttendanceEvent[];
  today_events: { id: string; work_day: string; at: string; action: AttendanceAction }[];
  corrections: AttendanceCorrection[];
  requests: AttendanceRequest[];
  can_review_request: boolean; can_review_correction: boolean; can_review_location: boolean;
  request_stage: "manager_review" | "ceo_final" | null; can_publish_policy: boolean;
  policy: AttendancePolicy | null;
};
export type AttendanceLocationFlag = {
  id: string; user_id: string; name: string; work_day: string; at: string; action: AttendanceAction;
  location_failure: string | null; review_note?: string;
};
export type KpiTaskScore = {
  score: number; leadCount?: number; overdueCount: number; overdueDeduction: number;
  positiveReports: number; negativeReports: number; reportImpact: number; supportCount?: number;
};
export type KpiAttendanceScore = {
  score: number; lateMinutes: number; lateBlocks?: number; absentDays: number;
  weekendDays: number; holidayDays: number; overtimeMin: number;
};
export type KpiDay = {
  day: string; weekendWork: boolean; holidayWork: boolean; overtimeMin: number; lateMinutes: number; fulfilledFlexibleShift: boolean;
};
export type KpiWorkspace = {
  active: boolean; month: string;
  task?: KpiTaskScore | null; attendance?: KpiAttendanceScore | null; days?: KpiDay[];
  can_read_team: boolean;
};
export type KpiTeamMember = { user_id: string; name: string; task: KpiTaskScore | null; attendance: KpiAttendanceScore | null };
export type KpiTeam = { active: boolean; month: string; members: KpiTeamMember[] };
export type KpiHistoryRow = { month: string; as_of: string; task: KpiTaskScore | null; attendance: KpiAttendanceScore | null };
export const attendanceData = (month: string | null) => callRpc<AttendanceWorkspace>("rpc_attendance_workspace", { p_month: month });
export const attendanceClock = (
  id: string, action: AttendanceAction, coords?: { latitude: number; longitude: number; accuracy: number } | null,
) => callRpc<string>("rpc_attendance_clock", {
  p_id: id, p_action: action, p_latitude: coords?.latitude ?? null, p_longitude: coords?.longitude ?? null,
  p_accuracy: coords?.accuracy ?? null,
});
export const attendanceCorrection = (id: string, day: string, reason: string) =>
  callRpc<string>("rpc_attendance_correction", { p_id: id, p_day: day, p_reason: reason });
export const kpiData = (month: string | null) => callRpc<KpiWorkspace>("rpc_kpi_workspace", { p_month: month });
export const kpiTeamData = (month: string | null) => callRpc<KpiTeam>("rpc_kpi_team", { p_month: month });
export const kpiHistory = (months: number) => callRpc<KpiHistoryRow[]>("rpc_kpi_history", { p_months: months });
export const attendanceRequest = (id: string, kind: AttendanceRequestKind, start: string, end: string, note: string) =>
  callRpc<string>("rpc_attendance_request", { p_id: id, p_kind: kind, p_start: start, p_end: end, p_note: note });
export const attendanceRequestCancel = (id: string) => callRpc<void>("rpc_attendance_request_cancel", { p_id: id });
export const attendanceRequestDecide = (id: string, decision: "approved" | "rejected", note: string) =>
  callRpc<void>("rpc_attendance_request_decide", { p_id: id, p_decision: decision, p_note: note });
export const attendanceRequestInbox = (month: string | null) =>
  callRpc<AttendanceRequestInboxRow[]>("rpc_attendance_request_inbox", { p_month: month });
export const attendanceCorrectionCancel = (id: string) => callRpc<void>("rpc_attendance_correction_cancel", { p_id: id });
export const attendanceCorrectionDecide = (id: string, decision: "approved" | "rejected", note: string) =>
  callRpc<void>("rpc_attendance_correction_decide", { p_id: id, p_decision: decision, p_note: note });
export const attendanceCorrectionInbox = (month: string | null) =>
  callRpc<AttendanceCorrectionInboxRow[]>("rpc_attendance_correction_inbox", { p_month: month });
export const attendanceLocationInbox = (month: string | null) =>
  callRpc<AttendanceLocationFlag[]>("rpc_attendance_location_inbox", { p_month: month });
export const attendanceLocationResolve = (id: string, note: string) =>
  callRpc<void>("rpc_attendance_location_resolve", { p_id: id, p_note: note });
export const publishAttendancePolicy = (policy: Record<string, unknown>) =>
  callRpc<string>("rpc_publish_attendance_policy", { p_policy: policy });
export const saveEquipmentAsset = (args: {
  p_id: string; p_brand_id: string; p_name: string; p_category?: string | null; p_purpose?: string | null;
  p_serial_number?: string | null; p_registration_number?: string | null; p_value?: number | null; p_version?: number | null;
}) => callRpc<string>("rpc_save_equipment_asset", args);
export type KpiReportRating = { rating: "positive" | "negative"; scope: "staff" | "project" };
export const getKpiReportRating = (id: string) => callRpc<KpiReportRating | null>("rpc_kpi_report_rating", { p_id: id });
export const saveKpiReportRating = (id: string, value: KpiReportRating) => callRpc("rpc_rate_kpi_report", {
  p_id: id, p_rating: value.rating, p_scope: value.scope,
});
