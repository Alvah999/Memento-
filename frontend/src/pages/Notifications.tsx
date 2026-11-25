import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { listNotifications, markNotificationsRead, type NotificationRow } from "../lib/data";
import { catchError, useApp } from "../App";
import { EmptyState, PageHeader, Skeleton } from "../ui";

export function NotificationsPage() {
  const { toast } = useApp();
  const [rows, setRows] = useState<NotificationRow[] | null>(null);

  async function load() {
    setRows((await listNotifications()).results);
  }

  useEffect(() => {
    load().catch((error) => catchError(error, toast));
  }, [toast]);

  if (!rows) {
    return (
      <div className="page">
        <PageHeader title="Мэдэгдэл" />
        <Skeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader title="Мэдэгдэл" lede="Workspace alerts and mentions">
        <button
          className="btn ghost"
          onClick={async () => {
            try {
              await markNotificationsRead();
              toast("Бүгдийг уншсан.");
              load();
            } catch (error) {
              catchError(error, toast);
            }
          }}
        >
          Бүгдийг уншсан
        </button>
      </PageHeader>
      <div className="card">
        {rows.length === 0 && <EmptyState title="Мэдэгдэл алга." hint="Approvals and task updates will show here." />}
        {rows.map((row) => (
          <div key={row.id} className={`notif-row ${row.read ? "read" : "unread"}`}>
            <div>
              {row.url ? <Link to={row.url}>{row.message}</Link> : row.message}
            </div>
            <span className="muted">{row.created_at.slice(0, 16).replace("T", " ")}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
