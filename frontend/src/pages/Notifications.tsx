import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listNotifications, markNotificationsRead, type NotificationRow } from "../lib/data";
import { mn } from "../lib/mn";
import { catchError, useApp } from "../App";

export function NotificationsPage() {
  const { toast } = useApp();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  async function load() {
    setRows((await listNotifications()).results);
  }
  useEffect(() => {
    load().catch((error) => catchError(error, toast));
  }, []);
  return (
    <div className="page">
      <div className="page-head">
        <h1>{mn.nav.notifications}</h1>
        <button
          className="btn ghost"
          onClick={async () => {
            try {
              await markNotificationsRead();
              toast(mn.action.readAll);
              load();
            } catch (error) {
              catchError(error, toast);
            }
          }}
        >
          {mn.action.readAll}
        </button>
      </div>
      <div className="card">
        {rows.length === 0 && <div className="empty">{mn.empty.notifications}</div>}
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
