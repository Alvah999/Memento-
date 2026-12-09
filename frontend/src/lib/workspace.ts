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

export type EquipmentAsset = { id: string; brand_id: string; name: string; version: number; archived: boolean; can_edit: boolean };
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

export type AttendanceWorkspace = {
  today: string; month: string; active: boolean; requires_location: boolean; work_start: string | null; work_end: string | null;
  last_action: "clock_in" | "clock_out" | null;
  events: { id: string; work_day: string; at: string; action: "clock_in" | "clock_out"; breaks: { start: string; end: string }[] }[];
  corrections: { id: string; work_day: string; reason: string; status: string }[];
};
export type KpiWorkspace = {
  active: boolean; month: string;
  task?: { score: number; overdueCount: number; overdueDeduction: number; positiveReports: number; negativeReports: number; reportImpact: number };
  attendance?: { score: number; lateMinutes: number; absentDays: number; weekendDays: number; holidayDays: number; overtimeMin: number };
};
export const attendanceData = (month: string | null) => callRpc<AttendanceWorkspace>("rpc_attendance_workspace", { p_month: month });
export const kpiData = (month: string | null) => callRpc<KpiWorkspace>("rpc_kpi_workspace", { p_month: month });
export type KpiReportRating = { rating: "positive" | "negative"; scope: "staff" | "project" };
export const getKpiReportRating = (id: string) => callRpc<KpiReportRating | null>("rpc_kpi_report_rating", { p_id: id });
export const saveKpiReportRating = (id: string, value: KpiReportRating) => callRpc("rpc_rate_kpi_report", {
  p_id: id, p_rating: value.rating, p_scope: value.scope,
});
