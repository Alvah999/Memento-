import { useEffect, useState } from "react";
import { useLocale } from "../lib/i18n";
import { dataBackend } from "../lib/supabase/client";
import { readDashboardNote, saveDashboardNote } from "../lib/workspace";

/** Personal notes previously hosted on Dashboard; kept on Settings so storage/API stay intact. */
export function PersonalNote({ owner }: { owner: string }) {
  const { t } = useLocale();
  const [body, setBody] = useState("");
  const [baseline, setBaseline] = useState("");
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const key = "mementos.dashboard." + owner;
  const native = dataBackend() === "supabase";
  useEffect(() => {
    let live = true;
    readDashboardNote().then((note) => {
      if (!live) return;
      let previous = "";
      try { previous = JSON.parse(localStorage.getItem(key) || "{}").notes || ""; } catch { /* Invalid local settings. */ }
      setBody(note?.body ?? previous);
      setBaseline(note?.body ?? (native ? "" : previous));
      setVersion(note?.version ?? 0);
      setLoaded(true);
    }).catch((reason) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [key, native]);
  useEffect(() => {
    if (!loaded || body === baseline) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      setSaving(true);
      setError("");
      try {
        if (native) {
          const next = await saveDashboardNote(body, version);
          if (!live) return;
          setVersion(next);
        } else {
          localStorage.setItem(key, JSON.stringify({ notes: body }));
        }
        if (live) setBaseline(body);
      } catch (reason) {
        if (live) setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        if (live) setSaving(false);
      }
    }, 700);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [body, baseline, loaded, native, key, version]);
  const status = !loaded
    ? t("toast.loading")
    : error
      ? ""
      : saving || body !== baseline
        ? t("toast.loading")
        : baseline
          ? t("projects.draftSaved")
          : "";
  return (
    <section className="panel-surface workspace-history">
      <h2>{t("dashboard.notes")}</h2>
      {error && <p role="alert">{error}</p>}
      <textarea
        className="mementos-notes"
        value={body}
        disabled={!loaded}
        maxLength={12000}
        placeholder={t("dashboard.notesPlaceholder")}
        aria-label={t("dashboard.notes")}
        onChange={(event) => setBody(event.target.value)}
      />
      <small className="muted" role="status">{status}</small>
    </section>
  );
}
