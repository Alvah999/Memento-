import { ApiError } from "../../api";

export function mapSupabaseError(error: { message?: string; code?: string } | null): never {
  const message = error?.message || "Алдаа гарлаа.";
  if (message === "material_in_use" || message === "material_unavailable") {
    throw new ApiError(422, "Материалын төлөв энэ үйлдлийг зөвшөөрөхгүй байна.", message);
  }
  if (/read_only/i.test(message)) {
    throw new ApiError(422, "Дууссан төслийн чат зөвхөн уншина.");
  }
  if (/overpay/i.test(message)) {
    throw new ApiError(422, "Төлбөр авлагаас хэтэрч байна.");
  }
  if (/archived/i.test(message)) {
    throw new ApiError(422, "Архивласан төсөлд гүйлгээ бүртгэх боломжгүй.");
  }
  if (/aal2.*unenroll|unenroll.*aal2|AAL2 required to unenroll/i.test(message)) {
    throw new ApiError(
      403,
      "AAL2 is required to unenroll a verified factor from this session. Use owner Auth Admin recovery, then enroll a new QR.",
    );
  }
  if (/invalid\s*totp|invalid.*(code|token)/i.test(message)) {
    throw new ApiError(
      422,
      "Invalid TOTP code. Use the current MEMENTO OS authenticator entry, or reset the factor if it is missing.",
    );
  }
  if (/not_member/i.test(message)) {
    throw new ApiError(422, "Хариуцагч төслийн гишүүн байх ёстой.", "not_member");
  }
  if (message === "edit_conflict") {
    throw new ApiError(409, "Өгөгдөл өөрчлөгдсөн. Шинэ хувилбарыг ачаална уу.", message);
  }
  if (error?.code === "23P01") {
    throw new ApiError(409, "Энэ хугацаанд сонгосон төхөөрөмж захиалгатай байна.", "equipment_overlap");
  }
  if (message === "schedule_conflict") {
    throw new ApiError(422, "Төслийн хугацаанаас гарах даалгавар байна.", message);
  }
  if (message === "signup_authenticator_required") {
    throw new ApiError(422, "Бүртгэлийг батлахаас өмнө хэрэглэгч баталгаажуулагчаа тохируулна.", message);
  }
  if (message === "signup_email_confirmation_required") {
    throw new ApiError(422, "Хэрэглэгч эхлээд имэйлээ баталгаажуулна уу.", message);
  }
  if (message === "invalid_subtask_parent") {
    throw new ApiError(422, "Дэд ажлын үндсэн даалгавар буруу байна.", message);
  }
  if (message === "invalid_dependency") {
    throw new ApiError(422, "Сонгосон урьдчилсан даалгавар буруу эсвэл давталт үүсгэж байна.", message);
  }
  if (message === "blocked_dependency") {
    throw new ApiError(422, "Урьдчилсан даалгавруудыг эхэлж дуусгана уу.", message);
  }
  if (message === "open_tasks" || message === "pending_approval") {
    throw new ApiError(422, "Дуусаагүй ажил эсвэл хүлээгдэж буй зөвшөөрөл байна.", message);
  }
  if (message === "attendance_request_required") {
    throw new ApiError(422, "Энэ өдөрт зөвшөөрөгдсөн чөлөө эсвэл алсаас ажиллах хүсэлт байхгүй.");
  }
  if (message === "attendance_inactive") {
    throw new ApiError(422, "Ирцийн бодлого идэвхгүй байна.");
  }
  if (message === "attendance_location_required") {
    throw new ApiError(422, "Байршлын зөвшөөрөл шаардлагатай.");
  }
  if (message === "attendance_outside") {
    throw new ApiError(422, "Ажлын байрны хүрээнээс гадуур байна.");
  }
  if (message === "invalid_state") {
    throw new ApiError(422, "Одоогийн төлөвт энэ үйлдлийг хийх боломжгүй.");
  }
  if (message === "kpi_rules_incomplete") {
    throw new ApiError(422, "KPI дүрмийн тохиргоо бүрэн бус байна.");
  }
  if (message === "location_retention_unavailable") {
    throw new ApiError(422, "Байршлын хадгалалтын хугацааг энэ орчинд тохируулах боломжгүй.");
  }
  if (/duplicate key value violates unique constraint/i.test(message)) {
    throw new ApiError(409, "Энэ огнооны бодлого аль хэдийн бүртгэгдсэн.");
  }
  if (/invalid_kind|invalid_amount|invalid_action|validation/i.test(message)) {
    throw new ApiError(422, "Өгөгдөл буруу.");
  }
  if (/conflict/i.test(message)) {
    throw new ApiError(409, "Энэ хүсэлтийг аль хэдийн шийдсэн.");
  }
  if (/not_found/i.test(message)) {
    throw new ApiError(404, "Олдсонгүй.");
  }
  if (error?.code === "42501" || /mfa_required|forbidden|not_a_member|suspended|rejected/i.test(message)) {
    if (/mfa_required/i.test(message)) {
      // Typed code lets withSessionMfa elevate+retry centrally (no dead-end toast).
      throw new ApiError(403, "MFA шаардлагатай. Баталгаажуулаад дахин оролдоно уу.",
        message === "fresh_mfa_required" ? message : "mfa_required");
    }
    if (/not_a_member/i.test(message)) {
      throw new ApiError(403, "Бүртгэл Super Admin-ийн зөвшөөрөл хүлээж байна.");
    }
    if (/suspended/i.test(message)) throw new ApiError(403, "Бүртгэл түдгэлзсэн.");
    if (/rejected/i.test(message)) throw new ApiError(403, "Бүртгэлийг татгалзсан.");
    throw new ApiError(403, "Зөвшөөрөлгүй.");
  }
  if (error?.code === "28000" || /not_authenticated/i.test(message)) {
    throw new ApiError(401, "Нэвтрээгүй байна.");
  }
  if (/no_organization/i.test(message)) {
    throw new ApiError(409, "Байгууллага үүсээгүй байна.");
  }
  if (/already_member|duplicate/i.test(message)) {
    throw new ApiError(409, "Энэ бүртгэл аль хэдийн гишүүн.");
  }
  // Unmapped Postgres/PostgREST text can name tables, columns, policies, or
  // SQLSTATEs. Keep curated RAISE codes, but replace raw engine diagnostics.
  const backendDetail =
    /(row-level security|permission denied|syntax error|invalid input syntax|relation "[^"]*"|column "[^"]*"|function "[^"]*"|constraint "[^"]*"|violates |PGRST\d+|pg_|SQLSTATE)/i.test(
      message,
    );
  throw new ApiError(400, backendDetail ? "Алдаа гарлаа." : message);
}
