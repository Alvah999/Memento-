import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { mnt } from "../api";
import { useBrand } from "../brand";
import {
  getFinanceSummary,
  listGeneralExpenses,
  postGeneralExpense,
  postLedgerEntry,
  supportsGeneralExpenses,
  type FinanceSummary,
  type GeneralExpenseRow,
} from "../lib/data";
import { mn, payLabel } from "../lib/mn";
import { formatYyMmDd } from "../lib/displayDate";
import { catchError, useApp } from "../App";
import { useLocale } from "../lib/i18n";

type Row = FinanceSummary["projects"][number];
type EntryForm = "payments" | "expenses" | "general";

export function FinancePage() {
  const { me, toast } = useApp();
  const { matches, matchesId, isAll } = useBrand();
  const { locale, t } = useLocale();
  const permitted = Boolean(me?.permissions.finance);
  const generalEnabled = permitted && supportsGeneralExpenses()
    && ["manager", "ceo", "super_admin"].includes(me?.role ?? "");
  const [rows, setRows] = useState<Row[]>([]);
  const [totals, setTotals] = useState<FinanceSummary["totals"] | null>(null);
  const [general, setGeneral] = useState<GeneralExpenseRow[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const attempts = useRef<Partial<Record<EntryForm, { signature: string; id: string }>>>({});
  async function load() {
    const [data, expenses] = await Promise.all([
      getFinanceSummary(),
      generalEnabled ? listGeneralExpenses() : Promise.resolve([]),
    ]);
    setRows(data.projects);
    setTotals(data.totals);
    setGeneral(expenses);
  }
  useEffect(() => {
    if (!permitted) return;
    load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  }, [permitted, generalEnabled]);
  const visible = useMemo(() => rows.filter((row) => row.project.brand.id
    ? matchesId(row.project.brand.id) : matches(row.project.brand.name)), [rows, matches, matchesId]);
  const writable = visible.filter((row) => !row.project.archived);
  const scopedTotals = useMemo(() => {
    if (isAll) return totals;
    return {
      contract_amount: String(visible.reduce((sum, row) => sum + Number(row.contract_amount || 0), 0)),
      received: String(visible.reduce((sum, row) => sum + Number(row.received || 0), 0)),
      receivable: String(visible.reduce((sum, row) => sum + Number(row.receivable || 0), 0)),
      expense: String(visible.reduce((sum, row) => sum + Number(row.expense || 0), 0)),
      profit: String(visible.reduce((sum, row) => sum + Number(row.profit || 0), 0)),
    };
  }, [isAll, totals, visible]);

  async function submit(event: FormEvent<HTMLFormElement>, kind: "payments" | "expenses") {
    event.preventDefault();
    if (sending.current || !permitted) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const entry = {
      projectId: String(form.get("project") || ""), kind, amount: form.get("amount"), date: form.get("date"),
      note: form.get("note"), category: form.get("category"),
    };
    const signature = JSON.stringify(entry);
    const attempt = attempts.current[kind]?.signature === signature
      ? attempts.current[kind]! : { signature, id: crypto.randomUUID() };
    attempts.current[kind] = attempt;
    sending.current = true;
    setPending(true);
    try {
      await postLedgerEntry({ ...entry, idempotencyKey: attempt.id });
      delete attempts.current[kind];
      formElement.reset();
      toast(mn.toast.saved);
      await load();
    } catch (error) { catchError(error, toast); }
    finally { sending.current = false; setPending(false); }
  }

  async function submitGeneral(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !generalEnabled) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const entry = {
      amount: form.get("amount"), date: form.get("date"), note: form.get("note"), category: form.get("category"),
    };
    const signature = JSON.stringify(entry);
    const attempt = attempts.current.general?.signature === signature
      ? attempts.current.general! : { signature, id: crypto.randomUUID() };
    attempts.current.general = attempt;
    sending.current = true;
    setPending(true);
    try {
      await postGeneralExpense({ ...entry, idempotencyKey: attempt.id });
      delete attempts.current.general;
      formElement.reset();
      toast(mn.toast.saved);
      setGeneral(await listGeneralExpenses());
    } catch (error) { catchError(error, toast); }
    finally { sending.current = false; setPending(false); }
  }

  return (
    <div className="page">
      <div className="page-head"><h1>{mn.nav.finance}</h1></div>
      {!permitted && <p>{locale === "mn" ? "Санхүүгийн бүртгэлд хандах эрхгүй." : "You do not have access to financial records."}</p>}
      {permitted && error && <p role="alert">{error}</p>}
      {permitted && !totals && !error && <p role="status">{t("toast.loading")}</p>}
      {permitted && totals && <>
      {scopedTotals && (
        <section className="kpis">
          <article className="card kpi"><span className="muted">{mn.label.contract}</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.contract_amount)}</b></article>
          <article className="card kpi"><span className="muted">{mn.label.received}</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.received)}</b></article>
          <article className="card kpi"><span className="muted">{mn.label.receivable}</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.receivable)}</b></article>
          <article className="card kpi"><span className="muted">{mn.label.profit}</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.profit)}</b></article>
        </section>
      )}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>{mn.nav.projects}</th><th>{mn.label.contract}</th><th>{mn.label.received}</th><th>{mn.label.receivable}</th><th>{mn.label.expense}</th><th>{mn.label.profit}</th><th>Төлөв</th></tr></thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.project.id}>
                <td>{row.project.name}<div className="muted">{row.project.brand.name}</div></td>
                <td>{mnt(row.contract_amount)}</td>
                <td>{mnt(row.received)}</td>
                <td>{mnt(row.receivable)}</td>
                <td>{mnt(row.expense)}</td>
                <td>{mnt(row.profit)}</td>
                <td>{payLabel[row.payment_status]}</td>
              </tr>
            ))}
            {visible.length === 0 && <tr><td colSpan={7} className="empty">{mn.empty.projects}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="grid-2">
        <form className="card" onSubmit={(event) => submit(event, "payments")} style={{ display: "grid", gap: 8 }}>
          <h2>Төлбөр</h2>
          <select name="project" required>{writable.map((row) => <option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}</select>
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Дүн" />
          <input name="date" type="date" required />
          <input name="note" placeholder="Тайлбар" />
          <button className="btn" type="submit" disabled={pending || !writable.length}>Бүртгэх</button>
        </form>
        <form className="card" onSubmit={(event) => submit(event, "expenses")} style={{ display: "grid", gap: 8 }}>
          <h2>Зардал</h2>
          <select name="project" required>{writable.map((row) => <option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}</select>
          <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Дүн" />
          <input name="date" type="date" required />
          <input name="category" placeholder="Ангилал" defaultValue="Продакшн" />
          <input name="note" placeholder="Тайлбар" />
          <button className="btn" type="submit" disabled={pending || !writable.length}>Бүртгэх</button>
        </form>
      </div>
      {generalEnabled && (
        <div className="grid-2" style={{ marginTop: 16 }}>
          <form className="card" onSubmit={submitGeneral} style={{ display: "grid", gap: 8 }}>
            <h2>Ерөнхий зардал</h2>
            <p className="muted" style={{ margin: 0 }}>Төсөлд хамаарахгүй зардлыг энд бүртгэнэ.</p>
            <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Дүн" />
            <input name="date" type="date" required />
            <input name="category" placeholder="Ангилал" defaultValue="Оффис" />
            <input name="note" placeholder="Тайлбар" />
            <button className="btn" type="submit" disabled={pending}>Бүртгэх</button>
          </form>
          <div className="card table-wrap">
            <h2>Сүүлийн ерөнхий зардал</h2>
            <table>
              <thead><tr><th>Огноо</th><th>Ангилал</th><th>Тайлбар</th><th>Дүн</th><th>Бүртгэсэн</th></tr></thead>
              <tbody>
                {general.map((row) => (
                  <tr key={row.id}>
                    <td>{formatYyMmDd(row.happened_on)}</td>
                    <td>{row.category || "—"}</td>
                    <td>{row.note || "—"}</td>
                    <td>{mnt(String(row.amount))}</td>
                    <td>{row.created_by}</td>
                  </tr>
                ))}
                {general.length === 0 && <tr><td colSpan={5} className="empty">Бүртгэл байхгүй</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>}
    </div>
  );
}
