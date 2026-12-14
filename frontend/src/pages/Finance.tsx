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
import { dataBackend, getSupabase } from "../lib/supabase/client";
import { purchaseData, type PurchaseRequest } from "../lib/workspace";
import { catchError, useApp } from "../App";
import { useLocale } from "../lib/i18n";
import { Modal } from "../ui";
import { FinanceView, type FinanceExpense, type FinanceLabels, type FinanceTab } from "../components/finance/FinanceView";
import { ExpenseEditor, type ExpenseDraft, type ExpenseEditorLabels } from "../components/finance/ExpenseEditor";

type Row = FinanceSummary["projects"][number];
type LedgerExpense = {
  id: string;
  project_id: string;
  amount: number;
  happened_on: string;
  category: string | null;
  note: string | null;
};

function financeLabels(locale: "mn" | "en"): FinanceLabels {
  if (locale === "en") {
    return {
      title: "Finance",
      export: "Export",
      addExpense: "Add expense",
      addPayment: "Record payment",
      budget: "Total budget",
      totalExpenses: "Total expenses",
      remaining: "Remaining",
      tabProjects: "Project expenses",
      tabGeneral: "General expenses",
      tabReceipts: "Receipts",
      tabRequests: "Requests",
      search: "Search…",
      month: "Month",
      allStatuses: "All statuses",
      approved: "Approved",
      pending: "Pending",
      rejected: "Returned",
      draft: "Draft",
      sortDate: "By date",
      sortName: "By name",
      sortAmount: "By amount",
      colExpense: "Expense",
      colProject: "Project",
      colDate: "Date",
      colAmount: "Amount",
      colStatus: "Status",
      general: "General",
      empty: "No expenses.",
      tabsAria: "Finance sections",
    };
  }
  return {
    title: "Санхүү",
    export: "Экспорт",
    addExpense: "Зардал нэмэх",
    addPayment: "Төлбөр",
    budget: "Нийт төсөв",
    totalExpenses: "Нийт зардал",
    remaining: "Үлдэгдэл",
    tabProjects: "Төслийн зардал",
    tabGeneral: "Ерөнхий зардал",
    tabReceipts: "Баримт",
    tabRequests: "Хүсэлт",
    search: "Хайх...",
    month: "Сар сонгох",
    allStatuses: "Бүх төлөв",
    approved: "Баталсан",
    pending: "Хүлээгдэж буй",
    rejected: "Буцаасан",
    draft: "Ноорог",
    sortDate: "Огноогоор",
    sortName: "Нэрээр",
    sortAmount: "Дүнгээр",
    colExpense: "Зардал",
    colProject: "Төсөл",
    colDate: "Огноо",
    colAmount: "Дүн",
    colStatus: "Төлөв",
    general: "Ерөнхий",
    empty: "Зардал байхгүй.",
    tabsAria: "Санхүүгийн хэсэг",
  };
}

function editorLabels(locale: "mn" | "en"): ExpenseEditorLabels {
  if (locale === "en") {
    return {
      title: "New expense",
      close: "Close",
      name: "Expense name",
      project: "Project",
      general: "General expense",
      category: "Category",
      pickCategory: "Choose",
      amount: "Amount",
      date: "Date",
      note: "Note…",
      attach: "Attach receipt",
      saveDraft: "Save draft",
      submit: "Submit",
      saving: "Saving…",
    };
  }
  return {
    title: "Шинэ зардал",
    close: "Хаах",
    name: "Зардлын нэр",
    project: "Төсөл",
    general: "Ерөнхий зардал",
    category: "Ангилал",
    pickCategory: "Сонгох",
    amount: "Дүн",
    date: "Огноо",
    note: "Тэмдэглэл...",
    attach: "Баримт хавсаргах",
    saveDraft: "Ноорог хадгалах",
    submit: "Илгээх",
    saving: "Хадгалж байна...",
  };
}

const CATEGORIES = [
  { id: "production", name: "Продакшн" },
  { id: "office", name: "Оффис" },
  { id: "travel", name: "Аялал" },
  { id: "equipment", name: "Төхөөрөмж" },
  { id: "other", name: "Бусад" },
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function emptyDraft(projectId = ""): ExpenseDraft {
  return {
    name: "",
    projectId,
    category: "production",
    amount: "",
    date: todayIso(),
    description: "",
  };
}

function purchaseStatus(status: string): FinanceExpense["status"] {
  if (/post|verif|approv|paid|done|complete/i.test(status)) return "approved";
  if (/reject|return|deny/i.test(status)) return "rejected";
  if (/draft/i.test(status)) return "draft";
  return "pending";
}

async function loadExpenseBudgets(projectIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!projectIds.length || dataBackend() !== "supabase") return map;
  const { data, error } = await getSupabase()
    .from("project_finances")
    .select("project_id, expense_budget")
    .in("project_id", projectIds);
  if (error || !data) return map;
  for (const row of data as { project_id: string; expense_budget: number }[]) {
    map.set(String(row.project_id), Number(row.expense_budget || 0));
  }
  return map;
}

