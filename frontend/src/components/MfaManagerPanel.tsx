import { useCallback, useEffect, useState } from "react";
import {
  normalizeTotpCode,
  supabaseMfaCancelEnroll,
  supabaseMfaReplaceAuthenticator,
  supabaseMfaStartEnroll,
  supabaseMfaStatus,
  supabaseMfaVerifyChallenge,
  supabaseMfaVerifyEnroll,
  type MfaStatus,
} from "../lib/supabase/mfa";
import { catchError } from "../App";
import { MfaQr } from "./MfaQr";
import "./mfa-gate-modal.css";

type Props = {
  toast: (text: string, bad?: boolean) => void;
  labels?: {
    title?: string;
    refresh?: string;
    enroll?: string;
    verify?: string;
    cancel?: string;
    recovery?: string;
    recoveryConfirm?: string;
    recoveryHint?: string;
  };
};

function statusLine(mfa: MfaStatus | null): string {
  if (!mfa) return "Loading MFA status…";
  const aal = `session ${mfa.aal}`;
  const next = mfa.nextLevel ? ` · next ${mfa.nextLevel}` : "";
  if (!mfa.enrolled) return `${aal}${next} · not enrolled`;
  const name = mfa.factorName || "TOTP";
  if (mfa.aal === "aal2") return `${aal}${next} · verified factor “${name}”`;
  return `${aal}${next} · enrolled “${name}” — enter code to elevate`;
}

/** Live MFA status + enroll / challenge / owner-authorized recovery controls. */
export function MfaManagerPanel({ toast, labels }: Props) {
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [enroll, setEnroll] = useState<{ factorId: string; qr: string; secret: string; uri: string } | null>(null);
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryPhrase, setRecoveryPhrase] = useState("");

  const reload = useCallback(async () => {
    const status = await supabaseMfaStatus();
    setMfa(status);
    return status;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const status = await supabaseMfaStatus();
        if (!cancelled) setMfa(status);
      } catch (error) {
        if (!cancelled) catchError(error, toast);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  async function startEnroll() {
    setBusy(true);
    try {
      setEnroll(await supabaseMfaStartEnroll());
      setCode("");
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  async function verifyEnroll() {
    if (!enroll) return;
    setBusy(true);
    try {
      const status = await supabaseMfaVerifyEnroll(enroll.factorId, code);
      setMfa(status);
      setEnroll(null);
      setCode("");
      toast("MFA enrolled (aal2).");
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  async function verifyChallenge() {
    setBusy(true);
    try {
      const status = await supabaseMfaVerifyChallenge(code, mfa?.factorId || undefined);
      setMfa(status);
      setCode("");
      toast("MFA elevated to aal2.");
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  async function cancelEnroll() {
    setBusy(true);
    try {
      await supabaseMfaCancelEnroll();
      setEnroll(null);
      setCode("");
      await reload();
      toast("Pending MFA enrollment cancelled.");
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  async function runRecovery() {
    setBusy(true);
    try {
      const status = await supabaseMfaReplaceAuthenticator(recoveryPhrase);
      setMfa(status);
      setShowRecovery(false);
      setRecoveryPhrase("");
      setEnroll(await supabaseMfaStartEnroll());
      toast("Authenticator reset. Scan the new QR in Google Authenticator.");
    } catch (error) {
      catchError(error, toast);
    } finally {
      setBusy(false);
    }
  }

  const title = labels?.title || "Authenticator (MFA)";
  const codeReady = normalizeTotpCode(code).length >= 6;

  return (
    <section className="sa-mfa-manager" aria-label={title}>
      <div className="sa-mfa-manager-head">
        <strong>{title}</strong>
        <button
          type="button"
          className="btn ghost"
          disabled={busy}
          onClick={() =>
            void (async () => {
              setBusy(true);
              try {
                await reload();
              } catch (error) {
                catchError(error, toast);
              } finally {
                setBusy(false);
              }
            })()
          }
        >
          {labels?.refresh || "Refresh status"}
        </button>
      </div>
      <p className="muted" data-testid="mfa-live-status">
        {statusLine(mfa)}
      </p>
      {mfa && mfa.factors.length > 0 && (
        <ul className="sa-mfa-factor-list muted">
          {mfa.factors.map((factor) => (
            <li key={factor.id}>
              {factor.friendlyName || factor.factorType} · {factor.status}
              <span className="sa-mfa-factor-id"> · {factor.id.slice(0, 8)}…</span>
            </li>
          ))}
        </ul>
      )}

      {!mfa?.enrolled && !enroll && (
        <button type="button" className="btn" disabled={busy} onClick={() => void startEnroll()}>
          {labels?.enroll || "Enroll authenticator"}
        </button>
      )}

      {mfa?.enrolled && mfa.aal !== "aal2" && !enroll && (
        <div className="sa-mfa-manager-row">
          <input
            value={code}
            onChange={(e) => setCode(normalizeTotpCode(e.target.value))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            aria-label="MFA code"
            disabled={busy}
          />
          <button type="button" className="btn" disabled={busy || !codeReady} onClick={() => void verifyChallenge()}>
            {labels?.verify || "Verify / elevate"}
          </button>
        </div>
      )}

      {enroll && (
        <div className="sa-mfa-enroll-block">
          <p className="muted">Scan this QR in Google Authenticator (entry name MEMENTO OS), or enter the secret.</p>
          <MfaQr qr={enroll.qr} className="sa-mfa-qr" />
          <code className="muted sa-mfa-secret">{enroll.secret}</code>
          <div className="sa-mfa-manager-row">
            <input
              value={code}
              onChange={(e) => setCode(normalizeTotpCode(e.target.value))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              aria-label="MFA enroll code"
              disabled={busy}
            />
            <button type="button" className="btn" disabled={busy || !codeReady} onClick={() => void verifyEnroll()}>
              {labels?.verify || "Confirm enrollment"}
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void cancelEnroll()}>
              {labels?.cancel || "Cancel"}
            </button>
          </div>
        </div>
      )}

      {mfa?.enrolled && mfa.aal === "aal2" && !enroll && (
        <div className="sa-mfa-recovery">
          {!showRecovery ? (
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setShowRecovery(true)}>
              {labels?.recovery || "Replace authenticator (requires aal2)"}
            </button>
          ) : (
            <div className="sa-mfa-enroll-block">
              <p className="muted">
                {labels?.recoveryHint ||
                  "This removes your verified MEMENTO OS factor for this account only, then starts a new QR. Type RESET MFA to authorize."}
              </p>
              <input
                value={recoveryPhrase}
                onChange={(e) => setRecoveryPhrase(e.target.value)}
                placeholder="RESET MFA"
                aria-label="Recovery confirmation"
                disabled={busy}
              />
              <div className="sa-mfa-manager-row">
                <button
                  type="button"
                  className="btn"
                  disabled={busy || recoveryPhrase.trim() !== "RESET MFA"}
                  onClick={() => void runRecovery()}
                >
                  {labels?.recoveryConfirm || "Reset and show new QR"}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => {
                    setShowRecovery(false);
                    setRecoveryPhrase("");
                  }}
                >
                  {labels?.cancel || "Cancel"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {mfa?.enrolled && mfa.aal !== "aal2" && !enroll && (
        <p className="muted">
          Lost authenticator while at aal1: owner Auth Admin recovery is required (SPA cannot bypass GoTrue’s AAL2
          unenroll gate). After recovery, use Enroll authenticator here.
        </p>
      )}
    </section>
  );
}
