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

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <form
        className="modal"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div className="page-head">
          <h2>{title}</h2>
          <button className="btn ghost" type="button" onClick={onClose}>
            Хаах
          </button>
        </div>
        {children}
      </form>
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
