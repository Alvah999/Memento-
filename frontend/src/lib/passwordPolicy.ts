/**
 * Password rules for MEMENTOS auth surfaces.
 * App/Django: min 12 + common-password reject.
 * Singapore GoTrue: also requires lower, upper, digit, and symbol.
 * Checklist mirrors the stricter live SoR so users never see raw Supabase text.
 */

export const PASSWORD_MIN_LENGTH = 12;

/** Character classes required by hosted GoTrue (Singapore). */
const LOWER_RE = /[a-z]/;
const UPPER_RE = /[A-Z]/;
const DIGIT_RE = /[0-9]/;
const SYMBOL_RE = /[!@#$%^&*()_+\-=[\]{};':"|<>?,./`~]/;

export type PasswordChecks = {
  length: boolean;
  lower: boolean;
  upper: boolean;
  digit: boolean;
  symbol: boolean;
};

export type PasswordCheckKey = keyof PasswordChecks;

export const PASSWORD_CHECK_ORDER: PasswordCheckKey[] = [
  "length",
  "lower",
  "upper",
  "digit",
  "symbol",
];

export function evaluatePassword(password: string): PasswordChecks {
  return {
    length: password.length >= PASSWORD_MIN_LENGTH,
    lower: LOWER_RE.test(password),
    upper: UPPER_RE.test(password),
    digit: DIGIT_RE.test(password),
    symbol: SYMBOL_RE.test(password),
  };
}

export function isPasswordPolicySatisfied(password: string): boolean {
  const checks = evaluatePassword(password);
  return PASSWORD_CHECK_ORDER.every((key) => checks[key]);
}

/** First failing rule — for concise client-side alerts. */
export function firstPasswordFailure(password: string): PasswordCheckKey | "empty" | null {
  if (!password) return "empty";
  const checks = evaluatePassword(password);
  for (const key of PASSWORD_CHECK_ORDER) {
    if (!checks[key]) return key;
  }
  return null;
}

type AuthLikeError = {
  message?: string;
  code?: string;
  status?: number;
  // supabase-js may attach weak_password on AuthError
  weak_password?: { reasons?: string[] };
};

/**
 * Map GoTrue / Django password failures to a short Mongolian default
 * (product language). UI catch paths may re-localize via localizePasswordError.
 */
export function mapPasswordErrorMn(error: AuthLikeError): string {
  const message = (error.message || "").trim();
  const code = (error.code || "").toLowerCase();
  const reasons = error.weak_password?.reasons || [];
  const blob = `${code} ${message} ${reasons.join(" ")}`.toLowerCase();

  if (/too common|common password|entirely numeric|too similar|password is too similar/i.test(message)) {
    if (/similar/i.test(message)) {
      return "Нууц үг хэт төстэй байна. Өөр нууц үг сонгоно уу.";
    }
    return "Нууц үг хэтэрхий энгийн байна. Өөр нууц үг сонгоно уу.";
  }
  if (code === "weak_password" || /weak_password|password should|characters|length/i.test(blob)) {
    if (/length|at least \d+ characters/i.test(blob) && !/abcdefghijklmnopqrstuvwxyz/i.test(message)) {
      return "Нууц үг хамгийн багадаа 12 тэмдэгт байх ёстой.";
    }
    return "Нууц үг шаардлагыг хангаагүй байна. Жагсаалтыг шалгана уу.";
  }
  if (/same as|similar to/i.test(message)) {
    return "Нууц үг хэт төстэй байна. Өөр нууц үг сонгоно уу.";
  }
  // Never surface raw GoTrue character-class dumps.
  if (/abcdefghijklmnopqrstuvwxyz|0123456789|!@#\$%\^/i.test(message)) {
    return "Нууц үг шаардлагыг хангаагүй байна. Жагсаалтыг шалгана уу.";
  }
  return message || "Нууц үг шинэчилж чадсангүй.";
}

/** Re-home known MN/EN/raw password errors onto the active locale catalog. */
export function localizePasswordError(
  message: string,
  t: (key: string) => string,
): string {
  const m = (message || "").trim();
  if (!m) return t("auth.passwordPolicyFailed");
  if (/таарахгүй|do not match|mismatch/i.test(m)) return t("auth.passwordMismatch");
  if (/оруулна уу|required/i.test(m) && /нууц|password/i.test(m)) return t("auth.passwordRequired");
  if (/одоогийн|current.*incorrect|current.*wrong|буруу/i.test(m) && /нууц|password/i.test(m)) {
    return t("auth.passwordCurrentWrong");
  }
  if (/хэтэрхий энгийн|too common|common password|entirely numeric/i.test(m)) {
    return t("auth.passwordTooCommon");
  }
  if (/хэт төстэй|similar to|same as|too similar/i.test(m)) return t("auth.passwordTooSimilar");
  if (
    /хамгийн багадаа 12|too short|at least 12|must contain at least/i.test(m) &&
    !/abcdefghijklmnopqrstuvwxyz/i.test(m)
  ) {
    return t("auth.passwordTooShort");
  }
  if (
    /шаардлагыг хангаагүй|checklist|weak_password|password should|abcdefghijklmnopqrstuvwxyz|!@#\$%\^/i.test(
      m,
    )
  ) {
    return t("auth.passwordPolicyFailed");
  }
  return m;
}
