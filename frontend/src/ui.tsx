import { FormEvent, ReactNode, useEffect, useId, useState } from "react";
import { Calendar, Eye, EyeOff, X } from "lucide-react";
import { taskStatus } from "./api";

/** Format an ISO/date string as Mongolian YYYY.MM.DD without changing the source value. */
export function formatMnDate(value?: string | null) {
  if (!value) return "";
  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(value);
  return `${match[1]}.${match[2]}.${match[3]}`;
}

/** Table-friendly date range: 2026.11.20 — 2027.01.04 */
export function DateRange({ start, end }: { start?: string | null; end?: string | null }) {
  const from = formatMnDate(start);
  const to = formatMnDate(end);
  if (!from && !to) return null;
  const label = from && to ? `${from} — ${to}` : from || to;
  return (
    <span className="date-range" title={label}>
      <Calendar className="date-range-icon" size={14} strokeWidth={1.8} aria-hidden="true" />
      <span className="date-range-text">
        {from && to ? (
          <>
            <span className="date-range-part">{from}</span>
            <span className="date-range-sep" aria-hidden="true">
              {" "}
              —{" "}
            </span>
            <span className="date-range-part">{to}</span>
          </>
        ) : (
          <span className="date-range-part">{label}</span>
        )}
      </span>
    </span>
  );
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

export function PageHeader({
  eyebrow,
  title,
  lede,
  children,
}: {
  eyebrow?: string;
  title: string;
  lede?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        {lede ? <p className="lede">{lede}</p> : null}
        <h1>{title}</h1>
      </div>
      {children ? <div className="page-head-actions">{children}</div> : null}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="empty-state" role="status">
      <strong>{title}</strong>
      {hint ? <p className="muted">{hint}</p> : null}
    </div>
  );
}

export function Skeleton({ rows = 3, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`skeleton-stack ${className}`} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton-line" style={{ width: `${88 - index * 12}%` }} />
      ))}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="segmented" role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={`btn ${value === option.value ? "active" : "ghost"}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function PasswordField({
  label,
  value,
  onChange,
  required,
  minLength,
  name,
  autoComplete = "current-password",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  minLength?: number;
  name?: string;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  const inputId = useId();
  return (
    <label className="field" htmlFor={inputId}>
      <span>{label}</span>
      <div className="password-field">
        <input
          id={inputId}
          name={name}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          type={visible ? "text" : "password"}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className="password-toggle"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff size={16} strokeWidth={1.9} /> : <Eye size={16} strokeWidth={1.9} />}
        </button>
      </div>
    </label>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={onClose} role="presentation">
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div className="page-head">
          <h2>{title}</h2>
          <button className="btn ghost icon-btn" type="button" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={2} />
            <span>Хаах</span>
          </button>
        </div>
        {children}
      </form>
    </div>
  );
}

export function Drawer({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="drawer-back" onMouseDown={onClose} role="presentation">
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="page-head">
          <h2>{title}</h2>
          <button className="btn ghost icon-btn" type="button" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={2} />
            <span>Хаах</span>
          </button>
        </div>
        {children}
      </aside>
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
