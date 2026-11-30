import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { mnt } from "../api";
import { useBrand } from "../brand";
import {
  getDashboardSummary,
  getFinanceSummary,
  listProjects,
  listTasks,
  type DashboardSummary,
  type ProjectListRow,
  type TaskListRow,
} from "../lib/data";
import { mn, taskStatus } from "../lib/mn";
import { Status } from "../ui";
import { useApp } from "../App";

type FinanceRow = {
  project: { brand: { name: string } };
  contract_amount: string;
  received: string;
  receivable: string;
  expense: string;
  profit: string;
};

export function DashboardPage() {
  const { me } = useApp();
  const { matches, isAll, brand } = useBrand();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [tasks, setTasks] = useState<TaskListRow[]>([]);
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [financeRows, setFinanceRows] = useState<FinanceRow[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  type WidgetId = "projects" | "tasks" | "approvals" | "finance" | "brands" | "upcoming" | "notes";
  const defaults: WidgetId[] = ["projects", "tasks", "approvals", "finance", "brands", "upcoming", "notes"];
  const [widgets, setWidgets] = useState<WidgetId[]>(defaults);
  const [hiddenWidgets, setHiddenWidgets] = useState<WidgetId[]>([]);
  const [wideWidgets, setWideWidgets] = useState<WidgetId[]>(["brands", "upcoming"]);
  const [customizing, setCustomizing] = useState(false);
  const [dragId, setDragId] = useState<WidgetId | null>(null);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!me) return;
    try {
      const saved = JSON.parse(localStorage.getItem(`mementos.dashboard.${me.id}`) || "{}") as {
        order?: WidgetId[]; hidden?: WidgetId[]; wide?: WidgetId[]; notes?: string;
      };
      setWidgets(saved.order ? [...new Set([...saved.order.filter((id) => defaults.includes(id)), ...defaults])] : defaults);
      setHiddenWidgets(saved.hidden?.filter((id) => defaults.includes(id)) || []);
      setWideWidgets(saved.wide?.filter((id) => defaults.includes(id)) || ["brands", "upcoming"]);
      setNotes(saved.notes || "");
    } catch { setWidgets(defaults); setHiddenWidgets([]); setWideWidgets(["brands", "upcoming"]); setNotes(""); }
  }, [me?.id]);

  function persistDashboard(order: WidgetId[], hidden: WidgetId[], wide: WidgetId[], nextNotes = notes) {
    if (!me) return;
    try {
      localStorage.setItem(
        `mementos.dashboard.${me.id}`,
        JSON.stringify({ order, hidden, wide, notes: nextNotes }),
      );
    } catch {
      /* Browser storage may be disabled. */
    }
  }
  function saveWidgets(order: WidgetId[], hidden: WidgetId[], wide: WidgetId[]) {
    setWidgets(order);
    setHiddenWidgets(hidden);
    setWideWidgets(wide);
    persistDashboard(order, hidden, wide);
  }
  function saveNotes(value: string) {
    setNotes(value);
    persistDashboard(widgets, hiddenWidgets, wideWidgets, value);
  }
  function moveWidget(id: WidgetId, target: WidgetId) {
    if (id === target) return;
    const from = widgets.indexOf(id);
    const to = widgets.indexOf(target);
    if (from < 0 || to < 0) return;
    const next = widgets.filter((item) => item !== id);
    // Dropping onto a later widget should land at that slot (after removal, insert after the preceding item).
    const insertAt = from < to ? next.indexOf(target) + 1 : next.indexOf(target);
    next.splice(Math.max(0, insertAt), 0, id);
    saveWidgets(next, hiddenWidgets, wideWidgets);
  }
  function moveWidgetByStep(id: WidgetId, step: -1 | 1) {
    const from = widgets.indexOf(id);
    const to = from + step;
    if (from < 0 || to < 0 || to >= widgets.length) return;
    const next = [...widgets];
    [next[from], next[to]] = [next[to], next[from]];
    saveWidgets(next, hiddenWidgets, wideWidgets);
  }


  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    (async () => {
      try {
        const [summary, taskRows, projectRows] = await Promise.all([
          getDashboardSummary(),
          listTasks({ mine: me.role === "employee", me }),
          listProjects(),
        ]);
        if (cancelled) return;
        setData(summary);
        setTasks(taskRows);
        setProjects(projectRows);
        if (me.permissions.finance) {
          const finance = await getFinanceSummary();
          if (!cancelled) setFinanceRows(finance.projects);
        }
      } catch (reason) {
        if (!cancelled) {
          setLoadError(reason instanceof Error ? reason.message : mn.toast.error);
          setData(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [me]);

  const scopedTasks = useMemo(() => tasks.filter((row) => matches(row.project.brand)), [tasks, matches]);
  const scopedProjects = useMemo(() => projects.filter((row) => matches(row.brand.name)), [projects, matches]);
  const upcoming = useMemo(() => {
    if (isAll) return data?.upcoming || [];
    return scopedTasks
      .filter((row) => row.status !== "done")
      .sort((a, b) => a.due_date.localeCompare(b.due_date))
      .slice(0, 8)
      .map((row) => ({ id: row.id, title: row.title, due_date: row.due_date, status: row.status, assignee: row.assignee }));
  }, [isAll, data, scopedTasks]);

  const taskCounts = useMemo(() => {
    if (isAll && data) {
      const counts: Record<string, number> = { overdue: data.tasks.overdue || 0 };
      for (const key of Object.keys(taskStatus)) counts[key] = data.tasks[key] || 0;
      return counts;
    }
    const counts: Record<string, number> = { overdue: 0 };
    for (const key of Object.keys(taskStatus)) counts[key] = 0;
    for (const row of scopedTasks) {
      counts[row.status] = (counts[row.status] || 0) + 1;
      if (row.overdue && row.status !== "done") counts.overdue += 1;
    }
    return counts;
  }, [isAll, data, scopedTasks]);

  const finance = useMemo(() => {
    if (!me?.permissions.finance) return null;
    if (isAll) return data?.finance || null;
    const scoped = financeRows.filter((row) => matches(row.project.brand.name));
    return {
      contract_amount: String(scoped.reduce((sum, row) => sum + Number(row.contract_amount || 0), 0)),
      received: String(scoped.reduce((sum, row) => sum + Number(row.received || 0), 0)),
      receivable: String(scoped.reduce((sum, row) => sum + Number(row.receivable || 0), 0)),
      expense: String(scoped.reduce((sum, row) => sum + Number(row.expense || 0), 0)),
      profit: String(scoped.reduce((sum, row) => sum + Number(row.profit || 0), 0)),
    };
  }, [me?.permissions.finance, isAll, data, financeRows, matches]);

  const brandRows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of scopedProjects) {
      counts.set(row.brand.name, (counts.get(row.brand.name) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [scopedProjects]);

  if (!me) return <div className="page" role="status">{mn.toast.loading}</div>;
  if (loading) return <div className="page" role="status">{mn.toast.loading}</div>;
  if (loadError) {
    return (
      <div className="page">
        <div className="page-head"><h1>{mn.nav.dashboard}</h1></div>
        <div className="card mementos-form-error" role="alert">{loadError}</div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="page">
        <div className="page-head"><h1>{mn.nav.dashboard}</h1></div>
        <div className="card empty">Өгөгдөл алга.</div>
      </div>
    );
  }
  const activeProjects = isAll ? data.projects.active : scopedProjects.filter((row) => row.status === "in_progress").length;
  const openTasks = Object.entries(taskCounts).reduce((sum, [key, value]) => (key === "done" || key === "overdue" ? sum : sum + value), 0);

  const permitted: WidgetId[] = defaults.filter((id) => id !== "finance" || !!me.permissions.finance);
  const cards: Record<WidgetId, { label: string; content: ReactNode; link?: string }> = {
    projects: {
      label: mn.nav.projects, link: "/projects",
      content: <div className="mementos-widget-value">{activeProjects}</div>,
    },
    tasks: {
      label: mn.nav.tasks, link: "/tasks",
      content: <div className="mementos-widget-value">{openTasks}</div>,
    },
    approvals: {
      label: mn.nav.approvals, link: "/approvals",
      content: <div className="mementos-widget-value">{isAll ? data.approvals_pending : taskCounts.in_review || 0}</div>,
    },
    finance: {
      label: mn.label.receivable, link: "/reports",
      content: <div className="mementos-widget-value">{finance ? mnt(finance.receivable) : "—"}</div>,
    },
    brands: {
      label: mn.nav.brand, link: "/brands",
      content: brandRows.length ? <div className="mementos-widget-list">
        {brandRows.map(([name, count]) => <div key={name}><strong>{name}</strong><span>{count} төсөл</span></div>)}
      </div> : <div className="empty">{mn.empty.projects}</div>,
    },
    upcoming: {
      label: "Ойрын хугацаа", link: "/tasks",
      content: upcoming.length ? <div className="mementos-widget-list">
        {upcoming.slice(0, 6).map((row) => <div key={row.id}>
          <Link to={`/tasks?task=${row.id}`}>{row.title}</Link><span>{row.due_date}</span>
        </div>)}
      </div> : <div className="empty">{mn.empty.tasks}</div>,
    },
    notes: {
      label: "Тэмдэглэл",
      content: (
        <textarea
          className="mementos-notes"
          value={notes}
          placeholder="Хувийн тэмдэглэл…"
          aria-label="Хувийн тэмдэглэл"
          onChange={(event) => saveNotes(event.target.value)}
        />
      ),
    },
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><p className="lede">MEMENTOS WORKSPACE</p><h1>{mn.nav.dashboard}{!isAll ? ` · ${brand}` : ""}</h1></div>
        <button className="btn ghost" type="button" onClick={() => setCustomizing(!customizing)}>
          {customizing ? "Дуусгах" : "⚙ Самбар тохируулах"}
        </button>
      </div>
      {customizing && <div className="mementos-dashboard-tools">
        <strong>Виджетүүд</strong>
        <p className="muted">Чирж зөөх, томруулах эсвэл нуух боломжтой.</p>
        <div className="mementos-widget-library">
          {permitted.map((id) => <button key={id} className="btn ghost" type="button"
            onClick={() => saveWidgets(widgets, hiddenWidgets.includes(id) ? hiddenWidgets.filter((entry) => entry !== id) : [...hiddenWidgets, id], wideWidgets)}>
            {hiddenWidgets.includes(id) ? "+ " : "✓ "}{cards[id].label}
          </button>)}
          <button className="btn ghost" type="button" onClick={() => saveWidgets(defaults, [], ["brands", "upcoming"])}>Анхны байдал</button>
        </div>
      </div>}
      <div className="mementos-dashboard-grid">
        {widgets.filter((id) => permitted.includes(id) && !hiddenWidgets.includes(id)).map((id) => (
          <section key={id} className={`mementos-dashboard-widget ${wideWidgets.includes(id) ? "wide" : ""}`}
            draggable={customizing} onDragStart={() => setDragId(id)} onDragOver={(event) => { if (customizing) event.preventDefault(); }}
            onDrop={(event) => { event.preventDefault(); if (dragId) moveWidget(dragId, id); setDragId(null); }}
            onDragEnd={() => setDragId(null)}>
            <div className="mementos-widget-title">
              <h2>{cards[id].label}</h2>
              {customizing ? <div className="mementos-widget-buttons">
                <button type="button" title="Хэмжээ өөрчлөх" onClick={() => saveWidgets(widgets, hiddenWidgets, wideWidgets.includes(id) ? wideWidgets.filter((w) => w !== id) : [...wideWidgets, id])}>↔</button>
                <button type="button" title="Өмнөх" disabled={widgets.indexOf(id) === 0} onClick={() => moveWidgetByStep(id, -1)}>↑</button>
                <button type="button" title="Дараах" disabled={widgets.indexOf(id) === widgets.length-1} onClick={() => moveWidgetByStep(id, 1)}>↓</button>
                <button type="button" title="Нуух" onClick={() => saveWidgets(widgets, [...hiddenWidgets, id], wideWidgets)}>×</button>
              </div> : cards[id].link && <Link to={cards[id].link} className="mementos-widget-link">Дэлгэрэнгүй ↗</Link>}
            </div>
            {cards[id].content}
          </section>
        ))}
      </div>
    </div>
  );
}
