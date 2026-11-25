import { ApiError } from "../../api";

export function mapSupabaseError(error: { message?: string; code?: string } | null): never {
  const message = error?.message || "Алдаа гарлаа.";
  if (error?.code === "42501" || /mfa_required|forbidden|not_a_member/i.test(message)) {
    throw new ApiError(403, message === "mfa_required" ? "MFA шаардлагатай." : "Зөвшөөрөлгүй.");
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
  throw new ApiError(400, message);
}
