import { WorkTypeIcon, workKindFromUrl } from "../components/WorkTypeIcon";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listNotifications, markNotificationsRead, type NotificationRow } from "../lib/data";
import { useLocale } from "../lib/i18n";
import { catchError, useApp } from "../App";
import { formatYyMmDdTime } from "../lib/displayDate";

export function NotificationsPage() {
  const { toast } = useApp();
  const { locale, t } = useLocale();
  const navigate = useNavigate();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [unread, setUnread] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const result = await listNotifications();
      setRows(result.results);
      setUnread(result.unread);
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

  async function acknowledge(id?: string, url?: string) {
    setBusy(true);
    try {
      await markNotificationsRead(id);
      window.dispatchEvent(new Event("mementos:notifications-read"));
      if (url) navigate(url);
      else await load();
    } catch (reason) {
      catchError(reason, toast);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("nav.notifications")}</h1>
        <button
          className="btn ghost"
          disabled={loading || busy || unread === 0}
          onClick={() => void acknowledge()}
        >
          {t("action.readAll")}
        </button>
      </div>
      <div className="card">
        {loading ? <div className="empty" role="status">{t("toast.loading")}</div> : null}
        {error ? <div className="mementos-form-error" role="alert">
          {error} <button className="btn ghost" onClick={() => void load()}>{locale === "mn" ? "Дахин оролдох" : "Try again"}</button>
        </div> : null}
        {!loading && !error && rows.length === 0 && <div className="empty">{t("empty.notifications")}</div>}
        {!loading &&
          !error &&
          rows.map((row) => (
            <p key={row.id} className="notification-row" data-read={row.read}>
              <WorkTypeIcon kind={workKindFromUrl(row.url) ?? ""}/> {row.url && row.url.startsWith("/") && !row.url.startsWith("//") ? <Link to={row.url} onClick={(event) => {
                if (row.read || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (!busy) void acknowledge(row.id, row.url);
              }}>{row.message}</Link> : row.message}
              <span className="muted"> · {formatYyMmDdTime(row.created_at)}</span>
              {!row.read && <button type="button" className="btn ghost" disabled={busy} onClick={() => void acknowledge(row.id)}>
                {locale === "mn" ? "Уншсан гэж тэмдэглэх" : "Mark as read"}
              </button>}
            </p>
          ))}
      </div>
    </div>
  );
}
