import { FormEvent, useCallback, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GatekeeperAuthLayout } from "../auth/gatekeeper/GatekeeperAuthLayout";
import { extractFirstName, GatekeeperApi } from "../auth/gatekeeper/runGatekeeper";
import { registerAccount, signIn } from "../lib/auth";
import { useApp } from "../App";

const demos = [
  ["admin@memento.mn", "Super Admin"],
  ["ceo@memento.mn", "CEO"],
  ["manager@memento.mn", "Менежер"],
  ["nomin@memento.mn", "Ажилтан"],
  ["client@memento.mn", "Харилцагч"],
];

export function LoginPage() {
  const { refresh } = useApp();
  const navigate = useNavigate();
  const apiRef = useRef<GatekeeperApi | null>(null);
  const [email, setEmail] = useState("manager@memento.mn");
  const [password, setPassword] = useState("MementoDemo12");
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const onReady = useCallback((api: GatekeeperApi) => {
    apiRef.current = api;
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    apiRef.current?.showLoading();
    try {
      const me = await signIn(email, password);
      await refresh();
      await apiRef.current?.playWelcome(extractFirstName(email));
      navigate(me.permissions.client ? "/portal" : "/");
    } catch (err) {
      apiRef.current?.showError();
      setError(err instanceof Error ? err.message : "Нэвтэрч чадсангүй.");
    }
  }

  return (
    <GatekeeperAuthLayout title="Тавтай морил." onReady={onReady}>
      <nav className="gk-mode-tabs" aria-label="Auth">
        <Link to="/login" className="is-active">Нэвтрэх</Link>
        <Link to="/register">Бүртгүүлэх</Link>
      </nav>

      <form id="login-form" className="gk-form" onSubmit={submit} noValidate>
        <div className="gk-field">
          <label htmlFor="gk-email">И-мэйл</label>
          <input
            id="gk-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@memento.mn"
            autoComplete="email"
            required
          />
        </div>

        <div className="gk-field">
          <label htmlFor="gk-password">Нууц үг</label>
          <div className="gk-field-password">
            <input
              id="gk-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              required
            />
            <button
              id="gk-toggle-password"
              type="button"
              className="gk-toggle-pw"
              aria-label="Нууц үг харах"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
            >
              <span data-eye-icon>{showPassword ? "visibility_off" : "visibility"}</span>
            </button>
          </div>
        </div>

        {error ? <p id="auth-error" role="alert" className="gk-error">{error}</p> : null}

        <div>
          <button id="gk-submit" type="submit" className="gk-submit">
            Нэвтрэх
          </button>
        </div>

        <div className="gk-demos">
          {demos.map(([mail, label]) => (
            <button
              key={mail}
              type="button"
              onClick={() => {
                setEmail(mail);
                setPassword("MementoDemo12");
              }}
            >
              {label}
              <small>{mail}</small>
            </button>
          ))}
        </div>

        <div className="gk-links">
          <Link to="/register">Шинэ бүртгэл</Link>
        </div>
      </form>
    </GatekeeperAuthLayout>
  );
}

export function RegisterPage() {
  const apiRef = useRef<GatekeeperApi | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const onReady = useCallback((api: GatekeeperApi) => {
    apiRef.current = api;
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setMessage("");
    apiRef.current?.showLoading();
    try {
      const result = await registerAccount({
        first_name: String(form.get("first_name") || ""),
        last_name: String(form.get("last_name") || ""),
        email: String(form.get("email") || ""),
        phone: String(form.get("phone") || ""),
        password: String(form.get("password") || ""),
        password_confirm: String(form.get("password_confirm") || ""),
      });
      apiRef.current?.resetIdle();
      setMessage(result.message);
    } catch (err) {
      apiRef.current?.showError();
      setError(err instanceof Error ? err.message : "Бүртгэж чадсангүй.");
    }
  }

  return (
    <GatekeeperAuthLayout title="Бүртгүүлэх." onReady={onReady}>
      <nav className="gk-mode-tabs" aria-label="Auth">
        <Link to="/login">Нэвтрэх</Link>
        <Link to="/register" className="is-active">Бүртгүүлэх</Link>
      </nav>

      <form id="register-form" className="gk-form" onSubmit={submit} noValidate>
        <div className="gk-field" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div>
            <label htmlFor="gk-first-name">Нэр</label>
            <input id="gk-first-name" name="first_name" required autoComplete="given-name" />
          </div>
          <div>
            <label htmlFor="gk-last-name">Овог</label>
            <input id="gk-last-name" name="last_name" required autoComplete="family-name" />
          </div>
        </div>
        <div className="gk-field">
          <label htmlFor="gk-email">И-мэйл</label>
          <input id="gk-email" name="email" type="email" required autoComplete="email" placeholder="name@memento.mn" />
        </div>
        <div className="gk-field">
          <label htmlFor="gk-phone">Утас</label>
          <input id="gk-phone" name="phone" type="tel" autoComplete="tel" />
        </div>
        <div className="gk-field">
          <label htmlFor="gk-password">Нууц үг</label>
          <div className="gk-field-password">
            <input
              id="gk-password"
              name="password"
              type={showPassword ? "text" : "password"}
              minLength={12}
              required
              autoComplete="new-password"
              placeholder="••••••••••••"
            />
            <button
              id="gk-toggle-password"
              type="button"
              className="gk-toggle-pw"
              aria-label="Нууц үг харах"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
            >
              <span data-eye-icon>{showPassword ? "visibility_off" : "visibility"}</span>
            </button>
          </div>
        </div>
        <div className="gk-field">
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

        {error ? <p role="alert" className="gk-error">{error}</p> : null}
        {message ? <p className="gk-success">{message}</p> : null}

        <div>
          <button id="gk-submit" type="submit" className="gk-submit">
            Илгээх
          </button>
        </div>

        <div className="gk-links">
          <Link to="/login">Нэвтрэх рүү буцах</Link>
        </div>
      </form>
    </GatekeeperAuthLayout>
  );
}
