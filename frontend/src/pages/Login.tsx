import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { LivingDoorLayout } from "../components/LivingDoorLayout";
import { PasswordRequirements } from "../components/PasswordRequirements";
import {
  clearPasswordRecovery,
  isPasswordRecoveryPending,
  markPasswordRecovery,
  prepareSignupMfa,
  registerAccount,
  requestPasswordReset,
  signIn,
  signOut,
  updatePasswordAfterRecovery,
} from "../lib/auth";
import {
  firstPasswordFailure,
  localizePasswordError,
  PASSWORD_MIN_LENGTH,
} from "../lib/passwordPolicy";
import { tryGetSupabase } from "../lib/supabase/client";
import {
  MfaSessionPendingError,
  supabaseMfaStatus,
  supabaseMfaVerifyChallenge,
  supabaseMfaVerifyEnroll,
  type MfaGateNeed,
} from "../lib/supabase/mfa";
import { MfaGateModal } from "../components/MfaGateModal";
import { useApp } from "../App";
import { useT } from "../lib/i18n";
import { ApiError, type Me } from "../api";

type AuthMode = "login" | "register" | "forgot" | "recovery";
type DoorTone = "idle" | "focused" | "typing" | "busy" | "error" | "success";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function useRouteAuthMode(): AuthMode {
  const location = useLocation();
  if (location.pathname.startsWith("/register")) return "register";
  if (new URLSearchParams(location.search).get("mode") === "forgot") return "forgot";
  return "login";
}

function readFormString(form: FormData, key: string): string {
  return String(form.get(key) || "").trim();
}

