import { useEffect, useMemo, useState } from "react";
import { useBrand } from "../brand";
import { workspaceDirectory, type WorkspacePerson } from "../lib/workspace";
import { mn, roleLabel } from "../lib/mn";
import { useT } from "../lib/i18n";

export function PeoplePage() {
  const t = useT();
  const { matches, isAll } = useBrand();
  const [rows, setRows] = useState<WorkspacePerson[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let current = true;
    workspaceDirectory().then((data) => { if (current) setRows(data); }).catch((reason) => {
      if (current) setError(reason instanceof Error ? reason.message : mn.toast.error);
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, []);

  const visible = useMemo(() => rows.filter((row) =>
    (isAll || row.brands.some(matches)) &&
    [row.name, row.position, ...row.brands].some((field) => field.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  ), [rows, query, matches, isAll]);

  return (
    <div className="page">
      <div className="page-head"><h1>{t("nav.people")}</h1></div>
      <input aria-label={t("nav.search")} placeholder={t("nav.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
      {loading && <p role="status">{t("toast.loading")}</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && !visible.length && <p className="empty">{t("empty.people")}</p>}
      <div className="panel-surface">
        {visible.map((row) => (
          <div className="workspace-person" key={row.id}>
            <button className="workspace-person-summary" type="button" aria-expanded={selected === row.id}
              onClick={() => setSelected(selected === row.id ? null : row.id)}>
              <span className="mementos-person-avatar" aria-hidden="true">{row.name.trim().slice(0, 1).toUpperCase() || "—"}</span>
              <strong>{row.name || "—"}</strong>
              <span>{row.position || "—"}</span>
              <span className="muted">{row.brands.join(", ") || "—"}</span>
            </button>
            {selected === row.id && <div className="toolbar workspace-person-details">
              <span>{roleLabel[row.role] || row.role}</span>
              <span>{t("nav.brand")} · {row.brands.join(", ") || "—"}</span>
              <span>{t("nav.tasks")} · {row.open_tasks}</span>
            </div>}
          </div>
        ))}
      </div>
    </div>
  );
}
