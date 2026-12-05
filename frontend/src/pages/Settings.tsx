import { FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { AccentSwitcher, AppearanceSwitcher } from "../appearance";
import { changePassword } from "../lib/auth";
import { decideRegistration, getOrganizationSettings, updateOrganizationSettings } from "../lib/data";
import { dataBackend, getSupabase } from "../lib/supabase/client";
import {
  supabaseMfaCancelEnroll,
  supabaseMfaPrepareGate,
  supabaseMfaStartEnroll,
  supabaseMfaStatus,
  supabaseMfaVerifyChallenge,
  supabaseMfaVerifyEnroll,
  type MfaGateNeed,
  type MfaStatus,
} from "../lib/supabase/mfa";
import { mn } from "../lib/mn";
import { useT } from "../lib/i18n";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { MfaGateModal } from "../components/MfaGateModal";
import { MfaQr } from "../components/MfaQr";
import { catchError, useApp } from "../App";
import { Field } from "../ui";

export function SettingsPage() {
  const { me, toast, refresh } = useApp();
  const t = useT();
  const [org, setOrg] = useState<Record<string, string> | null>(null);
  const [orgReady, setOrgReady] = useState(false);
  const [requests, setRequests] = useState<{ id: string; status: string; name: string; email: string }[]>([]);
  const [audit, setAudit] = useState<{ id: string; action: string; message: string; actor: string; created_at: string }[]>([]);
  const [backups, setBackups] = useState<{ id: string; created_at: string; path: string }[]>([]);
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [mfaEnroll, setMfaEnroll] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [decideGate, setDecideGate] = useState<Extract<MfaGateNeed, { kind: "enroll" | "challenge" }> | null>(null);
  const [decideCode, setDecideCode] = useState("");
  const [decideBusy, setDecideBusy] = useState(false);
  const pendingDecideRef = useRef<null | (() => Promise<void>)>(null);
  const supabaseMode = dataBackend() === "supabase";
  const privileged = Boolean(me && (me.role === "super_admin" || me.role === "ceo"));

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
      setMfa(await supabaseMfaStatus());
    } catch (error) {
      catchError(error, toast);
    } finally {
      setDecideBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const next = await getOrganizationSettings();
        if (!cancelled) setOrg(next);
      } catch (error) {
        if (supabaseMode && me?.organization) {
          // Fallback so MFA / password still render when org row is unavailable.
          if (!cancelled) {
            setOrg({
              id: me.organization.id,
              name: me.organization.name,
              email: "",
              phone: "",
              address: "",
              timezone: me.organization.timezone,
              currency: me.organization.currency,
            });
          }
        } else if (!cancelled) {
          catchError(error, toast);
        }
      } finally {
        if (!cancelled) setOrgReady(true);
      }
    })();

    if (me?.permissions.audit) {
      if (supabaseMode) {
        void (async () => {
          try {
            // Prefer SECURITY DEFINER board RPC so pending applicants are visible
            // even when profiles RLS blocks nested PostgREST embeds.
            const { data: board, error: boardError } = await getSupabase().rpc("rpc_admin_control_board");
            if (!boardError && board) {
              const pending = ((board as { pending_registrations?: { id: string; status: string; name?: string; email?: string }[] })
                .pending_registrations || []).map((row) => ({
                id: row.id,
                status: row.status || "pending",
                name: (row.name || "").trim() || "—",
                email: row.email || "",
              }));
              if (!cancelled) setRequests(pending);
              return;
            }
            const { data, error } = await getSupabase()
              .from("registration_requests")
              .select("id, status, profiles(first_name, last_name, email)")
              .eq("status", "pending");
            if (error) throw error;
            if (cancelled) return;
            setRequests(
              ((data || []) as {
                id: string;
                status: string;
                profiles?: { first_name?: string; last_name?: string; email?: string } | null;
              }[]).map((row) => ({
                id: row.id,
                status: row.status,
                name: `${row.profiles?.first_name || ""} ${row.profiles?.last_name || ""}`.trim() || "—",
                email: row.profiles?.email || "",
              })),
            );
          } catch (error) {
            if (!cancelled) catchError(error, toast);
          }
        })();
      } else {
        api<{ results: typeof requests }>("/settings/registration-requests/").then((data) => setRequests(data.results));
        api<{ results: typeof audit }>("/settings/audit-logs/").then((data) => setAudit(data.results));
        api<{ results: typeof backups }>("/settings/backups/").then((data) => setBackups(data.results));
      }
    }
    if (supabaseMode && privileged) {
      supabaseMfaStatus()
        .then((status) => {
          if (!cancelled) setMfa(status);
        })
        .catch((error) => catchError(error, toast));
    }
    return () => {
      cancelled = true;
    };
  }, [me, privileged, supabaseMode, toast]);

  async function saveOrg(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      setOrg(await updateOrganizationSettings(Object.fromEntries(form.entries()) as Record<string, string>));
      toast("Байгууллага шинэчлэгдлээ.");
    } catch (error) {
      catchError(error, toast);
    }
  }

  async function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await changePassword(Object.fromEntries(form.entries()));
      toast("Нууц үг солигдлоо.");
    } catch (error) {
      catchError(error, toast);
    }
  }

  if (!me || !orgReady || !org) return <div className="page" role="status">{t("toast.loading")}</div>;
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("settings.title")}</h1>
      </div>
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
        <form className="card" onSubmit={saveOrg} style={{ display: "grid", gap: 8 }}>
          <h2>{t("settings.organization")}</h2>
          {!me.permissions.org_settings && <p className="muted">{t("settings.orgReadOnly")}</p>}
          <Field label={t("field.name")}>
            <input name="name" defaultValue={org.name} disabled={!me.permissions.org_settings} />
          </Field>
          <Field label={t("field.email")}>
            <input name="email" defaultValue={org.email} disabled={!me.permissions.org_settings} />
          </Field>
          <Field label={t("field.phone")}>
            <input name="phone" defaultValue={org.phone} disabled={!me.permissions.org_settings} />
          </Field>
          <Field label={t("field.address")}>
            <input name="address" defaultValue={org.address} disabled={!me.permissions.org_settings} />
          </Field>
          {me.permissions.org_settings && (
            <button className="btn" type="submit">
              {t("action.save")}
            </button>
          )}
        </form>
        <form className="card" onSubmit={password} style={{ display: "grid", gap: 8 }}>
          <h2>Нууц үг</h2>
          <Field label="Одоогийн">
            <input name="current_password" type="password" required />
          </Field>
          <Field label="Шинэ">
            <input name="password" type="password" minLength={12} required />
          </Field>
          <Field label="Давтах">
            <input name="password_confirm" type="password" minLength={12} required />
          </Field>
          <button className="btn" type="submit">
            Солих
          </button>
        </form>
      </div>
      {supabaseMode && privileged && (
        <article className="card" style={{ display: "grid", gap: 8, marginTop: 16 }}>
          <h2>MFA</h2>
          <p className="muted">
            {mfa?.enrolled
              ? mfa.aal === "aal2"
                ? "Баталгаажсан (aal2)"
                : "Бүртгэлтэй — session aal1 (код оруулна уу)"
              : "Бүртгээгүй"}
          </p>
          {!mfa?.enrolled && !mfaEnroll && (
            <button
              className="btn"
              type="button"
              onClick={async () => {
                try {
                  setMfaEnroll(await supabaseMfaStartEnroll());
                } catch (error) {
                  catchError(error, toast);
                }
              }}
            >
              Бүртгэх
            </button>
          )}
          {mfa?.enrolled && mfa.aal !== "aal2" && !mfaEnroll && (
            <Field label="Код">
              <div style={{ display: "flex", gap: 8 }}>
                <input value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} inputMode="numeric" />
                <button
                  className="btn"
                  type="button"
                  disabled={mfaCode.trim().length < 6}
                  onClick={async () => {
                    try {
                      setMfa(await supabaseMfaVerifyChallenge(mfaCode));
                      setMfaCode("");
                      toast("MFA баталгаажлаа.");
                    } catch (error) {
                      catchError(error, toast);
                    }
                  }}
                >
                  Баталгаажуулах
                </button>
              </div>
            </Field>
          )}
          {mfaEnroll && (
            <>
              <p className="muted">QR эсвэл нууц код</p>
              <MfaQr qr={mfaEnroll.qr} className="sa-mfa-qr" />
              <code className="muted">{mfaEnroll.secret}</code>
              <Field label="Код">
                <input
                  value={mfaCode}
                  onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 8))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
              </Field>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn"
                  type="button"
                  disabled={mfaCode.trim().length < 6}
                  onClick={async () => {
                    try {
                      await supabaseMfaVerifyEnroll(mfaEnroll.factorId, mfaCode);
                      toast("MFA баталгаажлаа.");
                      setMfaEnroll(null);
                      setMfaCode("");
                      setMfa(await supabaseMfaStatus());
                    } catch (error) {
                      catchError(error, toast);
                    }
                  }}
                >
                  Баталгаажуулах
                </button>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={async () => {
                    try {
                      await supabaseMfaCancelEnroll();
                      setMfaEnroll(null);
                      setMfaCode("");
                      toast("MFA бүртгэлийг цуцаллаа. Дахин оролдоно уу.");
                    } catch (error) {
                      catchError(error, toast);
                    }
                  }}
                >
                  {mn.action.cancel}
                </button>
              </div>
            </>
          )}
        </article>
      )}
      {me.permissions.audit && (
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
                    {row.created_at.slice(0, 16)} · {row.path}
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
                      <td>{row.created_at.slice(0, 16).replace("T", " ")}</td>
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
