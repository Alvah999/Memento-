import { FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { ACCENT_PALETTES, THEME_PREVIEWS, useAppearance } from "../appearance";
import type { AccentColorId, ThemePreviewId } from "../lib/designTokens";
import { changePassword } from "../lib/auth";
import { decideRegistration, getOrganizationSettings, updateOrganizationSettings } from "../lib/data";
import { dataBackend, getSupabase } from "../lib/supabase/client";
import {
  supabaseMfaCancelEnroll,
  supabaseMfaStartEnroll,
  supabaseMfaStatus,
  supabaseMfaVerifyEnroll,
  type MfaStatus,
} from "../lib/supabase/mfa";
import { mn } from "../lib/mn";
import { useT } from "../lib/i18n";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { catchError, useApp } from "../App";
import { Field } from "../ui";

export function SettingsPage() {
  const { me, toast, refresh } = useApp();
  const t = useT();
  const { theme, setTheme, accentId, setAccentId } = useAppearance();
  const [org, setOrg] = useState<Record<string, string> | null>(null);
  const [orgReady, setOrgReady] = useState(false);
  const [requests, setRequests] = useState<{ id: string; status: string; name: string; email: string }[]>([]);
  const [audit, setAudit] = useState<{ id: string; action: string; message: string; actor: string; created_at: string }[]>([]);
  const [backups, setBackups] = useState<{ id: string; created_at: string; path: string }[]>([]);
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [mfaEnroll, setMfaEnroll] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const supabaseMode = dataBackend() === "supabase";
  const privileged = Boolean(me && (me.role === "super_admin" || me.role === "ceo"));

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

  if (!me || !orgReady || !org) return <div className="page" role="status">Ачаалж байна…</div>;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Тохиргоо</h1>
      </div>
      <div className="grid-2">
        <article className="card" style={{ display: "grid", gap: 16 }}>
          <h2>Харагдах байдал</h2>
          <div>
            <p className="muted" style={{ marginBottom: 10 }}>Загвар</p>
            <div className="mementos-theme-grid" role="listbox" aria-label="Дэлгэцийн загвар">
              {(Object.keys(THEME_PREVIEWS) as ThemePreviewId[]).map((id) => {
                const meta = THEME_PREVIEWS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={theme === id}
                    className={`mementos-theme-card${theme === id ? " active" : ""}`}
                    onClick={() => setTheme(id)}
                  >
                    <div
                      className="mementos-theme-swatch"
                      style={{ background: `linear-gradient(90deg, ${meta.previewBg} 55%, ${meta.previewSurface} 55%)`, borderColor: meta.previewBorder }}
                    />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
            <label className="mementos-check" style={{ marginTop: 12 }}>
              <input
                type="checkbox"
                checked={theme === "system"}
                onChange={(event) => setTheme(event.target.checked ? "system" : "purple")}
              />
              Системийн харагдац
            </label>
          </div>
          <div>
            <p className="muted" style={{ marginBottom: 10 }}>Өргөлтийн өнгө</p>
            <div className="mementos-accent-row" role="listbox" aria-label="Өргөлтийн өнгө">
              {(Object.keys(ACCENT_PALETTES) as AccentColorId[]).map((id) => {
                const palette = ACCENT_PALETTES[id];
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    title={palette.label}
                    aria-label={palette.label}
                    aria-selected={accentId === id}
                    className={`mementos-accent-dot${accentId === id ? " active" : ""}`}
                    style={{ background: palette.swatch }}
                    onClick={() => setAccentId(id)}
                  />
                );
              })}
            </div>
          </div>
          <div>
            <p className="muted" style={{ marginBottom: 10 }}>{t("theme.language")}</p>
            <LanguageSwitcher />
          </div>
          <p className="muted">Загвар болон өнгө нь энэ төхөөрөмжид хадгалагдана.</p>
        </article>
        <form className="card" onSubmit={saveOrg} style={{ display: "grid", gap: 8 }}>
          <h2>Байгууллага</h2>
          {!me.permissions.org_settings && <p className="muted">Зөвхөн удирдлага засна.</p>}
          <Field label="Нэр">
            <input name="name" defaultValue={org.name} disabled={!me.permissions.org_settings} />
          </Field>
          <Field label="Имэйл">
            <input name="email" defaultValue={org.email} disabled={!me.permissions.org_settings} />
          </Field>
          <Field label="Утас">
            <input name="phone" defaultValue={org.phone} disabled={!me.permissions.org_settings} />
          </Field>
          <Field label="Хаяг">
            <input name="address" defaultValue={org.address} disabled={!me.permissions.org_settings} />
          </Field>
          {me.permissions.org_settings && (
            <button className="btn" type="submit">
              Хадгалах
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
            {mfa?.enrolled ? "Баталгаажсан" : "Бүртгээгүй"}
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
          {mfaEnroll && (
            <>
              <p className="muted">QR эсвэл нууц код</p>
              <div dangerouslySetInnerHTML={{ __html: mfaEnroll.qr }} />
              <code className="muted">{mfaEnroll.secret}</code>
              <Field label="Код">
                <input value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} inputMode="numeric" />
              </Field>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn"
                  type="button"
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
            {requests
              .filter((row) => row.status === "pending")
              .map((row) => (
                <p key={row.id}>
                  {row.name} · {row.email}
                  <button
                    className="btn"
                    onClick={async () => {
                      await decideRegistration(row.id, "approve", { role: "employee" });
                      toast("Ажилтан эрхээр зөвшөөрлөө.");
                      refresh();
                      setRequests((prev) => prev.filter((item) => item.id !== row.id));
                    }}
                  >
                    Ажилтан
                  </button>
                  <button
                    className="btn ghost"
                    onClick={async () => {
                      await decideRegistration(row.id, "reject", { reason: "Одоогоор баг дүүрсэн." });
                      setRequests((prev) => prev.filter((item) => item.id !== row.id));
                    }}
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
