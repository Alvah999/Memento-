import { useEffect, useMemo, useState } from "react";
import { api, download } from "../api";
import { useBrand } from "../brand";
import { dataBackend } from "../lib/supabase/client";
import { getReportTable, listProjects } from "../lib/data";
import { mn } from "../lib/mn";
import { catchError, useApp } from "../App";

const kinds = [
  ["projects", mn.nav.projects],
  ["tasks", mn.nav.tasks],
  ["employees", mn.label.employees],
  ["brands", mn.nav.brand],
  ["finance", mn.nav.finance],
  ["combined", mn.label.combined],
  ["workload", mn.nav.workload],
] as const;

export function ReportsPage() {
  const { me, toast } = useApp();
  const finance = Boolean(me?.permissions.finance);
  const { brand, isAll, matches } = useBrand();
  const reportKinds = finance
    ? [...kinds, ["personal", mn.label.personal] as [string, string]]
    : [["personal", mn.label.personal] as [string, string]];
  const [kind, setKind] = useState(finance ? "finance" : "personal");
  const [header, setHeader] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [projectNames, setProjectNames] = useState<Set<string>>(new Set());

  useEffect(() => {
    listProjects()
      .then((rows) => {
        setProjectNames(new Set(rows.filter((row) => matches(row.brand.name)).map((row) => row.name)));
      })
      .catch((error) => catchError(error, toast));
  }, [matches, toast]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (kind === "workload") {
          if (dataBackend() === "supabase") {
            if (cancelled) return;
            setHeader([mn.nav.workload]);
            setRows([["Django"]]);
            return;
          }
          const now = new Date();
          const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
          const params = new URLSearchParams({ granularity: "month", anchor });
          if (!isAll) params.set("brand", brand);
          const data = await api<{
            rows: { person: { name: string }; totals: { projects: number; tasks: number; effort_hours: string; workload_percent: number | null } }[];
          }>(`/workload/?${params}`);
          if (cancelled) return;
          setHeader(["Хүн", mn.nav.projects, mn.nav.tasks, "Цаг", "%"]);
          setRows(
            data.rows.map((row) => [
              row.person.name,
              String(row.totals.projects),
              String(row.totals.tasks),
              row.totals.effort_hours,
              row.totals.workload_percent === null ? mn.label.unknown : String(row.totals.workload_percent),
            ]),
          );
          return;
        }
        const data = await getReportTable(kind);
        if (cancelled) return;
        setHeader(data.header);
        setRows(data.rows);
      } catch (error) { if (!cancelled) catchError(error, toast); }
    })();
    return () => { cancelled = true; };
  }, [kind, matches, toast, isAll, brand]);

  const visible = useMemo(() => {
    if (isAll || kind === "workload" || kind === "personal") return rows;
    const brandIndex = header.findIndex((cell) => cell === "Брэнд");
    if (brandIndex >= 0) {
      return rows.filter((row) => String(row[brandIndex] || "").trim().toLowerCase() === brand.toLowerCase());
    }
    if (kind === "projects" || kind === "finance") {
      return rows.filter((row) => projectNames.has(String(row[0] || "")));
    }
    if (kind === "tasks") {
      return rows.filter((row) => projectNames.has(String(row[1] || "")));
    }
    if (kind === "combined") {
      return rows.filter((row) => String(row[3] || "").trim().toLowerCase() === brand.toLowerCase() || projectNames.has(String(row[1] || "")));
    }
    return rows;
  }, [rows, header, isAll, brand, kind, projectNames]);

  function exportVisible(format: "xlsx" | "csv") {
    const useClientCsv = !isAll || kind === "workload" || kind === "personal";
    if (!useClientCsv) {
      download(`/reports/${kind}/?format=${format === "xlsx" ? "xlsx" : "pdf"}`, `memento-${kind}.${format === "xlsx" ? "xlsx" : "pdf"}`).catch((error) => catchError(error, toast));
      return;
    }
    const lines = [header, ...visible].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","));
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `memento-${kind}-${isAll ? "all" : brand}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{mn.nav.reports}{isAll ? "" : ` · ${brand}`}</h1>
        <div className="toolbar">
          <button className="btn ghost" onClick={() => exportVisible("xlsx")}>{isAll && kind !== "workload" && kind !== "personal" ? "Excel" : "CSV"}</button>
          {isAll && kind !== "workload" && kind !== "personal" && (
            <button className="btn ghost" onClick={() => download(`/reports/${kind}/?format=pdf`, `memento-${kind}.pdf`).catch((error) => catchError(error, toast))}>PDF</button>
          )}
        </div>
      </div>
      <div className="toolbar">
        {reportKinds.map(([value, label]) => (
          <button key={value} className={`btn ${kind === value ? "" : "ghost"}`} onClick={() => setKind(value)}>{label}</button>
        ))}
      </div>
      <div className="card table-wrap">
        {visible.length === 0 ? <div className="empty">{mn.empty.reports}</div> : (
          <table>
            <thead><tr>{header.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
            <tbody>{visible.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
