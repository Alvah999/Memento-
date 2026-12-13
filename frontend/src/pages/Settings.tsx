import { FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { AccentSwitcher, AppearanceSwitcher } from "../appearance";
import { changePassword } from "../lib/auth";
import { decideRegistration, getOrganizationSettings, updateOrganizationSettings } from "../lib/data";
import {
  firstPasswordFailure,
  localizePasswordError,
  PASSWORD_MIN_LENGTH,
} from "../lib/passwordPolicy";
import { dataBackend } from "../lib/supabase/client";
import { formatYyMmDdTime } from "../lib/displayDate";
import {
  supabaseMfaPrepareGate,
  supabaseMfaStatus,
  supabaseMfaVerifyChallenge,
  supabaseMfaVerifyEnroll,
  type MfaGateNeed,
} from "../lib/supabase/mfa";
import { useT } from "../lib/i18n";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { MfaGateModal } from "../components/MfaGateModal";
import { MfaManagerPanel } from "../components/MfaManagerPanel";
import { PasswordRequirements } from "../components/PasswordRequirements";
import { PersonalNote } from "../components/PersonalNote";
import { catchError, useApp } from "../App";
import { Field } from "../ui";

export function SettingsPage() {
  const { me, toast, refresh } = useApp();
  const t = useT();
  const [org, setOrg] = useState<Record<string, string> | null>(null);
  const [orgReady, setOrgReady] = useState(false);
  const [orgError, setOrgError] = useState(false);
  const [orgRetry, setOrgRetry] = useState(0);
  const [orgBusy, setOrgBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [requests, setRequests] = useState<{ id: string; status: string; name: string; email: string }[]>([]);
  const [audit, setAudit] = useState<{ id: string; action: string; message: string; actor: string; created_at: string }[]>([]);
  const [backups, setBackups] = useState<{ id: string; created_at: string; path: string }[]>([]);
  const [decideGate, setDecideGate] = useState<Extract<MfaGateNeed, { kind: "enroll" | "challenge" }> | null>(null);
  const [decideCode, setDecideCode] = useState("");
  const [decideBusy, setDecideBusy] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const pendingDecideRef = useRef<null | (() => Promise<void>)>(null);
  const supabaseMode = dataBackend() === "supabase";
  const canAudit = Boolean(me?.permissions.audit);
  // MFA manager is available to every active role (session enrollment policy).
  const showMfaManager = Boolean(me && supabaseMode);

  function clearDecideGate() {
    pendingDecideRef.current = null;
    setDecideGate(null);
    setDecideCode("");
  }

  async function runRegistrationWithMfa(action: () => Promise<void>) {
    if (!supabaseMode) {
      await action();
      return;
    }
    setDecideBusy(true);
    try {
      const gate = await supabaseMfaPrepareGate();
      if (gate.kind === "ready") {
        await action();
        return;
      }
      pendingDecideRef.current = action;
      setDecideGate(gate);
      setDecideCode("");
    } catch (error) {
      catchError(error, toast);
    } finally {
      setDecideBusy(false);
    }
  }

  async function completeDecideMfa() {
    if (!decideGate || !pendingDecideRef.current) return;
    setDecideBusy(true);
    try {
      if (decideGate.kind === "enroll") {
        await supabaseMfaVerifyEnroll(decideGate.enroll.factorId, decideCode);
      } else {
        await supabaseMfaVerifyChallenge(decideCode);
      }
      const action = pendingDecideRef.current;
      clearDecideGate();
      await action();
      await supabaseMfaStatus();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setDecideBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setOrgReady(false);
    setOrgError(false);
    (async () => {
      try {
        const next = await getOrganizationSettings();
        if (!cancelled) setOrg(next);
      } catch {
        if (!cancelled) setOrgError(true);
      } finally {
        if (!cancelled) setOrgReady(true);
      }
    })();

    if (canAudit && !supabaseMode) {
      void Promise.all([
        api<{ results: typeof requests }>("/settings/registration-requests/"),
        api<{ results: typeof audit }>("/settings/audit-logs/"),
        api<{ results: typeof backups }>("/settings/backups/"),
      ]).then(([pending, logs, stored]) => {
        if (cancelled) return;
        setRequests(pending.results);
        setAudit(logs.results);
        setBackups(stored.results);
      }).catch((error) => {
        if (!cancelled) catchError(error, toast);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [me?.organization.id, canAudit, supabaseMode, toast, orgRetry]);

  async function saveOrg(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!me?.permissions.org_settings || !org || orgError || orgBusy) return;
    const form = new FormData(event.currentTarget);
    setOrgBusy(true);
    try {
      setOrg(await updateOrganizationSettings(Object.fromEntries(form.entries()) as Record<string, string>));
      toast(t("toast.saved"));
    } catch (error) {
      catchError(error, toast);
    } finally {
      setOrgBusy(false);
    }
  }

  async function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordBusy) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const next = String(form.get("password") || "");
    const confirm = String(form.get("password_confirm") || "");
    const failure = firstPasswordFailure(next);
    if (failure === "empty") {
      toast(t("auth.passwordRequired"), true);
      return;
    }
    if (failure === "length") {
      toast(t("auth.passwordTooShort"), true);
      return;
    }
    if (failure) {
      toast(t("auth.passwordPolicyFailed"), true);
      return;
    }
    if (next !== confirm) {
      toast(t("auth.passwordMismatch"), true);
      return;
    }
    setPasswordBusy(true);
    try {
      await changePassword(Object.fromEntries(form.entries()));
      setNewPassword("");
      setNewPasswordConfirm("");
      formElement.reset();
      toast(t("settings.passwordChanged"));
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      toast(localizePasswordError(raw, t) || t("auth.passwordPolicyFailed"), true);
    } finally {
      setPasswordBusy(false);
    }
  }

  if (!me) return null;
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("nav.configuration")}</h1>
      </div>
      <PersonalNote key={me.id} owner={me.id} />
      <div className="grid-2">
        <article className="card" style={{ display: "grid", gap: 16 }}>
          <h2>{t("settings.appearance")}</h2>
          <div>
            <p className="muted" style={{ marginBottom: 10 }}>{t("theme.colorMode")}</p>
            <AppearanceSwitcher size="comfortable" />
          </div>
          <div>
            <p className="muted" style={{ marginBottom: 10 }}>{t("theme.accent")}</p>
            <AccentSwitcher />
          </div>
          <div>
            <p className="muted" style={{ marginBottom: 10 }}>{t("theme.language")}</p>
            <LanguageSwitcher />
          </div>
          <p className="muted">{t("settings.colorModeHint")}</p>
        </article>
        {!orgReady ? <article className="card" role="status">{t("toast.loading")}</article> :
          orgError || !org ? <article className="card mementos-form-error" role="alert">
            {t("toast.error")} <button type="button" className="btn ghost" onClick={() => setOrgRetry((value) => value + 1)}>{t("settings.retry")}</button>
          </article> : <form className="card" onSubmit={saveOrg} style={{ display: "grid", gap: 8 }}>
          <h2>{t("settings.organization")}</h2>
          {!me.permissions.org_settings && <p className="muted">{t("settings.orgReadOnly")}</p>}
          <Field label={t("field.name")}>
            <input name="name" defaultValue={org.name} maxLength={200} required disabled={!me.permissions.org_settings || orgBusy} />
          </Field>
          <Field label={t("field.email")}>
            <input name="email" type="email" defaultValue={org.email} maxLength={254} disabled={!me.permissions.org_settings || orgBusy} />
          </Field>
          <Field label={t("field.phone")}>
            <input name="phone" defaultValue={org.phone} maxLength={80} disabled={!me.permissions.org_settings || orgBusy} />
          </Field>
          <Field label={t("field.address")}>
            <input name="address" defaultValue={org.address} maxLength={1000} disabled={!me.permissions.org_settings || orgBusy} />
          </Field>
          {me.permissions.org_settings && (
            <button className="btn" type="submit" disabled={orgBusy}>
              {t("action.save")}
            </button>
          )}
        </form>}
        <form className="card" onSubmit={password} style={{ display: "grid", gap: 8 }}>
          <h2>{t("settings.passwordTitle")}</h2>
          <Field label={t("settings.passwordCurrent")}>
            <input name="current_password" type="password" required autoComplete="current-password" />
          </Field>
          <Field label={t("settings.passwordNew")}>
            <input
              name="password"
              type="password"
              minLength={PASSWORD_MIN_LENGTH}
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </Field>
          <Field label={t("settings.passwordConfirm")}>
            <input
              name="password_confirm"
              type="password"
              minLength={PASSWORD_MIN_LENGTH}
              required
              autoComplete="new-password"
              value={newPasswordConfirm}
              onChange={(event) => setNewPasswordConfirm(event.target.value)}
            />
          </Field>
          <PasswordRequirements password={newPassword} confirm={newPasswordConfirm} />
          <button className="btn" type="submit" disabled={passwordBusy}>
            {t("settings.passwordChange")}
          </button>
        </form>
      </div>
      {supabaseMode && me.permissions.audit && <article className="card">
        <Link to="/admin/requests">{t("admin.nav.requests")}</Link>
      </article>}
      {showMfaManager && (
        <article className="card" style={{ marginTop: 16 }}>
          <MfaManagerPanel
            toast={toast}
            labels={{
              title: t("admin.mfaManagerTitle"),
              refresh: t("admin.mfaRefresh"),
              enroll: t("admin.mfaEnroll"),
              verify: t("admin.mfaVerify"),
              cancel: t("admin.cancel"),
              recovery: t("admin.mfaRecovery"),
              recoveryConfirm: t("admin.mfaRecoveryConfirm"),
              recoveryHint: t("admin.mfaRecoveryHint"),
            }}
          />
        </article>
      )}
      {me.permissions.audit && !supabaseMode && (
        <>
          <article className="card">
            <div className="page-head">
              <h2>Бүртгэлийн хүсэлт</h2>
              {!supabaseMode && (
                <button
                  className="btn ghost"
                  onClick={async () => {
                    try {
                      await api("/settings/backups/", { method: "POST", body: {} });
                      toast("Нөөцлөлт үүслээ.");
                      setBackups((await api<{ results: typeof backups }>("/settings/backups/")).results);
                    } catch (error) {
                      catchError(error, toast);
                    }
                  }}
                >
                  Нөөцлөх
                </button>
              )}
            </div>
            {requests.filter((row) => row.status === "pending").length === 0 && (
              <p className="muted">Хүлээгдэж буй хүсэлт алга.</p>
            )}
            {decideGate && (
              <MfaGateModal
                gate={decideGate}
                code={decideCode}
                busy={decideBusy}
                title={t("admin.mfaPrompt")}
                enrollHint={t("admin.mfaEnrollHint")}
                challengeHint={t("admin.mfaChallengeHint")}
                codeLabel={t("admin.mfaCode")}
                confirmLabel={t("admin.confirm")}
                cancelLabel={t("admin.cancel")}
                onCodeChange={setDecideCode}
                onConfirm={() => void completeDecideMfa()}
                onCancel={clearDecideGate}
              />
            )}
            {requests
              .filter((row) => row.status === "pending")
              .map((row) => (
                <p key={row.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  <span>
                    {row.name} · {row.email}
                  </span>
                  <button
                    className="btn"
                    type="button"
                    disabled={decideBusy}
                    onClick={() =>
                      void runRegistrationWithMfa(async () => {
                        await decideRegistration(row.id, "approve", { role: "employee" });
                        toast("Ажилтан эрхээр зөвшөөрлөө.");
                        refresh();
                        setRequests((prev) => prev.filter((item) => item.id !== row.id));
                      })
                    }
                  >
                    Ажилтан
                  </button>
                  <button
                    className="btn ghost"
                    type="button"
                    disabled={decideBusy}
                    onClick={() =>
                      void runRegistrationWithMfa(async () => {
                        await decideRegistration(row.id, "reject", { reason: "Одоогоор баг дүүрсэн." });
                        setRequests((prev) => prev.filter((item) => item.id !== row.id));
                      })
                    }
                  >
                    Татгалзах
                  </button>
                </p>
              ))}
            {!supabaseMode && (
              <>
                <h3>Нөөц</h3>
                {backups.map((row) => (
                  <p key={row.id} className="muted">
                    {formatYyMmDdTime(row.created_at)} · {row.path}
                  </p>
                ))}
              </>
            )}
          </article>
          {!supabaseMode && (
            <article className="card table-wrap">
              <h2>Аудит</h2>
              <table>
                <tbody>
                  {audit.map((row) => (
                    <tr key={row.id}>
                      <td>{formatYyMmDdTime(row.created_at)}</td>
                      <td>{row.actor}</td>
                      <td>{row.action}</td>
                      <td>{row.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          )}
        </>
      )}
    </div>
  );
}