function LivingDoorAuth({ forcedMode }: { forcedMode?: AuthMode }) {
  const routeMode = useRouteAuthMode();
  const [mode, setMode] = useState<AuthMode>(() =>
    isPasswordRecoveryPending() ? "recovery" : forcedMode || routeMode,
  );
  const { me, refresh } = useApp();
  const navigate = useNavigate();
  const t = useT();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryConfirm, setRecoveryConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useState(false);
  const [mfaGate, setMfaGate] = useState<Extract<MfaGateNeed, { kind: "enroll" | "challenge" }> | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [pendingMe, setPendingMe] = useState<Me | null>(null);
  const [pendingRecoveryPassword, setPendingRecoveryPassword] = useState<string | null>(null);
  useEffect(() => {
    // Only auto-enter workspace after post-approve hydrate — never during password MFA step-up.
    if (me && mode === "login" && !isPasswordRecoveryPending() && !mfaGate && !pendingMe) {
      navigate("/", { replace: true });
    }
  }, [me, mode, navigate, mfaGate, pendingMe]);

  useEffect(() => {
    if (mode !== "login" || me || isPasswordRecoveryPending() || mfaGate || pendingMe) return;
    let cancelled = false;
    // Confirmed session: show pending wait, then hydrate after Super Admin approve.
    const syncSession = async () => {
      if (isPasswordRecoveryPending() || mfaGate || pendingMe) return;
      const signup = await prepareSignupMfa().catch(() => null);
      if (cancelled || isPasswordRecoveryPending()) return;
      if (signup?.kind === "pending") {
        setMessage(t("auth.pendingApproval"));
        return;
      }
      const client = tryGetSupabase();
      if (!client) return;
      const { data } = await client.auth.getSession();
      if (cancelled || !data.session) return;
      // Approved retained session: clear pending copy and hydrate Guard via / .
      setMessage("");
      await refresh().catch(() => undefined);
    };
    void syncSession();
    const interval = window.setInterval(() => {
      void syncSession();
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [mode, me, t, refresh, mfaGate, pendingMe]);

  useEffect(() => {
    // Keep forgot/recovery panels until the user navigates away.
    if (mode === "forgot" || mode === "recovery") return;
    if (forcedMode === "register") setMode("register");
    else setMode(routeMode);
  }, [forcedMode, routeMode, mode]);

  // Password-recovery deep link from Supabase email (detectSessionInUrl).
  // Persist a sessionStorage gate so reload still shows the form and blocks workspace access.
  useEffect(() => {
    if (isPasswordRecoveryPending()) {
      setMode("recovery");
    }
    const client = tryGetSupabase();
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        markPasswordRecovery();
        setMode("recovery");
        setError("");
        setMessage("");
        setUnlocked(false);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setError("");
    setMessage("");
    setUnlocked(false);
    setBusy(false);
    setRegPassword("");
    setRegConfirm("");
    setRecoveryPassword("");
    setRecoveryConfirm("");
  }, [mode]);

  useEffect(() => {
    if (!typing) return;
    const timer = window.setTimeout(() => setTyping(false), 420);
    return () => window.clearTimeout(timer);
  }, [typing, email, password, regPassword, recoveryPassword]);

  function passwordFailureMessage(value: string): string {
    const failure = firstPasswordFailure(value);
    if (failure === "empty") return t("auth.passwordRequired");
    if (failure === "length") return t("auth.passwordTooShort");
    if (failure) return t("auth.passwordPolicyFailed");
    return t("auth.passwordPolicyFailed");
  }

  function authCatchMessage(err: unknown, fallbackKey: string): string {
    const raw = err instanceof Error ? err.message : "";
    return localizePasswordError(raw, t) || t(fallbackKey);
  }

  const tone: DoorTone = useMemo(() => {
    if (unlocked) return "success";
    if (message && (mode === "forgot" || mode === "register" || mode === "recovery")) return "success";
    if (error) return "error";
    if (busy) return "busy";
    if (typing) return "typing";
    if (focused) return "focused";
    return "idle";
  }, [unlocked, message, mode, error, busy, typing, focused]);

  function markTyping() {
    setTyping(true);
  }

  function validateEmail(value: string): string | null {
    if (!value) return t("auth.invalidEmail");
    if (!EMAIL_RE.test(value)) return t("auth.invalidEmail");
    return null;
  }

  /**
   * Prefer FormData over React state so browser autofill values are included.
   * Autofill can paint the input without firing onChange → empty controlled state
   * previously caused Supabase `validation_failed` / "missing email or phone".
   */
  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    // Never drop the recovery gate from a failed/autofilled login submit.
    if (isPasswordRecoveryPending()) {
      setMode("recovery");
      setError("");
      return;
    }
    const form = new FormData(event.currentTarget);
    const nextEmail = readFormString(form, "email") || email.trim();
    const nextPassword = String(form.get("password") || password);
    setEmail(nextEmail);
    setPassword(nextPassword);

    const emailError = validateEmail(nextEmail);
    if (emailError) {
      setError(emailError);
      return;
    }
    if (!nextPassword) {
      setError(t("auth.passwordRequired"));
      return;
    }

    setError("");
    setBusy(true);
    try {
      const me = await signIn(nextEmail, nextPassword);
      clearPasswordRecovery();
      await finishLogin(me);
    } catch (err) {
      if (err instanceof MfaSessionPendingError) {
        // Password accepted; complete enroll/challenge before workspace entry.
        setPendingMe(err.me || null);
        setMfaGate(err.gate);
        setMfaCode("");
        setBusy(false);
        return;
      }
      if (err instanceof ApiError && err.code === "registration_pending") {
        setMessage(t("auth.pendingApproval"));
      } else if (err instanceof ApiError && err.code === "signup_mfa_unavailable") {
        setError(t("auth.signupMfaRetry"));
      } else {
        setError(err instanceof Error ? err.message : t("auth.loginFailed"));
      }
      setBusy(false);
    }
  }

  async function finishLogin(me: Me) {
    if (me.permissions.client) {
      await signOut();
      await refresh();
      setError(t("auth.loginFailed"));
      setBusy(false);
      return;
    }
    await refresh();
    setUnlocked(true);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    await new Promise((resolve) => window.setTimeout(resolve, reduce ? 0 : 520));
    navigate("/");
  }

  async function completeLoginMfa() {
    if (!mfaGate) return;
    setBusy(true);
    setError("");
    try {
      if (mfaGate.kind === "enroll") {
        await supabaseMfaVerifyEnroll(mfaGate.enroll.factorId, mfaCode);
      } else {
        await supabaseMfaVerifyChallenge(mfaCode, mfaGate.status.factorId ?? undefined);
      }
      setMfaGate(null);
      setMfaCode("");
      if (pendingRecoveryPassword !== null) {
        setPendingRecoveryPassword(null);
        await finishPasswordRecovery(pendingRecoveryPassword);
        setBusy(false);
        return;
      }
      // Re-run sign-in path via refresh after AAL2 — me already active.
      const { fetchMe } = await import("../lib/auth");
      const me = pendingMe || (await fetchMe());
      if (!me) throw new Error(t("auth.loginFailed"));
      setPendingMe(null);
      clearPasswordRecovery();
      await finishLogin(me);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.loginFailed"));
      setBusy(false);
    }
  }

  async function cancelLoginMfa() {
    setMfaGate(null);
    setMfaCode("");
    if (pendingRecoveryPassword !== null) {
      setPendingRecoveryPassword(null);
      return;
    }
    setPendingMe(null);
    await signOut().catch(() => undefined);
    setBusy(false);
  }

  async function submitRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const nextEmail = readFormString(form, "email");
    const nextPassword = String(form.get("password") || "");
    const confirm = String(form.get("password_confirm") || "");

    const emailError = validateEmail(nextEmail);
    if (emailError) {
      setError(emailError);
      return;
    }
    if (firstPasswordFailure(nextPassword)) {
      setError(passwordFailureMessage(nextPassword));
      return;
    }
    if (nextPassword !== confirm) {
      setError(t("auth.passwordMismatch"));
      return;
    }

    setError("");
    setMessage("");
    setBusy(true);
    try {
      const result = await registerAccount({
        first_name: readFormString(form, "first_name"),
        last_name: readFormString(form, "last_name"),
        email: nextEmail,
        phone: readFormString(form, "phone"),
        password: nextPassword,
        password_confirm: confirm,
      });
      // Approval message only — do not play door-unlock / login success animation.
      if (result.emailConfirmationRequired) setMessage(t("auth.confirmEmail"));
      else {
        const signup = await prepareSignupMfa().catch(() => null);
        setMessage(signup?.kind === "pending" ? t("auth.pendingApproval") : result.message);
      }
      setUnlocked(false);
    } catch (err) {
      setError(authCatchMessage(err, "auth.registerFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function submitForgot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const nextEmail = readFormString(form, "email") || email.trim();
    setEmail(nextEmail);
    const emailError = validateEmail(nextEmail);
    if (emailError) {
      setError(emailError);
      return;
    }
    setError("");
    setBusy(true);
    try {
      const result = await requestPasswordReset(nextEmail);
      setMessage(result.message || t("auth.resetSent"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.loginFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const nextPassword = String(form.get("password") || "");
    const confirm = String(form.get("password_confirm") || "");
    if (firstPasswordFailure(nextPassword)) {
      setError(passwordFailureMessage(nextPassword));
      return;
    }
    if (nextPassword !== confirm) {
      setError(t("auth.passwordMismatch"));
      return;
    }
    setError("");
    setBusy(true);
    try {
      const status = await supabaseMfaStatus();
      if (status.factorId && status.aal !== "aal2") {
        setPendingRecoveryPassword(nextPassword);
        setMfaGate({ kind: "challenge", status });
        setMfaCode("");
        return;
      }
      await finishPasswordRecovery(nextPassword);
    } catch (err) {
      setError(authCatchMessage(err, "auth.loginFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function finishPasswordRecovery(password: string) {
    await updatePasswordAfterRecovery(password);
    clearPasswordRecovery();
    setMessage(t("auth.passwordUpdated"));
    await refresh();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    await new Promise((resolve) => window.setTimeout(resolve, reduce ? 0 : 480));
    navigate("/");
  }

  const doorMode = mode === "register" ? "register" : "login";
  const title =
    mode === "register"
      ? t("action.register")
      : mode === "forgot"
        ? t("auth.resetTitle")
        : mode === "recovery"
          ? t("action.resetPassword")
          : t("auth.welcome");

  return (
    <LivingDoorLayout mode={doorMode} unlocked={unlocked} tone={tone} showOpening={mode === "login" && !me}>
      <h1 className="ld-title">{title}</h1>
      {mode === "login" ? <p className="ld-intro">{t("auth.loginIntro")}</p> : null}
      {mode === "register" ? <p className="ld-intro">{t("auth.registerIntro")}</p> : null}
      {mode === "forgot" ? <p className="ld-intro">{t("auth.resetHint")}</p> : null}

      {mode === "login" || mode === "register" ? (
        <nav className="ld-tabs" aria-label={`${t("action.login")} / ${t("action.register")}`}>
          <Link
            to="/login"
            className={mode === "login" ? "is-active" : undefined}
            aria-current={mode === "login" ? "page" : undefined}
            onClick={() => setMode("login")}
          >
            {t("action.login")}
          </Link>
          <Link
            to="/register"
            className={mode === "register" ? "is-active" : undefined}
            aria-current={mode === "register" ? "page" : undefined}
            onClick={() => setMode("register")}
          >
            {t("action.register")}
          </Link>
        </nav>
      ) : null}

      {mode === "login" ? (
        <form
          id="login-form"
          className="ld-form"
          onSubmit={submitLogin}
          noValidate
          onFocusCapture={() => setFocused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
          }}
        >
          <div className="ld-field">
            <label htmlFor="gk-email">{t("field.email")}</label>
            <input
              id="gk-email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                markTyping();
              }}
              placeholder="name@memento.mn"
              autoComplete="email"
              inputMode="email"
              required
            />
          </div>

          <div className="ld-field">
            <label htmlFor="gk-password">{t("field.password")}</label>
            <div className="ld-field-password">
              <input
                id="gk-password"
                name="password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  markTyping();
                }}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="ld-toggle-pw"
                aria-label={showPassword ? t("action.hidePassword") : t("action.showPassword")}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
              </button>
            </div>
          </div>

          {error && !mfaGate ? <p id="auth-error" role="alert" className="ld-error">{error}</p> : null}
          {message ? <p role="status" className="ld-success">{message}</p> : null}

          <button id="gk-submit" type="submit" className="ld-submit" disabled={busy}>
            {busy ? t("auth.signingIn") : unlocked ? t("auth.unlocked") : t("auth.openDoor")}
          </button>

          <button
            type="button"
            className="ld-forgot"
            onClick={() => {
              setMode("forgot");
              setError("");
              setMessage("");
            }}
          >
            {t("auth.forgotPassword")}
          </button>
        </form>
      ) : null}

      {mode === "forgot" ? (
        message ? (
          <div className="ld-form" role="status">
            <p className="ld-success">{message}</p>
            <button type="button" className="ld-submit" onClick={() => setMode("login")}>
              {t("auth.backToLogin")}
            </button>
          </div>
        ) : (
          <form
            className="ld-form"
            onSubmit={submitForgot}
            noValidate
            onFocusCapture={() => setFocused(true)}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
            }}
          >
            <div className="ld-field">
              <label htmlFor="gk-forgot-email">{t("field.email")}</label>
              <input
                id="gk-forgot-email"
                name="email"
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  markTyping();
                }}
                autoComplete="email"
                required
              />
            </div>
            {error ? <p role="alert" className="ld-error">{error}</p> : null}
            <button type="submit" className="ld-submit" disabled={busy}>
              {busy ? t("toast.loading") : t("action.sendReset")}
            </button>
            <button type="button" className="ld-forgot" onClick={() => setMode("login")}>
              {t("auth.backToLogin")}
            </button>
          </form>
        )
      ) : null}

      {mode === "recovery" ? (
        message ? (
          <div className="ld-form" role="status">
            <p className="ld-success">{message}</p>
          </div>
        ) : (
          <form className="ld-form" onSubmit={submitRecovery} noValidate>
            <p className="ld-intro">{t("auth.resetHint")}</p>
            <div className="ld-field">
              <label htmlFor="gk-new-password">{t("field.password")}</label>
              <input
                id="gk-new-password"
                name="password"
                type={showPassword ? "text" : "password"}
                value={recoveryPassword}
                onChange={(event) => {
                  setRecoveryPassword(event.target.value);
                  markTyping();
                }}
                minLength={PASSWORD_MIN_LENGTH}
                required
                autoComplete="new-password"
              />
            </div>
            <div className="ld-field">
              <label htmlFor="gk-new-password-confirm">{t("field.passwordAgain")}</label>
              <input
                id="gk-new-password-confirm"
                name="password_confirm"
                type={showPassword ? "text" : "password"}
                value={recoveryConfirm}
                onChange={(event) => setRecoveryConfirm(event.target.value)}
                minLength={PASSWORD_MIN_LENGTH}
                required
                autoComplete="new-password"
              />
            </div>
            <PasswordRequirements password={recoveryPassword} confirm={recoveryConfirm} />
            {error ? <p role="alert" className="ld-error">{error}</p> : null}
            <button type="submit" className="ld-submit" disabled={busy}>
              {busy ? t("toast.loading") : t("action.resetPassword")}
            </button>
            <button
              type="button"
              className="ld-forgot"
              disabled={busy}
              onClick={async () => {
                if (busy) return;
                setBusy(true);
                setError("");
                try {
                  // Keep recovery gate until the session is actually cleared.
                  await signOut();
                  clearPasswordRecovery();
                  await refresh();
                  setMode("login");
                  setMessage("");
                } catch (err) {
                  setError(err instanceof Error ? err.message : t("auth.loginFailed"));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("auth.backToLogin")}
            </button>
          </form>
        )
      ) : null}

      {mode === "register" ? (
        message ? (
          <div className="ld-form" role="status">
            <p className="ld-success">{message}</p>
            <Link to="/login" className="ld-submit" style={{ display: "grid", placeItems: "center", textDecoration: "none" }}>
              {t("auth.backToLogin")}
            </Link>
          </div>
        ) : (
          <form
            id="register-form"
            className="ld-form"
            onSubmit={submitRegister}
            noValidate
            onFocusCapture={() => setFocused(true)}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
            }}
            onChange={markTyping}
          >
            <div className="ld-name-row">
              <div className="ld-field">
                <label htmlFor="gk-first-name">{t("field.firstName")}</label>
                <input id="gk-first-name" name="first_name" required autoComplete="given-name" />
              </div>
              <div className="ld-field">
                <label htmlFor="gk-last-name">{t("field.lastName")}</label>
                <input id="gk-last-name" name="last_name" required autoComplete="family-name" />
              </div>
            </div>
            <div className="ld-field">
              <label htmlFor="gk-reg-email">{t("field.email")}</label>
              <input id="gk-reg-email" name="email" type="email" required autoComplete="email" placeholder="name@memento.mn" />
            </div>
            <div className="ld-field">
              <label htmlFor="gk-phone">
                {t("field.phone")} <span className="ld-optional">({t("common.optional")})</span>
              </label>
              <input id="gk-phone" name="phone" type="tel" autoComplete="tel" />
            </div>
            <div className="ld-name-row">
              <div className="ld-field">
                <label htmlFor="gk-reg-password">{t("field.password")}</label>
                <div className="ld-field-password">
                  <input
                    id="gk-reg-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    value={regPassword}
                    onChange={(event) => {
                      setRegPassword(event.target.value);
                      markTyping();
                    }}
                    minLength={PASSWORD_MIN_LENGTH}
                    required
                    autoComplete="new-password"
                    placeholder="••••••••••••"
                  />
                  <button
                    type="button"
                    className="ld-toggle-pw"
                    aria-label={showPassword ? t("action.hidePassword") : t("action.showPassword")}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((value) => !value)}
                  >
                    {showPassword ? <EyeOff size={18} strokeWidth={1.75} /> : <Eye size={18} strokeWidth={1.75} />}
                  </button>
                </div>
              </div>
              <div className="ld-field">
                <label htmlFor="gk-password-confirm">{t("field.passwordAgain")}</label>
                <input
                  id="gk-password-confirm"
                  name="password_confirm"
                  type={showPassword ? "text" : "password"}
                  value={regConfirm}
                  onChange={(event) => setRegConfirm(event.target.value)}
                  minLength={PASSWORD_MIN_LENGTH}
                  required
                  autoComplete="new-password"
                />
              </div>
            </div>

            <PasswordRequirements password={regPassword} confirm={regConfirm} />
            {error ? <p role="alert" className="ld-error">{error}</p> : null}

            <button id="gk-submit" type="submit" className="ld-submit" disabled={busy}>
              {busy ? t("auth.registering") : t("action.register")}
            </button>
          </form>
        )
      ) : null}
      {mfaGate && (
        <MfaGateModal
          gate={mfaGate}
          code={mfaCode}
          busy={busy}
          error={error}
          title={mfaGate.kind === "enroll" ? t("auth.mfaEnrollTitle") : t("auth.mfaChallengeTitle")}
          enrollHint={t("auth.mfaEnrollHint")}
          challengeHint={t("auth.mfaChallengeHint")}
          codeLabel={t("auth.mfaCode")}
          confirmLabel={t("auth.confirm")}
          cancelLabel={t("auth.cancel")}
          onCodeChange={setMfaCode}
          onConfirm={() => void completeLoginMfa()}
          onCancel={() => void cancelLoginMfa()}
        />
      )}
    </LivingDoorLayout>
  );
}

export function LoginPage() {
  return <LivingDoorAuth />;
}

export function RegisterPage() {
  return <LivingDoorAuth forcedMode="register" />;
}
