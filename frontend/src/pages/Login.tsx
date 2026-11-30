import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { LivingDoorLayout } from "../components/LivingDoorLayout";
import { registerAccount, signIn } from "../lib/auth";
import { useApp } from "../App";

type AuthMode = "login" | "register";
type DoorTone = "idle" | "focused" | "typing" | "busy" | "error" | "success";

function useAuthMode(): AuthMode {
  const location = useLocation();
  return location.pathname.startsWith("/register") ? "register" : "login";
}

function LivingDoorAuth({ forcedMode }: { forcedMode?: AuthMode }) {
  const routeMode = useAuthMode();
  const mode = forcedMode || routeMode;
  const { refresh } = useApp();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    setError("");
    setMessage("");
    setUnlocked(false);
    setBusy(false);
  }, [mode]);

  useEffect(() => {
    if (!typing) return;
    const timer = window.setTimeout(() => setTyping(false), 420);
    return () => window.clearTimeout(timer);
  }, [typing, email, password]);

  const tone: DoorTone = useMemo(() => {
    if (unlocked || message) return "success";
    if (error) return "error";
    if (busy) return "busy";
    if (typing) return "typing";
    if (focused) return "focused";
    return "idle";
  }, [unlocked, message, error, busy, typing, focused]);

  function markTyping() {
    setTyping(true);
  }

  async function submitLogin(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const me = await signIn(email, password);
      await refresh();
      setUnlocked(true);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      await new Promise((resolve) => window.setTimeout(resolve, reduce ? 0 : 520));
      navigate(me.permissions.client ? "/portal" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Нэвтэрч чадсангүй.");
      setBusy(false);
    }
  }

  async function submitRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const result = await registerAccount({
        first_name: String(form.get("first_name") || ""),
        last_name: String(form.get("last_name") || ""),
        email: String(form.get("email") || ""),
        phone: String(form.get("phone") || ""),
        password: String(form.get("password") || ""),
        password_confirm: String(form.get("password_confirm") || ""),
      });
      setMessage(result.message);
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Бүртгэж чадсангүй.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <LivingDoorLayout mode={mode} unlocked={unlocked} tone={tone}>
      <h1 className="ld-title">{mode === "register" ? "Бүртгүүлэх" : "Тавтай морил"}</h1>
      <p className="ld-intro">
        {mode === "register"
          ? "Ажлын орчинд бүртгүүлнэ үү. Зөвшөөрөл хүлээнэ."
          : "Хаалгаар дамжин ажлын орчиндоо нэвтэрнэ үү."}
      </p>

      <nav className="ld-tabs" aria-label="Нэвтрэх эсвэл бүртгүүлэх">
        <Link to="/login" className={mode === "login" ? "is-active" : undefined} aria-current={mode === "login" ? "page" : undefined}>
          Нэвтрэх
        </Link>
        <Link to="/register" className={mode === "register" ? "is-active" : undefined} aria-current={mode === "register" ? "page" : undefined}>
          Бүртгүүлэх
        </Link>
      </nav>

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
            <label htmlFor="gk-email">И-мэйл</label>
            <input
              id="gk-email"
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                markTyping();
              }}
              placeholder="name@memento.mn"
              autoComplete="email"
              required
            />
          </div>

          <div className="ld-field">
            <label htmlFor="gk-password">Нууц үг</label>
            <div className="ld-field-password">
              <input
                id="gk-password"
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
                aria-label="Нууц үг харах"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeOff size={18} strokeWidth={1.75} aria-hidden="true" /> : <Eye size={18} strokeWidth={1.75} aria-hidden="true" />}
              </button>
            </div>
          </div>

          {error ? <p id="auth-error" role="alert" className="ld-error">{error}</p> : null}

          <button id="gk-submit" type="submit" className="ld-submit" disabled={busy}>
            {busy ? "Нэвтэрч байна..." : unlocked ? "Нээгдлээ..." : "Хаалга нээх"}
          </button>
        </form>
      ) : message ? (
        <div className="ld-form" role="status">
          <p className="ld-success">{message}</p>
          <Link to="/login" className="ld-submit" style={{ display: "grid", placeItems: "center", textDecoration: "none" }}>
            Нэвтрэх рүү буцах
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
              <label htmlFor="gk-first-name">Нэр</label>
              <input id="gk-first-name" name="first_name" required autoComplete="given-name" />
            </div>
            <div className="ld-field">
              <label htmlFor="gk-last-name">Овог</label>
              <input id="gk-last-name" name="last_name" required autoComplete="family-name" />
            </div>
          </div>
          <div className="ld-field">
            <label htmlFor="gk-reg-email">И-мэйл</label>
            <input id="gk-reg-email" name="email" type="email" required autoComplete="email" placeholder="name@memento.mn" />
          </div>
          <div className="ld-field">
            <label htmlFor="gk-phone">Утас</label>
            <input id="gk-phone" name="phone" type="tel" autoComplete="tel" />
          </div>
          <div className="ld-name-row">
            <div className="ld-field">
              <label htmlFor="gk-reg-password">Нууц үг</label>
              <div className="ld-field-password">
                <input
                  id="gk-reg-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  minLength={12}
                  required
                  autoComplete="new-password"
                  placeholder="••••••••••••"
                />
                <button
                  type="button"
                  className="ld-toggle-pw"
                  aria-label="Нууц үг харах"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOff size={18} strokeWidth={1.75} aria-hidden="true" /> : <Eye size={18} strokeWidth={1.75} aria-hidden="true" />}
                </button>
              </div>
            </div>
            <div className="ld-field">
              <label htmlFor="gk-password-confirm">Давтах</label>
              <input
                id="gk-password-confirm"
                name="password_confirm"
                type={showPassword ? "text" : "password"}
                minLength={12}
                required
                autoComplete="new-password"
              />
            </div>
          </div>

          {error ? <p role="alert" className="ld-error">{error}</p> : null}

          <button id="gk-submit" type="submit" className="ld-submit" disabled={busy}>
            {busy ? "Бүртгэж байна..." : "Бүртгүүлэх"}
          </button>
        </form>
      )}
    </LivingDoorLayout>
  );
}

export function LoginPage() {
  return <LivingDoorAuth forcedMode="login" />;
}

export function RegisterPage() {
  return <LivingDoorAuth forcedMode="register" />;
}
