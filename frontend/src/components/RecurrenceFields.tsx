import { useState } from "react";
import type { RecurrenceInput } from "../lib/data";
import { Field } from "../ui";

const FREQS = [
  ["none", "Давтахгүй"],
  ["daily", "Өдөр бүр"],
  ["weekly", "Долоо хоног бүр"],
  ["monthly", "Сар бүр"],
  ["yearly", "Жил бүр"],
] as const;

const WEEKDAYS = [
  [0, "Ня"],
  [1, "Да"],
  [2, "Мя"],
  [3, "Лх"],
  [4, "Пү"],
  [5, "Ба"],
  [6, "Бя"],
] as const;

type Props = {
  value?: RecurrenceInput;
  onChange?: (value: RecurrenceInput) => void;
  /** When true, render uncontrolled fields named for FormData parsing. */
  formMode?: boolean;
};

export function parseRecurrenceForm(form: FormData): RecurrenceInput {
  const frequency = String(form.get("recurrence_frequency") || "none") as RecurrenceInput["frequency"];
  const interval = Math.max(1, Number(form.get("recurrence_interval") || 1) || 1);
  const endsOn = String(form.get("recurrence_ends_on") || "") || null;
  const countRaw = String(form.get("recurrence_count_limit") || "");
  const countLimit = countRaw ? Math.max(1, Number(countRaw) || 1) : null;
  const byweekday = form.getAll("recurrence_byweekday").map((v) => Number(v)).filter((n) => n >= 0 && n <= 6);
  return {
    frequency,
    interval,
    endsOn,
    countLimit,
    byweekday: frequency === "weekly" && byweekday.length ? byweekday : null,
  };
}

export function RecurrenceFields({ value, onChange, formMode = true }: Props) {
  const [local, setLocal] = useState<RecurrenceInput>(value || { frequency: "none", interval: 1 });
  const current = value || local;

  function set(next: RecurrenceInput) {
    setLocal(next);
    onChange?.(next);
  }

  const frequency = current.frequency || "none";

  return (
    <div className="recurrence-fields" style={{ display: "grid", gap: 8 }}>
      <Field label="Давталт">
        {formMode ? (
          <select
            name="recurrence_frequency"
            defaultValue={frequency}
            onChange={(event) => set({ ...current, frequency: event.target.value as RecurrenceInput["frequency"] })}
          >
            {FREQS.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
        ) : (
          <select
            value={frequency}
            onChange={(event) => set({ ...current, frequency: event.target.value as RecurrenceInput["frequency"] })}
          >
            {FREQS.map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
        )}
      </Field>
      {frequency !== "none" && (
        <>
          <Field label="Интервал">
            <input
              name={formMode ? "recurrence_interval" : undefined}
              type="number"
              min={1}
              max={365}
              defaultValue={current.interval || 1}
              onChange={(event) => set({ ...current, interval: Math.max(1, Number(event.target.value) || 1) })}
            />
          </Field>
          {frequency === "weekly" && (
            <Field label="Гаригууд">
              <div className="checks">
                {WEEKDAYS.map(([id, label]) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      name={formMode ? "recurrence_byweekday" : undefined}
                      value={id}
                      defaultChecked={(current.byweekday || []).includes(id)}
                      onChange={(event) => {
                        const setDays = new Set(current.byweekday || []);
                        if (event.target.checked) setDays.add(id);
                        else setDays.delete(id);
                        set({ ...current, byweekday: [...setDays].sort() });
                      }}
                    />{" "}
                    {label}
                  </label>
                ))}
              </div>
            </Field>
          )}
          <Field label="Дуусах огноо">
            <input
              name={formMode ? "recurrence_ends_on" : undefined}
              type="date"
              defaultValue={current.endsOn || ""}
              onChange={(event) => set({ ...current, endsOn: event.target.value || null })}
            />
          </Field>
          <Field label="Тооны хязгаар">
            <input
              name={formMode ? "recurrence_count_limit" : undefined}
              type="number"
              min={1}
              placeholder="—"
              defaultValue={current.countLimit || ""}
              onChange={(event) =>
                set({
                  ...current,
                  countLimit: event.target.value ? Math.max(1, Number(event.target.value) || 1) : null,
                })
              }
            />
          </Field>
        </>
      )}
    </div>
  );
}
