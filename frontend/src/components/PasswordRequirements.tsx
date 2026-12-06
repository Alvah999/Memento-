import {
  evaluatePassword,
  PASSWORD_CHECK_ORDER,
  type PasswordCheckKey,
} from "../lib/passwordPolicy";
import { useT } from "../lib/i18n";
import "./password-requirements.css";

const LABEL_KEY: Record<PasswordCheckKey, string> = {
  length: "auth.pwReqLength",
  lower: "auth.pwReqLower",
  upper: "auth.pwReqUpper",
  digit: "auth.pwReqDigit",
  symbol: "auth.pwReqSymbol",
};

type Props = {
  password: string;
  /** Optional confirm field — shows match row when provided (including empty). */
  confirm?: string;
  className?: string;
};

export function PasswordRequirements({ password, confirm, className }: Props) {
  const t = useT();
  const checks = evaluatePassword(password);
  const showConfirm = confirm !== undefined;
  const confirmOk = showConfirm && confirm.length > 0 && confirm === password;

  return (
    <ul
      className={["pw-req", className].filter(Boolean).join(" ")}
      aria-label={t("auth.pwReqTitle")}
    >
      {PASSWORD_CHECK_ORDER.map((key) => {
        const ok = checks[key];
        return (
          <li key={key} className={ok ? "is-met" : undefined} data-met={ok ? "1" : "0"}>
            <span className="pw-req-mark" aria-hidden="true">
              {ok ? "✓" : "○"}
            </span>
            <span>{t(LABEL_KEY[key])}</span>
          </li>
        );
      })}
      {showConfirm ? (
        <li className={confirmOk ? "is-met" : undefined} data-met={confirmOk ? "1" : "0"}>
          <span className="pw-req-mark" aria-hidden="true">
            {confirmOk ? "✓" : "○"}
          </span>
          <span>{t("auth.pwReqMatch")}</span>
        </li>
      ) : null}
    </ul>
  );
}
