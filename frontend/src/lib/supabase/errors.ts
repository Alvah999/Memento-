import { ApiError } from "../../api";

export function mapSupabaseError(error: { message?: string; code?: string } | null): never {
  const message = error?.message || "Алдаа гарлаа.";
  if (error?.code === "42501" || /mfa_required|forbidden|not_a_member/i.test(message)) {
    throw new ApiError(403, message === "mfa_required" ? "MFA шаардлагатай." : "Зөвшөөрөлгүй.");
  }
  throw new ApiError(400, message);
}
