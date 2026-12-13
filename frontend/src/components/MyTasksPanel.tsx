import { WorkTypeIcon } from "./WorkTypeIcon";
import { Status } from "../ui";
import { formatYyMmDd } from "../lib/displayDate";
import { groupMyTasks, MY_TASK_BUCKETS, remainingLabel, type MyTaskBucket } from "../lib/taskGroups";

export type MyTaskRow = {
  id: string;
  title: string;
  status: string;
  due_date: string;
  project: { name?: string; brand?: string };
};

const LABELS: Record<"mn" | "en", Record<MyTaskBucket, string>> = {
  mn: {
    today: "Өнөөдөр",
    upcoming: "Удахгүй",
    overdue: "Хоцорсон",
    in_progress: "Хийгдэж байгаа",
    in_review: "Хяналтад",
    completed: "Дууссан",
  },
  en: {
    today: "Today",
    upcoming: "Upcoming",
    overdue: "Overdue",
    in_progress: "In Progress",
    in_review: "Under Review",
    completed: "Completed",
  },
};

/**
 * Assigned-task view grouped by Today / Upcoming / Overdue / In Progress /
 * Under Review / Completed. Rendered on the Dashboard and the Tasks workspace;
 * opening a row calls `onOpen` so the caller can show the task overlay in place.
 */
export function MyTasksPanel({
  title,
  rows,
  today,
  locale = "mn",
  onOpen,
  loading = false,
}: {
  title?: string;
  rows: MyTaskRow[];
  today: string;
  locale?: "mn" | "en";
  onOpen: (id: string) => void;
  loading?: boolean;
}) {
  const labels = LABELS[locale];
  const groups = groupMyTasks(rows, today);
  const empty = locale === "mn" ? "Оноосон ажил байхгүй." : "No assigned tasks.";

  return (
    <section className="panel-surface workspace-history">
      <div className="toolbar">
        <h2>{title || (locale === "mn" ? "Миний ажил" : "My Tasks")}</h2>
        <span className="muted">{rows.length}</span>
      </div>
      {loading && <p role="status">{locale === "mn" ? "Ачаалж байна…" : "Loading…"}</p>}
      {!loading && !rows.length && <p>{empty}</p>}
      <div className="checks">
        {MY_TASK_BUCKETS.map((bucket) => {
          const bucketRows = groups[bucket];
          return (
            <details key={bucket} open={bucketRows.length > 0}>
              <summary>
                <strong>{labels[bucket]}</strong> <span className="muted">· {bucketRows.length}</span>
              </summary>
              {bucketRows.length ? (
                <div className="mementos-widget-list" style={{ marginTop: 6 }}>
                  {bucketRows.map((row) => (
                    <div key={row.id}>
                      <button type="button" className="linkish" onClick={() => onOpen(row.id)}>
                        <strong className="mfp-typed-title"><WorkTypeIcon kind="task"/><span>{row.title}</span></strong>
                      </button>
                      <span>{[row.project?.name, row.project?.brand].filter(Boolean).join(" · ")}</span>
                      <span>{formatYyMmDd(row.due_date)} · {remainingLabel(row.due_date, today, locale)}</span>
                      <Status value={row.status} />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">—</p>
              )}
            </details>
          );
        })}
      </div>
    </section>
  );
}
