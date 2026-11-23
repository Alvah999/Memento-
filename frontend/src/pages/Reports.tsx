import { useEffect, useState } from "react";
import { api, download } from "../api";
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
  const [kind, setKind] = useState("finance");
  const [header, setHeader] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);

  useEffect(() => {
    preview("finance");
  }, []);

  async function preview(next = kind) {
    try {
      const data = await api<{ header: string[]; rows: string[][] }>(`/reports/${next}/`);
      setHeader(data.header);
      setRows(data.rows);
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div><p className="muted">Эрхийн хүрээний өгөгдөл</p><h1>Тайлан</h1></div>
        <div className="toolbar">
          <button className="btn ghost" onClick={() => download(`/reports/${kind}/?format=xlsx`, `memento-${kind}.xlsx`).catch((error) => catchError(error, toast))}>Excel</button>
          <button className="btn ghost" onClick={() => download(`/reports/${kind}/?format=pdf`, `memento-${kind}.pdf`).catch((error) => catchError(error, toast))}>PDF</button>
        </div>
      </div>
      <div className="toolbar">
        {kinds.map(([value, label]) => (
          <button key={value} className={`btn ${kind === value ? "" : "ghost"}`} onClick={() => { setKind(value); preview(value); }}>{label}</button>
        ))}
      </div>
      <div className="card table-wrap">
        {rows.length === 0 ? <div className="empty">Төрөл сонгоход урьдчилан харна.</div> : (
          <table>
            <thead><tr>{header.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
