import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useApp } from "../App";

type Note = { id: string; message: string; url: string; read: boolean; created_at: string };

export function NotificationsPage() {
  const { toast } = useApp();
  const [rows, setRows] = useState<Note[]>([]);
  async function load() {
    setRows((await api<{ results: Note[] }>("/notifications/")).results);
  }
  useEffect(() => { load(); }, []);
  return (
    <div className="page">
      <div className="page-head">
        <h1>Мэдэгдэл</h1>
        <button className="btn ghost" onClick={async () => { await api("/notifications/read-all/", { method: "POST", body: {} }); toast("Бүгдийг уншсан."); load(); }}>Бүгдийг уншсан</button>
      </div>
      <div className="card">
        {rows.length === 0 && <div className="empty">Мэдэгдэл алга.</div>}
        {rows.map((row) => (
          <p key={row.id} style={{ opacity: row.read ? 0.6 : 1 }}>
            {row.url ? <Link to={row.url}>{row.message}</Link> : row.message}
            <span className="muted"> · {row.created_at.slice(0, 16).replace("T", " ")}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
