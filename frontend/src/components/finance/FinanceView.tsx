import { useState } from "react";
import { Plus, Search, Receipt, Download } from "lucide-react";
import "./finance-view.css";

export type FinanceTab = "projects" | "general" | "receipts" | "requests";

export type FinanceExpense = {
  id: string;
  name: string;
  project?: string;
  category: string;
  amount: number;
  date: string;
  status: "approved" | "pending" | "rejected" | "draft";
  type: FinanceTab;
};

export type FinanceLabels = {
  title: string;
  export: string;
  addExpense: string;
  addPayment: string;
  budget: string;
  totalExpenses: string;
  remaining: string;
  tabProjects: string;
  tabGeneral: string;
  tabReceipts: string;
  tabRequests: string;
  search: string;
  month: string;
  allStatuses: string;
  approved: string;
  pending: string;
  rejected: string;
  draft: string;
  sortDate: string;
  sortName: string;
  sortAmount: string;
  colExpense: string;
  colProject: string;
  colDate: string;
  colAmount: string;
  colStatus: string;
  general: string;
  empty: string;
  tabsAria: string;
};

type Props = {
  labels: FinanceLabels;
  expenses: FinanceExpense[];
  budget: number;
  totalExpenses: number;
  canViewSummary: boolean;
  canCreate: boolean;
  canExport: boolean;
  canRecordPayment?: boolean;
  allowedTabs: FinanceTab[];
  onCreate: () => void;
  onPayment?: () => void;
  onOpen: (id: string) => void;
  onExport: (rows: FinanceExpense[]) => void;
};

function money(value: number) {
  return `${new Intl.NumberFormat("mn-MN").format(value)} ₮`;
}

function dateLabel(value: string) {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return `${value.slice(2, 4)}.${value.slice(5, 7)}.${value.slice(8, 10)}`;
  }
  return value;
}

export function FinanceView(props: Props) {
  const labels = props.labels;
  const [tab, setTab] = useState<FinanceTab>(props.allowedTabs[0] ?? "projects");
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("date");

  const activeTab = props.allowedTabs.includes(tab) ? tab : props.allowedTabs[0];
  const remaining = props.budget - props.totalExpenses;

  const statusLabel = {
    approved: labels.approved,
    pending: labels.pending,
    rejected: labels.rejected,
    draft: labels.draft,
  };

  const tabs: { id: FinanceTab; label: string }[] = [
    { id: "projects", label: labels.tabProjects },
    { id: "general", label: labels.tabGeneral },
    { id: "receipts", label: labels.tabReceipts },
    { id: "requests", label: labels.tabRequests },
  ];

  const rows = props.expenses
    .filter((expense) => expense.type === activeTab)
    .filter((expense) =>
      `${expense.name} ${expense.project ?? ""} ${expense.category}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .filter((expense) => !month || expense.date.startsWith(month))
    .filter((expense) => status === "all" || expense.status === status)
    .sort((a, b) => {
      if (sort === "amount") return b.amount - a.amount;
      if (sort === "name") return a.name.localeCompare(b.name);
      return b.date.localeCompare(a.date);
    });

  return (
    <section className="fin-page">
      <header className="fin-header">
        <h1>{labels.title}</h1>
        <div className="fin-actions">
          {props.canExport ? (
            <button type="button" className="fin-button" onClick={() => props.onExport(rows)}>
              <Download size={16} /> {labels.export}
            </button>
          ) : null}
          {props.canRecordPayment && props.onPayment ? (
            <button type="button" className="fin-button" onClick={props.onPayment}>
              {labels.addPayment}
            </button>
          ) : null}
          {props.canCreate ? (
            <button type="button" className="fin-button primary" onClick={props.onCreate}>
              <Plus size={17} /> {labels.addExpense}
            </button>
          ) : null}
        </div>
      </header>

      {props.canViewSummary ? (
        <div className="fin-summary">
          <article className="fin-stat">
            <span>{labels.budget}</span>
            <strong>{money(props.budget)}</strong>
          </article>
          <article className="fin-stat">
            <span>{labels.totalExpenses}</span>
            <strong>{money(props.totalExpenses)}</strong>
          </article>
          <article className="fin-stat">
            <span>{labels.remaining}</span>
            <strong className={remaining >= 0 ? "positive" : "negative"}>{money(remaining)}</strong>
          </article>
        </div>
      ) : null}

      <nav className="fin-tabs" aria-label={labels.tabsAria}>
        {tabs
          .filter((item) => props.allowedTabs.includes(item.id))
          .map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={activeTab === item.id}
              className={activeTab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
      </nav>

      <div className="fin-toolbar">
        <label className="fin-search">
          <Search size={16} />
          <input
            placeholder={labels.search}
            aria-label={labels.search}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>

        <input
          type="month"
          aria-label={labels.month}
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />

        <select value={status} aria-label={labels.allStatuses} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">{labels.allStatuses}</option>
          <option value="approved">{labels.approved}</option>
          <option value="pending">{labels.pending}</option>
          <option value="rejected">{labels.rejected}</option>
          <option value="draft">{labels.draft}</option>
        </select>

        <select value={sort} aria-label={labels.sortDate} onChange={(event) => setSort(event.target.value)}>
          <option value="date">{labels.sortDate}</option>
          <option value="name">{labels.sortName}</option>
          <option value="amount">{labels.sortAmount}</option>
        </select>
      </div>

      <div className="fin-table-scroll">
        <table className="fin-table">
          <thead>
            <tr>
              <th>{labels.colExpense}</th>
              <th>{labels.colProject}</th>
              <th>{labels.colDate}</th>
              <th>{labels.colAmount}</th>
              <th>{labels.colStatus}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((expense) => (
              <tr key={expense.id} data-expense-id={expense.id}>
                <td>
                  <button type="button" className="fin-name" onClick={() => props.onOpen(expense.id)}>
                    <Receipt size={18} />
                    <span>{expense.name}</span>
                  </button>
                </td>
                <td>{expense.project || labels.general}</td>
                <td>{dateLabel(expense.date)}</td>
                <td className="fin-amount">{money(expense.amount)}</td>
                <td>
                  <span className={`fin-badge ${expense.status}`}>{statusLabel[expense.status]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <div className="fin-empty">{labels.empty}</div> : null}
      </div>
    </section>
  );
}