async function loadProjectLedgerExpenses(projectIds: string[]): Promise<LedgerExpense[]> {
  if (!projectIds.length || dataBackend() !== "supabase") return [];
  const { data, error } = await getSupabase()
    .from("ledger_entries")
    .select("id, project_id, amount, happened_on, category, note")
    .eq("kind", "expense")
    .is("reverses_id", null)
    .in("project_id", projectIds)
    .order("happened_on", { ascending: false });
  if (error || !data) return [];
  return (data as LedgerExpense[]).map((row) => ({
    id: String(row.id),
    project_id: String(row.project_id),
    amount: Number(row.amount),
    happened_on: String(row.happened_on),
    category: row.category,
    note: row.note,
  }));
}

export function FinancePage() {
  const { me, toast } = useApp();
  const { brandId, matches, matchesId, isAll } = useBrand();
  const { locale, t } = useLocale();
  const labels = financeLabels(locale);
  const editorCopy = editorLabels(locale);
  const permitted = Boolean(me?.permissions.finance);
  const canCreate = permitted && ["manager", "ceo", "super_admin"].includes(me?.role ?? "");
  const generalEnabled = canCreate && supportsGeneralExpenses();
  const [rows, setRows] = useState<Row[]>([]);
  const [totals, setTotals] = useState<FinanceSummary["totals"] | null>(null);
  const [general, setGeneral] = useState<GeneralExpenseRow[]>([]);
  const [ledger, setLedger] = useState<LedgerExpense[]>([]);
  const [budgets, setBudgets] = useState<Map<string, number>>(new Map());
  const [purchases, setPurchases] = useState<PurchaseRequest[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [detail, setDetail] = useState<FinanceExpense | null>(null);
  const [draft, setDraft] = useState<ExpenseDraft>(emptyDraft());
  const [draftMode, setDraftMode] = useState<"submit" | "draft">("submit");
  const sending = useRef(false);
  const attempts = useRef<Partial<Record<"expenses" | "payments" | "general", { signature: string; id: string }>>>({});

  async function load() {
    const [data, expenses] = await Promise.all([
      getFinanceSummary(),
      generalEnabled ? listGeneralExpenses() : Promise.resolve([]),
    ]);
    setRows(data.projects);
    setTotals(data.totals);
    setGeneral(expenses);
    const ids = data.projects.map((row) => row.project.id);
    const [budgetMap, ledgerRows, purchaseWorkspace] = await Promise.all([
      loadExpenseBudgets(ids),
      loadProjectLedgerExpenses(ids),
      dataBackend() === "supabase"
        ? purchaseData(brandId && brandId !== "all" ? brandId : null).catch(() => null)
        : Promise.resolve(null),
    ]);
    setBudgets(budgetMap);
    setLedger(ledgerRows);
    setPurchases(purchaseWorkspace?.requests || []);
  }

  useEffect(() => {
    if (!permitted) return;
    load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  }, [permitted, generalEnabled, brandId]);

  const visible = useMemo(
    () =>
      rows.filter((row) =>
        row.project.brand.id ? matchesId(row.project.brand.id) : matches(row.project.brand.name),
      ),
    [rows, matches, matchesId],
  );
  const writable = visible.filter((row) => !row.project.archived);
  const projectName = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of visible) map.set(row.project.id, row.project.name);
    return map;
  }, [visible]);

  const scopedExpenseTotal = useMemo(
    () => visible.reduce((sum, row) => sum + Number(row.expense || 0), 0),
    [visible],
  );
  const scopedBudget = useMemo(() => {
    if (!visible.length) return 0;
    return visible.reduce((sum, row) => sum + (budgets.get(row.project.id) || 0), 0);
  }, [visible, budgets]);
  const scopedTotals = useMemo(() => {
    if (isAll) return totals;
    return {
      contract_amount: String(visible.reduce((sum, row) => sum + Number(row.contract_amount || 0), 0)),
      received: String(visible.reduce((sum, row) => sum + Number(row.received || 0), 0)),
      receivable: String(visible.reduce((sum, row) => sum + Number(row.receivable || 0), 0)),
      expense: String(scopedExpenseTotal),
      profit: String(visible.reduce((sum, row) => sum + Number(row.profit || 0), 0)),
    };
  }, [isAll, totals, visible, scopedExpenseTotal]);

  const allowedTabs = useMemo(() => {
    const tabs: FinanceTab[] = ["projects"];
    if (generalEnabled) tabs.push("general");
    tabs.push("receipts", "requests");
    return tabs;
  }, [generalEnabled]);

  const expenses = useMemo(() => {
    const projectRows: FinanceExpense[] = ledger
      .filter((row) => projectName.has(row.project_id))
      .map((row) => ({
        id: `ledger:${row.id}`,
        name: row.note?.trim() || row.category || labels.colExpense,
        project: projectName.get(row.project_id),
        category: row.category || "—",
        amount: row.amount,
        date: row.happened_on,
        status: "approved" as const,
        type: "projects" as const,
      }));

    const generalRows: FinanceExpense[] = general.map((row) => ({
      id: `general:${row.id}`,
      name: row.note?.trim() || row.category || labels.tabGeneral,
      category: row.category || "—",
      amount: Number(row.amount),
      date: row.happened_on,
      status: "approved" as const,
      type: "general" as const,
    }));

    const requestRows: FinanceExpense[] = purchases
      .filter((row) => !brandId || brandId === "all" || matchesId(row.brand_id))
      .map((row) => ({
        id: `request:${row.id}`,
        name: row.item,
        project: projectName.get(row.project_id) || row.project_id,
        category: "purchase",
        amount: Number(row.actual ?? row.estimate ?? 0),
        date: todayIso(),
        status: purchaseStatus(row.status),
        type: "requests" as const,
      }));

    const receiptRows: FinanceExpense[] = purchases
      .filter((row) => row.receipt_path)
      .filter((row) => !brandId || brandId === "all" || matchesId(row.brand_id))
      .map((row) => ({
        id: `receipt:${row.id}`,
        name: row.item,
        project: projectName.get(row.project_id) || row.project_id,
        category: "receipt",
        amount: Number(row.actual ?? row.estimate ?? 0),
        date: todayIso(),
        status: purchaseStatus(row.status),
        type: "receipts" as const,
      }));

    return [...projectRows, ...generalRows, ...requestRows, ...receiptRows];
  }, [ledger, general, purchases, projectName, brandId, matchesId, labels]);

  async function postExpense(mode: "submit" | "draft") {
    if (sending.current || !canCreate) return;
    const amount = draft.amount;
    const date = draft.date;
    const note = (draft.description || draft.name).trim();
    if (!note) {
      toast(locale === "en" ? "Enter an expense name or note." : "Зардлын нэр эсвэл тэмдэглэл оруулна уу.", true);
      return;
    }
    const category = CATEGORIES.find((item) => item.id === draft.category)?.name || draft.category;
    sending.current = true;
    setPending(true);
    setDraftMode(mode);
    try {
      if (!draft.projectId) {
        if (!generalEnabled) throw new Error(locale === "en" ? "Choose a project." : "Төсөл сонгоно уу.");
        const entry = { amount, date, note, category };
        const signature = JSON.stringify(entry);
        const attempt =
          attempts.current.general?.signature === signature
            ? attempts.current.general!
            : { signature, id: crypto.randomUUID() };
        attempts.current.general = attempt;
        await postGeneralExpense({ ...entry, idempotencyKey: attempt.id });
        delete attempts.current.general;
      } else {
        const entry = {
          projectId: draft.projectId,
          kind: "expenses" as const,
          amount,
          date,
          note,
          category,
        };
        const signature = JSON.stringify(entry);
        const attempt =
          attempts.current.expenses?.signature === signature
            ? attempts.current.expenses!
            : { signature, id: crypto.randomUUID() };
        attempts.current.expenses = attempt;
        await postLedgerEntry({ ...entry, idempotencyKey: attempt.id });
        delete attempts.current.expenses;
      }
      setEditorOpen(false);
      setDraft(emptyDraft());
      toast(t("toast.saved"));
      await load();
    } catch (error) {
      catchError(error, toast);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !canCreate) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const entry = {
      projectId: String(form.get("project") || ""),
      kind: "payments" as const,
      amount: form.get("amount"),
      date: form.get("date"),
      note: form.get("note"),
    };
    const signature = JSON.stringify(entry);
    const attempt =
      attempts.current.payments?.signature === signature
        ? attempts.current.payments!
        : { signature, id: crypto.randomUUID() };
    attempts.current.payments = attempt;
    sending.current = true;
    setPending(true);
    try {
      await postLedgerEntry({ ...entry, idempotencyKey: attempt.id });
      delete attempts.current.payments;
      formElement.reset();
      setPaymentOpen(false);
      toast(t("toast.saved"));
      await load();
    } catch (error) {
      catchError(error, toast);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  function onExport(rowsToExport: FinanceExpense[]) {
    const header = ["name", "project", "category", "date", "amount", "status", "type"];
    const lines = [
      header.join(","),
      ...rowsToExport.map((row) =>
        [row.name, row.project || "", row.category, row.date, row.amount, row.status, row.type]
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `finance-${todayIso()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="page">
      {!permitted ? (
        <>
          <div className="page-head">
            <h1>{labels.title}</h1>
          </div>
          <p>{locale === "mn" ? "Санхүүгийн бүртгэлд хандах эрхгүй." : "You do not have access to financial records."}</p>
        </>
      ) : null}
      {permitted && error ? (
        <p role="alert">{error}</p>
      ) : null}
      {permitted && !totals && !error ? <p role="status">{t("toast.loading")}</p> : null}

      {permitted && totals ? (
        <>
          {/* Keep aggregate project balances for payment-progress assertions without using revenue as budget. */}
          <div className="card table-wrap" style={{ marginBottom: 16 }} data-finance-balances>
            <table>
              <thead>
                <tr>
                  <th>{locale === "en" ? "Projects" : "Төслүүд"}</th>
                  <th>{locale === "en" ? "Contract" : "Гэрээ"}</th>
                  <th>{locale === "en" ? "Received" : "Орлого"}</th>
                  <th>{locale === "en" ? "Receivable" : "Авлага"}</th>
                  <th>{labels.colExpense}</th>
                  <th>{locale === "en" ? "Budget" : "Төсөв"}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.project.id}>
                    <td>
                      {row.project.name}
                      <div className="muted">{row.project.brand.name}</div>
                    </td>
                    <td>{mnt(row.contract_amount)}</td>
                    <td>{mnt(row.received)}</td>
                    <td>{mnt(row.receivable)}</td>
                    <td>{mnt(row.expense)}</td>
                    <td>{mnt(budgets.get(row.project.id) || 0)}</td>
                  </tr>
                ))}
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty">
                      {labels.empty}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <FinanceView
            labels={labels}
            expenses={expenses}
            budget={scopedBudget}
            totalExpenses={scopedExpenseTotal}
            canViewSummary={Boolean(scopedTotals)}
            canCreate={canCreate}
            canExport={canCreate}
            canRecordPayment={canCreate && writable.length > 0}
            allowedTabs={allowedTabs}
            onCreate={() => {
              setDraft(emptyDraft(writable[0]?.project.id || ""));
              setEditorOpen(true);
            }}
            onPayment={() => setPaymentOpen(true)}
            onOpen={(id) => setDetail(expenses.find((row) => row.id === id) || null)}
            onExport={onExport}
          />
        </>
      ) : null}

      {editorOpen ? (
        <Modal title={editorCopy.title} onClose={() => setEditorOpen(false)}>
          <ExpenseEditor
            labels={editorCopy}
            draft={draft}
            projects={writable.map((row) => ({ id: row.project.id, name: row.project.name }))}
            categories={CATEGORIES}
            saving={pending}
            requireProject={!generalEnabled}
            onChange={setDraft}
            onAttach={() =>
              toast(
                locale === "en"
                  ? "Ledger attachments are not available here. Use Purchases receipt upload on Equipment."
                  : "Энд баримт хавсаргах боломжгүй. Баримтыг Төхөөрөмж → Худалдан авалт хэсэгт оруулна.",
                true,
              )
            }
            onSave={() => void postExpense("draft")}
            onSubmit={() => void postExpense("submit")}
            onClose={() => setEditorOpen(false)}
          />
          {draftMode === "draft" ? null : null}
        </Modal>
      ) : null}

      {paymentOpen ? (
        <Modal title={labels.addPayment} onClose={() => setPaymentOpen(false)}>
          <form className="fin-payment card" onSubmit={submitPayment} style={{ display: "grid", gap: 8 }}>
            <h2>Төлбөр</h2>
            <select name="project" required>
              {writable.map((row) => (
                <option key={row.project.id} value={row.project.id}>
                  {row.project.name}
                </option>
              ))}
            </select>
            <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Дүн" />
            <input name="date" type="date" required defaultValue={todayIso()} />
            <input name="note" placeholder="Тайлбар" />
            <button className="btn" type="submit" disabled={pending || !writable.length}>
              Бүртгэх
            </button>
          </form>
        </Modal>
      ) : null}

      {detail ? (
        <Modal title={detail.name} onClose={() => setDetail(null)}>
          <div style={{ display: "grid", gap: 8 }}>
            <p>
              <strong>{labels.colProject}:</strong> {detail.project || labels.general}
            </p>
            <p>
              <strong>{labels.colAmount}:</strong> {mnt(detail.amount)}
            </p>
            <p>
              <strong>{labels.colDate}:</strong> {detail.date}
            </p>
            <p>
              <strong>{labels.colStatus}:</strong> {labels[detail.status]}
            </p>
            <p className="muted">{detail.category}</p>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
