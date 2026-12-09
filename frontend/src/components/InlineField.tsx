import { useRef, useState, type ReactNode } from "react";

type Props = {
  label: string;
  value: string;
  enabled: boolean;
  children?: ReactNode;
  type?: "text" | "date" | "textarea";
  options?: { value: string; label: string }[];
  save: (value: string, previous: string) => Promise<void>;
  onError: (error: unknown) => void;
};

export function InlineField({ label, value, enabled, children, type = "text", options, save, onError }: Props) {
  const display = useRef<HTMLButtonElement>(null);
  const original = useRef(value);
  const lock = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function finish(focus: boolean) {
    setDraft(null);
    if (focus) requestAnimationFrame(() => display.current?.focus());
  }

  async function commit(focus: boolean) {
    if (draft === null || lock.current) return;
    if (draft === original.current) {
      finish(focus);
      return;
    }
    lock.current = true;
    setPending(true);
    try {
      await save(draft, original.current);
      finish(focus);
    } catch (error) {
      onError(error);
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  if (!enabled) return <>{children ?? value}</>;
  if (draft === null) return (
    <button ref={display} type="button" className="inline-field-value"
      onClick={() => { original.current = value; setDraft(value); }}>
      {children ?? (value || "—")}
    </button>
  );

  const input = {
    autoFocus: true,
    "aria-label": label,
    value: draft,
    disabled: pending,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setDraft(event.target.value),
    onBlur: () => void commit(false),
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape" && !lock.current) {
        event.preventDefault();
        event.stopPropagation();
        finish(true);
      } else if (event.key === "Enter" && (type !== "textarea" || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        void commit(true);
      }
    },
  };
  if (options) return <select {...input}>{options.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>;
  return type === "textarea" ? <textarea {...input} /> : <input {...input} type={type} />;
}
