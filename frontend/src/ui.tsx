import { FormEvent, ReactNode, useEffect } from "react";
import { taskStatus } from "./api";

/** Format an ISO/date string as Mongolian YYYY.MM.DD without changing the source value. */
export function formatMnDate(value?: string | null) {
  if (!value) return "";
  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value);
  return `${match[1]}.${match[2]}.${match[3]}`;
}

export function Status({ value, map }: { value: string; map?: Record<string, string> }) {
  const label = (map || taskStatus)[value] || value;
  return (
    <span className={`badge st-${value}`}>
      <i />
      {label}
    </span>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div
        className={`modal${wide ? " modal-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-head page-head">
          <h2>{title}</h2>
          <button className="btn ghost modal-close" type="button" onClick={onClose} aria-label="Хаах">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function useSubmit(handler: (event: FormEvent<HTMLFormElement>) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handler(event);
  };
}
