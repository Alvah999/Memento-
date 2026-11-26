import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { registerAccount, signIn } from "../lib/auth";
import { useApp } from "../App";
import { GatekeeperApi, GatekeeperShell, PasswordField } from "../gatekeeper/GatekeeperShell";

const demos = [
  ["admin@memento.mn", "Super Admin"],
  ["ceo@memento.mn", "CEO"],
  ["manager@memento.mn", "Менежер"],
  ["nomin@memento.mn", "Ажилтан"],
  ["client@memento.mn", "Харилцагч"],
] as const;

const DEMO_PASSWORD = "MementoDemo12";

export function LoginPage() {
  const { refresh } = useApp();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  return (
    <GatekeeperShell
      title="Тавтай морил."
      aux={(api) => (
        <>
          <p className="gk-hint">Demo нууц үг: {DEMO_PASSWORD}</p>
          <div className="gk-demos">
            {demos.map(([mail, label]) => (
              <button
                key={mail}
                type="button"
                disabled={api.loading}
                onClick={() => {
                  setEmail(mail);
                  setPassword(DEMO_PASSWORD);
                  api.clearError();
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <Link className="gk-link" to="/register">
            Бүртгүүлэх
          </Link>
        </>
      )}
    >
      {(api) => (
        <LoginForm
          api={api}
          email={email}
          setEmail={setEmail}
          password={password}
          setPassword={setPassword}
          onSuccess={async (me) => {
            await api.runWelcome(me.first_name || me.name?.split(" ")[0] || "");
            navigate(me.permissions.client ? "/portal" : "/");
          }}
          refresh={refresh}
        />
      )}
    </GatekeeperShell>
  );
}

function LoginForm(props: {
  api: GatekeeperApi;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  refresh: () => Promise<void>;
  onSuccess: (me: Awaited<ReturnType<typeof signIn>>) => Promise<void>;
}) {
  const { api } = props;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const email = props.email.trim();
    const password = props.password;
    if (!email || !password) {
      api.showError("И-мэйл болон нууц үгээ оруулна уу.");
      return;
    }
    api.clearError();
    api.beginLoading();
    try {
      const me = await signIn(email, password);
      await props.refresh();
      await props.onSuccess(me);
    } catch (err) {
      api.showError(err instanceof Error ? err.message : "Нэвтэрч чадсангүй.");
    }
  }

  return (
    <form className="gk-form" onSubmit={submit}>
      <div>
        <label htmlFor="gk-email">И-мэйл</label>
        <input
          id="gk-email"
          type="email"
          value={props.email}
          onChange={(e) => props.setEmail(e.target.value)}
          onFocus={() => api.setInteractionMode("email")}
          onBlur={() => api.setInteractionMode("idle")}
          autoComplete="email"
          placeholder="name@memento.mn"
          required
          disabled={api.loading}
        />
      </div>

      <PasswordField
        id="gk-password"
        label="Нууц үг"
        value={props.password}
        onChange={props.setPassword}
        passwordVisible={api.passwordVisible}
        setPasswordVisible={(v) => {
          api.setPasswordVisible(v);
          api.setInteractionMode(v ? "visible" : "password");
        }}
        onFocusMode={() => api.setInteractionMode(api.passwordVisible ? "visible" : "password")}
        onBlurMode={() => api.setInteractionMode("idle")}
        autoComplete="current-password"
        required
        disabled={api.loading}
      />

      {api.error ? (
        <p className="gk-error is-visible" role="alert">
          {api.error}
        </p>
      ) : null}

      <div>
        <button
          className="gk-submit"
          type="submit"
          disabled={api.loading}
          onMouseEnter={() => api.setInteractionMode("hover")}
          onMouseLeave={() => api.setInteractionMode("idle")}
          onFocus={() => api.setInteractionMode("hover")}
          onBlur={() => api.setInteractionMode("idle")}
        >
          Нэвтрэх
        </button>
      </div>
    </form>
  );
}

export function RegisterPage() {
  return (
    <GatekeeperShell
      title="Хүсэлт илгээнэ."
      variant="register"
      aux={
        <Link className="gk-link" to="/login">
          Буцах
        </Link>
      }
    >
      {(api) => <RegisterForm api={api} />}
    </GatekeeperShell>
  );
}

function RegisterForm({ api }: { api: GatekeeperApi }) {
  const [message, setMessage] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !password || !passwordConfirm) {
      api.showError("Шаардлагатай талбаруудыг бөглөнө үү.");
      return;
    }
    if (password.length < 12) {
      api.showError("Нууц үг хамгийн багадаа 12 тэмдэгт байна.");
      return;
    }
    if (password !== passwordConfirm) {
      api.showError("Нууц үг таарахгүй байна.");
      return;
    }
    api.clearError();
    setMessage("");
    api.beginLoading();
    try {
      const result = await registerAccount({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim(),
        phone,
        password,
        password_confirm: passwordConfirm,
      });
      setMessage(result.message);
      api.endLoading("idle");
    } catch (err) {
      api.showError(err instanceof Error ? err.message : "Бүртгэж чадсангүй.");
    }
  }

  return (
    <form className="gk-form is-register" onSubmit={submit}>
      <div className="gk-name-row">
        <div>
          <label htmlFor="gk-first">Нэр</label>
          <input
            id="gk-first"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            onFocus={() => api.setInteractionMode("email")}
            onBlur={() => api.setInteractionMode("idle")}
            required
            disabled={api.loading}
          />
        </div>
        <div>
          <label htmlFor="gk-last">Овог</label>
          <input
            id="gk-last"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            onFocus={() => api.setInteractionMode("email")}
            onBlur={() => api.setInteractionMode("idle")}
            required
            disabled={api.loading}
          />
        </div>
      </div>
      <div>
        <label htmlFor="gk-reg-email">Имэйл</label>
        <input
          id="gk-reg-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onFocus={() => api.setInteractionMode("email")}
          onBlur={() => api.setInteractionMode("idle")}
          required
          disabled={api.loading}
        />
      </div>
      <div>
        <label htmlFor="gk-phone">Утас</label>
        <input
          id="gk-phone"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          onFocus={() => api.setInteractionMode("email")}
          onBlur={() => api.setInteractionMode("idle")}
          disabled={api.loading}
        />
      </div>
      <PasswordField
        id="gk-reg-password"
        label="Нууц үг"
        value={password}
        onChange={setPassword}
        passwordVisible={api.passwordVisible}
        setPasswordVisible={(v) => {
          api.setPasswordVisible(v);
          api.setInteractionMode(v ? "visible" : "password");
        }}
        onFocusMode={() => api.setInteractionMode(api.passwordVisible ? "visible" : "password")}
        onBlurMode={() => api.setInteractionMode("idle")}
        autoComplete="new-password"
        minLength={12}
        required
        disabled={api.loading}
      />
      <div>
        <label htmlFor="gk-reg-password2">Давтах</label>
        <input
          id="gk-reg-password2"
          type={api.passwordVisible ? "text" : "password"}
          value={passwordConfirm}
          onChange={(e) => setPasswordConfirm(e.target.value)}
          onFocus={() => api.setInteractionMode(api.passwordVisible ? "visible" : "password")}
          onBlur={() => api.setInteractionMode("idle")}
          autoComplete="new-password"
          minLength={12}
          required
          disabled={api.loading}
        />
      </div>

      {api.error ? (
        <p className="gk-error is-visible" role="alert">
          {api.error}
        </p>
      ) : null}
      {message ? <div className="gk-success">{message}</div> : null}

      <button
        className="gk-submit"
        type="submit"
        disabled={api.loading}
        onMouseEnter={() => api.setInteractionMode("hover")}
        onMouseLeave={() => api.setInteractionMode("idle")}
      >
        Илгээх
      </button>
    </form>
  );
}
