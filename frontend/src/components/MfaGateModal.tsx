import { createPortal } from "react-dom";
import { MfaQr } from "./MfaQr";
import type { MfaGateNeed } from "../lib/supabase/mfa";
import "./mfa-gate-modal.css";

type Gate = Extract<MfaGateNeed, { kind: "enroll" | "challenge" }>;

type Props = {
  gate: Gate;
  code: string;
  busy?: boolean;
  error?: string;
  title: string;
  enrollHint: string;
  challengeHint: string;
  codeLabel: string;
  confirmLabel: string;
  cancelLabel: string;
  onCodeChange: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Fixed MFA step-up dialog — avoids clipping inside overflow:auto table shells. */
export function MfaGateModal({
  gate,
  code,
  busy = false,
  error,
  title,
  enrollHint,
  challengeHint,
  codeLabel,
  confirmLabel,
  cancelLabel,
  onCodeChange,
  onConfirm,
  onCancel,
}: Props) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="sa-modal-root" role="presentation">
      <button type="button" className="sa-modal-backdrop" aria-label={cancelLabel} disabled={busy} onClick={onCancel} />
      <div className="sa-modal sa-mfa-modal" role="dialog" aria-modal="true" aria-label={title}>
        <strong>{title}</strong>
        {gate.kind === "enroll" && (
          <>
            <p className="muted">{enrollHint}</p>
            <MfaQr qr={gate.enroll.qr} className="sa-mfa-qr" />
            <code className="muted sa-mfa-secret">{gate.enroll.secret}</code>
          </>
        )}
        {gate.kind === "challenge" && <p className="muted">{challengeHint}</p>}
        <input
          value={code}
          onChange={(e) => onCodeChange(e.target.value.replace(/\D/g, "").slice(0, 8))}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          placeholder="000000"
          aria-label={codeLabel}
          aria-invalid={Boolean(error)}
          disabled={busy}
        />
        {error && <p role="alert" className="ld-error">{error}</p>}
        <div className="sa-modal-actions">
          <button type="button" className="btn" disabled={busy || code.trim().length < 6} onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
