import { useEffect, useMemo, useState } from "react";
import { api, download } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";

const kinds = [
  ["projects", "Төсөл"],
  ["tasks", "Ажил"],
  ["employees", "Ажилтан"],
  ["brands", "Брэнд"],
  ["finance", "Санхүү"],
  ["combined", "Нэгдсэн"],
];

export function ReportsPage() {
  const { toast } = useApp();
  const { brand, isAll, matches } = useBrand();
  const [kind, setKind] = useState("finance");
  const [header, setHeader] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [projectNames, setProjectNames] = useState<Set<string>>(new Set());

  useEffect(() => {
    api<{ results: { name: string; brand: { name: string } }[] }>("/projects/").then((data) => {
      setProjectNames(new Set(data.results.filter((row) => matches(row.brand.name)).map((row) => row.name)));
    });
  }, [matches]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api<{ header: string[]; rows: string[][] }>(`/reports/${kind}/`);
        if (cancelled) return;
        setHeader(data.header);
        setRows(data.rows);
      } catch (error) { if (!cancelled) catchError(error, toast); }
    })();
    return () => { cancelled = true; };
  }, [kind, matches, toast]);

  const visible = useMemo(() => {
    if (isAll) return rows;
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
    if (isAll) {
      download(`/reports/${kind}/?format=${format === "xlsx" ? "xlsx" : "pdf"}`, `memento-${kind}.${format === "xlsx" ? "xlsx" : "pdf"}`).catch((error) => catchError(error, toast));
      return;
    }
    const lines = [header, ...visible].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","));
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `memento-${kind}-${brand}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="page">
      <div className="page-head">
        <div><p className="muted">Эрхийн хүрээний өгөгдөл{isAll ? "" : ` · ${brand}`}</p><h1>Тайлан</h1></div>
        <div className="toolbar">
          <button className="btn ghost" onClick={() => exportVisible("xlsx")}>{isAll ? "Excel" : "CSV"}</button>
          {isAll && <button className="btn ghost" onClick={() => download(`/reports/${kind}/?format=pdf`, `memento-${kind}.pdf`).catch((error) => catchError(error, toast))}>PDF</button>}
        </div>
      </div>
      <div className="toolbar">
        {kinds.map(([value, label]) => (
          <button key={value} className={`btn ${kind === value ? "" : "ghost"}`} onClick={() => setKind(value)}>{label}</button>
        ))}
      </div>
      <div className="card table-wrap">
        {visible.length === 0 ? <div className="empty">Энэ брэндийн тайлангийн мөр алга.</div> : (
          <table>
            <thead><tr>{header.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
            <tbody>{visible.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
