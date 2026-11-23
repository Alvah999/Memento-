import { FormEvent, useEffect, useMemo, useState } from "react";
import { api, mnt, payLabel } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";

type Row = {
  project: { id: string; name: string; brand: { name: string } };
  contract_amount: string;
  received: string;
  receivable: string;
  expense: string;
  profit: string;
  payment_status: string;
};

export function FinancePage() {
  const { toast } = useApp();
  const { matches, isAll } = useBrand();
  const [rows, setRows] = useState<Row[]>([]);
  const [totals, setTotals] = useState<Row | null>(null);
  async function load() {
    const data = await api<{ totals: Omit<Row, "project" | "payment_status">; projects: Row[] }>("/finance/summary/");
    setRows(data.projects);
    setTotals(data.totals as Row);
  }
  useEffect(() => { load().catch((error) => catchError(error, toast)); }, []);
  const visible = useMemo(() => rows.filter((row) => matches(row.project.brand.name)), [rows, matches]);
  const scopedTotals = useMemo(() => {
    if (isAll) return totals;
    return {
      contract_amount: String(visible.reduce((sum, row) => sum + Number(row.contract_amount || 0), 0)),
      received: String(visible.reduce((sum, row) => sum + Number(row.received || 0), 0)),
      receivable: String(visible.reduce((sum, row) => sum + Number(row.receivable || 0), 0)),
      expense: String(visible.reduce((sum, row) => sum + Number(row.expense || 0), 0)),
      profit: String(visible.reduce((sum, row) => sum + Number(row.profit || 0), 0)),
    } as Omit<Row, "project" | "payment_status">;
  }, [isAll, totals, visible]);

  async function submit(event: FormEvent<HTMLFormElement>, kind: "payments" | "expenses") {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const project = String(form.get("project"));
    try {
      await api(`/finance/projects/${project}/${kind}/`, {
        method: "POST",
        body: { amount: form.get("amount"), date: form.get("date"), note: form.get("note"), category: form.get("category") },
      });
      formElement.reset();
      toast(kind === "payments" ? "Төлбөр бүртгэгдлээ." : "Зардал бүртгэгдлээ.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head"><div><p className="muted">Авлага = үнэ − төлсөн. Ашиг = үнэ − зардал. MNT.</p><h1>Санхүү</h1></div></div>
      {scopedTotals && (
        <section className="kpis">
          <article className="card kpi"><span className="muted">Гэрээ</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.contract_amount)}</b></article>
          <article className="card kpi"><span className="muted">Төлсөн</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.received)}</b></article>
          <article className="card kpi"><span className="muted">Авлага</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.receivable)}</b></article>
          <article className="card kpi"><span className="muted">Ашиг</span><b style={{ fontSize: 26 }}>{mnt(scopedTotals.profit)}</b></article>
        </section>
      )}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Төсөл</th><th>Үнэ</th><th>Төлсөн</th><th>Авлага</th><th>Зардал</th><th>Ашиг</th><th>Төлөв</th></tr></thead>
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
            {visible.length === 0 && <tr><td colSpan={7} className="empty">Энэ брэндийн санхүү алга.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="grid-2">
        <form className="card" onSubmit={(event) => submit(event, "payments")} style={{ display: "grid", gap: 8 }}>
          <h2>Төлбөр</h2>
          <select name="project" required>{visible.map((row) => <option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}</select>
          <input name="amount" type="number" min="1" required placeholder="Дүн" />
          <input name="date" type="date" required />
          <input name="note" placeholder="Тайлбар" />
          <button className="btn" type="submit">Бүртгэх</button>
        </form>
        <form className="card" onSubmit={(event) => submit(event, "expenses")} style={{ display: "grid", gap: 8 }}>
          <h2>Зардал</h2>
          <select name="project" required>{visible.map((row) => <option key={row.project.id} value={row.project.id}>{row.project.name}</option>)}</select>
          <input name="amount" type="number" min="1" required placeholder="Дүн" />
          <input name="date" type="date" required />
          <input name="category" placeholder="Ангилал" defaultValue="Продакшн" />
          <input name="note" placeholder="Тайлбар" />
          <button className="btn" type="submit">Бүртгэх</button>
        </form>
      </div>
    </div>
  );
}
