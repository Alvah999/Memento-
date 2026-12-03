import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listNotifications, markNotificationsRead, type NotificationRow } from "../lib/data";
import { useT } from "../lib/i18n";
import { catchError, useApp } from "../App";

export function NotificationsPage() {
  const { toast } = useApp();
  const t = useT();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      setRows((await listNotifications()).results);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("toast.error"));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("nav.notifications")}</h1>
        <button
          className="btn ghost"
          disabled={loading || rows.length === 0}
          onClick={async () => {
            try {
              await markNotificationsRead();
              toast(t("action.readAll"));
              void load();
            } catch (reason) {
              catchError(reason, toast);
            }
          }}
        >
          {t("action.readAll")}
        </button>
      </div>
      <div className="card">
        {loading ? <div className="empty" role="status">{t("toast.loading")}</div> : null}
        {error ? <div className="mementos-form-error" role="alert">{error}</div> : null}
        {!loading && !error && rows.length === 0 && <div className="empty">{t("empty.notifications")}</div>}
        {!loading &&
          !error &&
          rows.map((row) => (
            <p key={row.id} className="notification-row" style={{ opacity: row.read ? 0.6 : 1 }}>
              {row.url ? <Link to={row.url}>{row.message}</Link> : row.message}
              <span className="muted"> · {row.created_at.slice(0, 16).replace("T", " ")}</span>
            </p>
          ))}
      </div>
    </div>
  );
}
