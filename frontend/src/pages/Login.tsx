import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ensureCsrf } from "../api";
import { useApp } from "../App";
import { Field } from "../ui";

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
  const [email, setEmail] = useState("manager@memento.mn");
  const [password, setPassword] = useState("MementoDemo12");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await ensureCsrf();
      const me = await api<{ permissions: { client: boolean } }>("/auth/login/", { method: "POST", body: { email, password } });
      await refresh();
      navigate(me.permissions.client ? "/portal" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Нэвтэрч чадсангүй.");
    }
  }

  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="mark"><i>M</i> MEMENTO VIVERE</div>
        <div className="brand-lockup">
          <div className="product">MEMENTO<span>OS</span></div>
          <h1>Ажлаа нэг дор.</h1>
          <p>Брэнд, төсөл, ажил, материал, хяналт, санхүү — creative agency workspace.</p>
        </div>
        <p className="muted">Demo нууц үг: MementoDemo12</p>
      </section>
      <section className="auth-panel">
        <form className="panel" onSubmit={submit}>
          <h2>Нэвтрэх</h2>
          <p className="muted">Имэйл, нууц үгээр нэвтэрнэ. Pending бүртгэл өгөгдөл харахгүй.</p>
          {error && <div className="error">{error}</div>}
          <Field label="Имэйл"><input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required /></Field>
          <Field label="Нууц үг"><input value={password} onChange={(event) => setPassword(event.target.value)} type="password" required /></Field>
          <button className="btn copper" type="submit">Нэвтрэх</button>
          <div className="demo-grid">
            {demos.map(([mail, label]) => (
              <button key={mail} type="button" onClick={() => { setEmail(mail); setPassword("MementoDemo12"); }}>
                {label}
                <small>{mail}</small>
              </button>
            ))}
          </div>
          <Link to="/register">Бүртгүүлэх</Link>
        </form>
      </section>
    </div>
  );
}

export function RegisterPage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    try {
      await ensureCsrf();
      const result = await api<{ message: string }>("/auth/register/", {
        method: "POST",
        body: {
          first_name: form.get("first_name"),
          last_name: form.get("last_name"),
          email: form.get("email"),
          phone: form.get("phone"),
          password: form.get("password"),
          password_confirm: form.get("password_confirm"),
        },
      });
      setMessage(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Бүртгэж чадсангүй.");
    }
  }

  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="mark"><i>M</i> MEMENTO OS</div>
        <h1>Хүсэлт илгээнэ.</h1>
        <p>Super Admin байгууллага, эрхийг оноосны дараа нэвтэрнэ.</p>
      </section>
      <section className="auth-panel">
        <form className="panel" onSubmit={submit}>
          <h2>Бүртгүүлэх</h2>
          {error && <div className="error">{error}</div>}
          {message && <div className="card">{message}</div>}
          <Field label="Нэр"><input name="first_name" required /></Field>
          <Field label="Овог"><input name="last_name" required /></Field>
          <Field label="Имэйл"><input name="email" type="email" required /></Field>
          <Field label="Утас"><input name="phone" /></Field>
          <Field label="Нууц үг"><input name="password" type="password" minLength={12} required /></Field>
          <Field label="Давтах"><input name="password_confirm" type="password" minLength={12} required /></Field>
          <button className="btn" type="submit">Илгээх</button>
          <Link to="/login">Буцах</Link>
        </form>
      </section>
    </div>
  );
}
