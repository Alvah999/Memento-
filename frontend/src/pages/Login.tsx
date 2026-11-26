import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { registerAccount, signIn } from "../lib/auth";
import { mn } from "../lib/mn";
import { useApp } from "../App";
import { Field } from "../ui";

const demos = [
  ["admin@memento.mn", "Супер админ"],
  ["ceo@memento.mn", "Гүйцэтгэх захирал"],
  ["manager@memento.mn", "Менежер"],
  ["nomin@memento.mn", "Ажилтан"],
  ["client@memento.mn", "Харилцагч"],
] as const;

export function LoginPage() {
  const { refresh } = useApp();
  const navigate = useNavigate();
  const [email, setEmail] = useState("manager@memento.mn");
  const [password, setPassword] = useState("MementoDemo12");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [gateOpen, setGateOpen] = useState(false);
  const [picked, setPicked] = useState("manager@memento.mn");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    setGateOpen(true);
    try {
      const me = await signIn(email, password);
      await refresh();
      navigate(me.permissions.client ? "/portal" : "/");
    } catch (err) {
      setGateOpen(false);
      setError(err instanceof Error ? err.message : "Нэвтэрч чадсангүй.");
    } finally {
      setBusy(false);
    }
  }

  function pickDemo(mail: string) {
    setPicked(mail);
    setEmail(mail);
    setPassword("MementoDemo12");
    setError("");
  }

  return (
    <div className={`auth${gateOpen ? " gate-open" : ""}`}>
      <section className="auth-hero" aria-hidden="true">
        <div className="mark">
          <i>M</i> MEMENTO
        </div>
        <div className="brand-lockup">
          <div className="product">
            MEMENTO<span>OS</span>
          </div>
        </div>
        <div className="gate-bars" />
      </section>
      <section className="auth-panel">
        <form className="panel" onSubmit={submit} aria-label={mn.action.login} aria-busy={busy}>
          <h2>{mn.action.login}</h2>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          <Field label={mn.field.email}>
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              required
              autoComplete="username"
            />
          </Field>
          <Field label={mn.field.password}>
            <input
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              required
              autoComplete="current-password"
            />
          </Field>
          <button className="btn copper" type="submit" disabled={busy}>
            {busy ? mn.toast.loading : mn.action.login}
          </button>
          <div className="demo-grid" role="group" aria-label="Эрх">
            {demos.map(([mail, label]) => (
              <button
                key={mail}
                type="button"
                className={picked === mail ? "is-picked" : undefined}
                aria-pressed={picked === mail}
                onClick={() => pickDemo(mail)}
              >
                {label}
              </button>
            ))}
          </div>
          <Link to="/register">{mn.action.register}</Link>
        </form>
      </section>
    </div>
  );
}

export function RegisterPage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Бүртгэж чадсангүй.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth-hero" aria-hidden="true">
        <div className="mark">
          <i>M</i> MEMENTO
        </div>
        <div className="brand-lockup">
          <div className="product">
            MEMENTO<span>OS</span>
          </div>
        </div>
        <div className="gate-bars" />
      </section>
      <section className="auth-panel">
        <form className="panel" onSubmit={submit} aria-label={mn.action.register} aria-busy={busy}>
          <h2>{mn.action.register}</h2>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {message && (
            <div className="card" role="status">
              {message}
            </div>
          )}
          <Field label={mn.field.firstName}>
            <input name="first_name" required autoComplete="given-name" />
          </Field>
          <Field label={mn.field.lastName}>
            <input name="last_name" required autoComplete="family-name" />
          </Field>
          <Field label={mn.field.email}>
            <input name="email" type="email" required autoComplete="email" />
          </Field>
          <Field label={mn.field.phone}>
            <input name="phone" autoComplete="tel" />
          </Field>
          <Field label={mn.field.password}>
            <input name="password" type="password" minLength={12} required autoComplete="new-password" />
          </Field>
          <Field label={mn.field.passwordAgain}>
            <input name="password_confirm" type="password" minLength={12} required autoComplete="new-password" />
          </Field>
          <button className="btn" type="submit" disabled={busy}>
            {busy ? mn.toast.loading : mn.action.send}
          </button>
          <Link to="/login">{mn.action.back}</Link>
        </form>
      </section>
    </div>
  );
}
