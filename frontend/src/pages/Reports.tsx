import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { download } from "../api";
import { useBrand } from "../brand";
import { dataBackend } from "../lib/supabase/client";
import {
  decideWrittenReport,
  getReportTable,
  getWorkload,
  getWrittenReport,
  linkWrittenReportAttachment,
  listProjects,
  listWrittenReports,
  saveWrittenReport,
  submitWrittenReport,
  unlinkWrittenReportAttachment,
  type ProjectListRow,
  type WrittenReportDetail,
  type WrittenReportKind,
  type WrittenReportListItem,
} from "../lib/data";
import { uploadAttachmentWithProgress } from "../components/GoldenRetrieverUploader/uploadApi";
import { mn } from "../lib/mn";
import { reports as t } from "../lib/i18n/mn/reports";
import { catchError, useApp } from "../App";
import {
  canApproveCompletionReport,
  canApproveWorkReport,
  canSeeEmployeeDirectoryReport,
  canSeeReports,
  canUpdateSchedule,
  canWriteReport,
} from "../lib/authz";
import { ReportEditor } from "../components/ReportEditor";
import { Field, Modal, Status } from "../ui";
import { useLocale } from "../lib/i18n";
import { getKpiReportRating, saveKpiReportRating, type KpiReportRating } from "../lib/workspace";

function ReportKpiRating({ id }: { id: string }) {
  const { locale } = useLocale();
  const mnLocale = locale === "mn";
  const label = mnLocale ? "Гүйцэтгэлийн үнэлгээ" : "KPI rating";
  const [rating, setRating] = useState<KpiReportRating | null>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    getKpiReportRating(id).then((result) => { if (live) setRating(result); })
      .catch((reason) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [id]);
  if (rating === undefined) return error ? <p role="alert">{error}</p> : null;
  return <form className="toolbar workspace-form" onChange={() => setSaved(false)} onSubmit={async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const selected = fields.get("rating"), scope = fields.get("scope");
    if ((selected !== "positive" && selected !== "negative") || (scope !== "staff" && scope !== "project")) return;
    setBusy(true); setError("");
    try { await saveKpiReportRating(id, { rating: selected, scope }); setSaved(true); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  }}>
    <label>{label}<select name="rating" defaultValue={rating?.rating || ""} required>
      <option value="">—</option><option value="positive">{mnLocale ? "Эерэг" : "Positive"}</option>
      <option value="negative">{mnLocale ? "Сөрөг" : "Negative"}</option>
    </select></label>
    <label>{mnLocale ? "Хамрах хүрээ" : "Scope"}<select name="scope" defaultValue={rating?.scope || "staff"}>
      <option value="staff">{mnLocale ? "Ажилтан" : "Employee"}</option>
      <option value="project">{mnLocale ? "Төсөл" : "Project"}</option>
    </select></label>
    <button className="btn" disabled={busy}>{mnLocale ? "Хадгалах" : "Save"}</button>
    {saved && <span role="status">{mnLocale ? "Хадгалсан" : "Saved"}</span>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

const kinds = [
  ["projects", mn.nav.projects],
  ["tasks", mn.nav.tasks],
  ["employees", mn.label.employees],
  ["brands", mn.nav.brand],
  ["finance", mn.nav.finance],
  ["combined", mn.label.combined],
  ["workload", mn.nav.workload],
] as const;

const statusMap: Record<string, string> = {
  draft: t.draft,
  submitted: t.submitted,
  revision: t.revision,
  approved: t.approved,
};

type Tab = "written" | "inbox" | "management" | "analytics";

export function ReportsPage() {
  const { me, toast } = useApp();
  const { brand, isAll, matches } = useBrand();
  const [params, setParams] = useSearchParams();
  const finance = Boolean(me?.permissions.finance);
  const canWrite = canWriteReport(me);
  const canReview = canApproveWorkReport(me) || canApproveCompletionReport(me);
  const canManagementLibrary = canReview;
  const [tab, setTab] = useState<Tab>(() => {
    if (params.get("report")) return "written";
    if (params.get("tab") === "inbox") return "inbox";
    if (params.get("tab") === "management") return "management";
    if (params.get("tab") === "analytics") return "analytics";
    return "written";
  });

  const [mine, setMine] = useState<WrittenReportListItem[]>([]);
  const [inbox, setInbox] = useState<WrittenReportListItem[]>([]);
  const [management, setManagement] = useState<WrittenReportListItem[]>([]);
  const [projects, setProjects] = useState<ProjectListRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(params.get("report"));
  const [detail, setDetail] = useState<WrittenReportDetail | null>(null);
  const [composing, setComposing] = useState(false);
  const [composeKind, setComposeKind] = useState<WrittenReportKind>("work");
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [html, setHtml] = useState("<p></p>");
  const [doc, setDoc] = useState<unknown>({ type: "doc", content: [{ type: "paragraph" }] });
  const [reportId, setReportId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const reportIdRef = useRef<string | null>(null);
  const saveGeneration = useRef(0);
  const evidenceInput = useRef<HTMLInputElement | null>(null);

  // Analytics (legacy tables). Employee account directory = Super Admin only.
  const canEmployeeDirectory = canSeeEmployeeDirectoryReport(me);
  const reportKinds = useMemo(() => {
    const withPersonal = (rows: readonly (readonly [string, string])[]) =>
      [...rows, ["personal", mn.label.personal] as [string, string]];
    if (finance) {
      return withPersonal(
        kinds.filter(([value]) => value !== "employees" || canEmployeeDirectory),
      );
    }
    if (canSeeReports(me)) {
      return [
        ["projects", mn.nav.projects],
        ["tasks", mn.nav.tasks],
        ["personal", mn.label.personal],
      ] as [string, string][];
    }
    return [["personal", mn.label.personal] as [string, string]];
  }, [finance, canEmployeeDirectory, me]);
  const [kind, setKind] = useState(finance ? "finance" : "personal");
  const [header, setHeader] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [projectNames, setProjectNames] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (kind === "employees" && !canEmployeeDirectory) {
      setKind(finance ? "finance" : "personal");
      setHeader([]);
      setRows([]);
    }
  }, [kind, canEmployeeDirectory, finance]);

  const reloadLists = useCallback(async () => {
    const [m, i, mg, p] = await Promise.all([
      listWrittenReports("mine"),
      canReview ? listWrittenReports("inbox") : Promise.resolve([]),
      canManagementLibrary ? listWrittenReports("management") : Promise.resolve([]),
      listProjects(),
    ]);
    setMine(m);
    setInbox(i);
    setManagement(mg);
    setProjects(p.filter((row) => matches(row.brand.name)));
    setProjectNames(new Set(p.filter((row) => matches(row.brand.name)).map((row) => row.name)));
  }, [canReview, canManagementLibrary, matches]);

  useEffect(() => {
    reloadLists().catch((error) => catchError(error, toast));
  }, [reloadLists, toast]);

  useEffect(() => {
    reportIdRef.current = reportId;
  }, [reportId]);

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    const loadId = activeId;
    getWrittenReport(loadId)
      .then((row) => {
        if (cancelled) return;
        setDetail(row);
        setReportId(row.id);
        reportIdRef.current = row.id;
        setTitle(row.title);
        setHtml(row.body_html || "<p></p>");
        setDoc(row.body_doc || {});
        setProjectId(row.project_id || "");
        setComposeKind(row.kind);
        setComposing(row.status === "draft" || row.status === "revision");
      })
      .catch((error) => {
        if (!cancelled) catchError(error, toast);
      });
    return () => { cancelled = true; };
  }, [activeId, toast]);

  useEffect(() => {
    if (tab !== "analytics") return;
    if (kind === "employees" && !canEmployeeDirectory) return;
    let cancelled = false;
    (async () => {
      try {
        if (kind === "workload") {
          const now = new Date();
          const anchor = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
          const data = await getWorkload({ granularity: "month", anchor, brand: isAll ? null : brand });
          if (cancelled) return;
          const load = (data.rows as {
            person: { name: string };
            totals: { projects: number; tasks: number; effort_hours: string; workload_percent: number | null };
          }[] | undefined) || [];
          setHeader(["Хүн", mn.nav.projects, mn.nav.tasks, "Цаг", "%"]);
          setRows(
            load.map((row) => [
              row.person.name,
              String(row.totals.projects),
              String(row.totals.tasks),
              String(row.totals.effort_hours),
              row.totals.workload_percent === null ? mn.label.unknown : String(row.totals.workload_percent),
            ]),
          );
          return;
        }
        const data = await getReportTable(kind);
        if (cancelled) return;
        setHeader(data.header);
        setRows(data.rows);
      } catch (error) {
        if (!cancelled) catchError(error, toast);
      }
    })();
    return () => { cancelled = true; };
  }, [tab, kind, matches, toast, isAll, brand, canEmployeeDirectory]);

  const visibleAnalytics = useMemo(() => {
    if (isAll || kind === "workload" || kind === "personal") return rows;
    const brandIndex = header.findIndex((cell) => cell === "Брэнд");
    if (brandIndex >= 0) {
      return rows.filter((row) => String(row[brandIndex] || "").trim().toLowerCase() === brand.toLowerCase());
    }
    if (kind === "projects" || kind === "finance") return rows.filter((row) => projectNames.has(String(row[0] || "")));
    if (kind === "tasks") return rows.filter((row) => projectNames.has(String(row[1] || "")));
    if (kind === "combined") {
      return rows.filter((row) => String(row[3] || "").trim().toLowerCase() === brand.toLowerCase() || projectNames.has(String(row[1] || "")));
    }
    return rows;
  }, [rows, header, isAll, brand, kind, projectNames]);

  function clearSaveTimer() {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    saveGeneration.current += 1;
  }

  function scheduleSave(next: { title?: string; html?: string; doc?: unknown; projectId?: string }) {
    if (!canWrite) return;
    const nextTitle = next.title ?? title;
    const nextHtml = next.html ?? html;
    const nextDoc = next.doc ?? doc;
    const nextProject = next.projectId ?? projectId;
    const kindAtSchedule = composeKind;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const generation = saveGeneration.current;
    saveTimer.current = window.setTimeout(async () => {
      if (generation !== saveGeneration.current) return;
      try {
        setSaving(true);
        const existingId = reportIdRef.current;
        const saved = await saveWrittenReport({
          reportId: existingId,
          title: nextTitle,
          bodyHtml: nextHtml,
          bodyDoc: nextDoc,
          kind: kindAtSchedule,
          projectId: nextProject || null,
        });
        if (generation !== saveGeneration.current) return;
        setReportId(saved.id);
        reportIdRef.current = saved.id;
        if (!existingId) {
          setActiveId(saved.id);
          setParams({ report: saved.id, tab: "written" });
        }
        toast(t.autosaved);
        reloadLists().catch(() => undefined);
      } catch (error) {
        if (generation === saveGeneration.current) catchError(error, toast);
      } finally {
        if (generation === saveGeneration.current) setSaving(false);
      }
    }, 900);
  }

  function startCompose(kindValue: WrittenReportKind) {
    clearSaveTimer();
    setComposing(true);
    setComposeKind(kindValue);
    setReportId(null);
    reportIdRef.current = null;
    setActiveId(null);
    setDetail(null);
    setTitle("");
    setHtml("<p></p>");
    setDoc({ type: "doc", content: [{ type: "paragraph" }] });
    setProjectId("");
    setTab("written");
  }

  async function onSubmit() {
    clearSaveTimer();
    try {
      let id = reportIdRef.current;
      if (!id) {
        const saved = await saveWrittenReport({
          title,
          bodyHtml: html,
          bodyDoc: doc,
          kind: composeKind,
          projectId: projectId || null,
        });
        id = saved.id;
        setReportId(id);
        reportIdRef.current = id;
      } else {
        await saveWrittenReport({
          reportId: id,
          title,
          bodyHtml: html,
          bodyDoc: doc,
          kind: composeKind,
          projectId: projectId || null,
        });
      }
      await submitWrittenReport(id);
      toast(mn.toast.saved);
      setComposing(false);
      setActiveId(id);
      await reloadLists();
      const row = await getWrittenReport(id);
      setDetail(row);
    } catch (error) {
      catchError(error, toast);
    }
  }

  async function onApprove(id: string) {
    try {
      await decideWrittenReport(id, "approve");
      toast(mn.toast.saved);
      await reloadLists();
      if (activeId === id) setDetail(await getWrittenReport(id));
    } catch (error) {
      catchError(error, toast);
    }
  }

  async function ensureDraftId(): Promise<string | null> {
    if (reportIdRef.current) return reportIdRef.current;
    if (!title.trim()) {
      toast(t.emptyBody);
      return null;
    }
    clearSaveTimer();
    const saved = await saveWrittenReport({
      title,
      bodyHtml: html,
      bodyDoc: doc,
      kind: composeKind,
      projectId: projectId || null,
    });
    setReportId(saved.id);
    reportIdRef.current = saved.id;
    setActiveId(saved.id);
    return saved.id;
  }

  async function onEvidenceSelected(files: FileList | null) {
    if (!files?.length || !editable) return;
    setUploadingEvidence(true);
    try {
      const id = await ensureDraftId();
      if (!id) return;
      for (const file of Array.from(files)) {
        const uploaded = await uploadAttachmentWithProgress(file, {
          name: file.name,
          projectId: projectId || null,
          onProgress: () => undefined,
        });
        await linkWrittenReportAttachment(id, uploaded.id);
      }
      setDetail(await getWrittenReport(id));
      toast(mn.toast.uploaded);
    } catch (error) {
      catchError(error, toast);
    } finally {
      setUploadingEvidence(false);
      if (evidenceInput.current) evidenceInput.current.value = "";
    }
  }

  async function onUnlinkEvidence(attachmentId: string) {
    if (!reportId || !editable) return;
    try {
      await unlinkWrittenReportAttachment(reportId, attachmentId);
      setDetail(await getWrittenReport(reportId));
    } catch (error) {
      catchError(error, toast);
    }
  }

  const listForTab = tab === "inbox" ? inbox : tab === "management" ? management : mine;
  const editable = composing && (!detail || detail.author_id === me?.id || me?.role === "super_admin")
    && (!detail || detail.status === "draft" || detail.status === "revision");

  function openRow(row: WrittenReportListItem) {
    clearSaveTimer();
    setActiveId(row.id);
    setComposing(row.status === "draft" || row.status === "revision");
    setParams({ report: row.id, tab });
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t.title}{isAll ? "" : ` · ${brand}`}</h1>
        <div className="toolbar">
          {canWrite && (
            <button className="btn copper" type="button" onClick={() => startCompose("work")}>{t.newWork}</button>
          )}
          {canWrite && canUpdateSchedule(me) && (
            <button className="btn" type="button" onClick={() => startCompose("project_completion")}>{t.newCompletion}</button>
          )}
        </div>
      </div>

      <div className="toolbar mementos-report-tabs" role="tablist">
        {([
          ["written", t.written],
          ...(canReview ? [["inbox", t.inbox] as const] : []),
          ...(canManagementLibrary ? [["management", t.management] as const] : []),
          ["analytics", t.analytics],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            className={`btn ${tab === id ? "" : "ghost"}`}
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              setParams(id === "written" && activeId ? { tab: id, report: activeId } : { tab: id });
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab !== "analytics" && (
        <div className="report-workspace">
          <aside className="report-list card">
            {listForTab.length === 0 && <p className="empty muted">{mn.empty.reports}</p>}
            <ul>
              {listForTab.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className={activeId === row.id ? "active" : undefined}
                    onClick={() => openRow(row)}
                  >
                    <strong className="truncate-1">{row.title || "Гарчиггүй"}</strong>
                    <span className="muted">
                      {row.kind === "project_completion" ? t.kindCompletion : t.kindWork}
                      {" · "}
                      {statusMap[row.status] || row.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="report-pane card">
            {(composing || detail) ? (
              <>
                <div className="report-pane-head">
                  {editable ? (
                    <input
                      className="report-title-input"
                      value={title}
                      placeholder="Гарчиг"
                      onChange={(event) => {
                        setTitle(event.target.value);
                        scheduleSave({ title: event.target.value });
                      }}
                    />
                  ) : (
                    <h2>{detail?.title || title}</h2>
                  )}
                  <Status value={detail?.status || "draft"} map={statusMap} />
                </div>

                {editable && (
                  <div className="toolbar" style={{ marginBottom: 10 }}>
                    <Field label={mn.field.project}>
                      <select
                        value={projectId}
                        onChange={(event) => {
                          setProjectId(event.target.value);
                          scheduleSave({ projectId: event.target.value });
                        }}
                        required={composeKind === "project_completion"}
                      >
                        <option value="">—</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>{project.name}</option>
                        ))}
                      </select>
                    </Field>
                    <span className="muted">{composeKind === "project_completion" ? t.kindCompletion : t.kindWork}</span>
                    {saving && <span className="muted">{t.autosaved}</span>}
                  </div>
                )}

                {detail?.status === "revision" && detail.revision_reason && (
                  <p className="conflict-banner" role="status">{detail.revision_reason}</p>
                )}

                <ReportEditor
                  key={reportId || "new"}
                  initialHtml={html}
                  initialDoc={doc}
                  editable={editable}
                  onChange={({ html: nextHtml, json }) => {
                    setHtml(nextHtml);
                    setDoc(json);
                    scheduleSave({ html: nextHtml, doc: json });
                  }}
                />

                <div className="toolbar" style={{ marginTop: 14 }}>
                  {editable && (
                    <button className="btn pine" type="button" onClick={onSubmit}>{t.submit}</button>
                  )}
                  {detail && detail.status === "submitted" && detail.author_id !== me?.id && (
                    <>
                      {(detail.kind === "project_completion" ? canApproveCompletionReport(me) : canApproveWorkReport(me)) && (
                        <>
                          <button className="btn pine" type="button" onClick={() => onApprove(detail.id)}>{mn.action.approve}</button>
                          <button className="btn danger" type="button" onClick={() => { setReasonFor(detail.id); setReason(""); }}>{mn.action.requestRevision}</button>
                        </>
                      )}
                    </>
                  )}
                </div>

                {dataBackend() === "supabase" && detail?.kind === "work" && detail.status === "approved" &&
                  detail.task_id && detail.author_id !== me?.id && canApproveWorkReport(me) &&
                  <ReportKpiRating key={detail.id} id={detail.id} />}

                {detail && detail.versions?.length > 0 && (
                  <details className="report-history">
                    <summary>{t.history}</summary>
                    <ul>
                      {detail.versions.map((version) => (
                        <li key={version.id}>
                          <strong>v{version.version_number}</strong>
                          <span className="muted"> · {statusMap[version.status] || version.status} · {version.note || "—"}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                <div className="report-evidence" style={{ marginTop: 16 }}>
                  <div className="toolbar" style={{ marginBottom: 8 }}>
                    <strong>{t.evidence}</strong>
                    <span className="muted">{t.emptyBody}</span>
                    {editable && (
                      <>
                        <input
                          ref={evidenceInput}
                          type="file"
                          multiple
                          hidden
                          onChange={(event) => void onEvidenceSelected(event.target.files)}
                        />
                        <button
                          className="btn ghost"
                          type="button"
                          disabled={uploadingEvidence}
                          onClick={() => evidenceInput.current?.click()}
                        >
                          {uploadingEvidence ? "…" : t.attach}
                        </button>
                      </>
                    )}
                  </div>
                  {(detail?.attachments?.length || 0) === 0 ? (
                    <p className="muted">—</p>
                  ) : (
                    <ul className="report-evidence-list">
                      {detail!.attachments.map((file) => (
                        <li key={file.attachment_id}>
                          <span>{file.name || file.attachment_id}</span>
                          {editable && (
                            <button className="btn ghost" type="button" onClick={() => void onUnlinkEvidence(file.attachment_id)}>
                              {t.removeEvidence}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            ) : (
              <div className="empty">{canWrite ? t.newWork : mn.empty.reports}</div>
            )}
          </section>
        </div>
      )}

      {tab === "analytics" && (
        <>
          <div className="toolbar">
            {reportKinds.map(([value, label]) => (
              <button key={value} className={`btn ${kind === value ? "" : "ghost"}`} onClick={() => setKind(value)}>{label}</button>
            ))}
            <button
              className="btn ghost"
              onClick={() => {
                if (kind === "employees" && !canEmployeeDirectory) {
                  toast("Энэ тайланд зөвхөн Super Admin хандана.", true);
                  return;
                }
                const supabaseMode = dataBackend() === "supabase";
                const useClientCsv = supabaseMode || !isAll || kind === "workload" || kind === "personal";
                if (!useClientCsv) {
                  download(`/reports/${kind}/?format=xlsx`, `memento-${kind}.xlsx`).catch((error) => catchError(error, toast));
                  return;
                }
                const lines = [header, ...visibleAnalytics].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","));
                const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
                const link = document.createElement("a");
                link.href = URL.createObjectURL(blob);
                link.download = `memento-${kind}-${isAll ? "all" : brand}.csv`;
                link.click();
                URL.revokeObjectURL(link.href);
              }}
            >
              CSV
            </button>
          </div>
          <div className="card table-wrap table-scroll report-body">
            {visibleAnalytics.length === 0 ? <div className="empty">{mn.empty.reports}</div> : (
              <table className="table" style={{ minWidth: 640 }}>
                <thead><tr>{header.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
                <tbody>{visibleAnalytics.map((row, index) => (
                  <tr key={index}>{row.map((cell, cellIndex) => (
                    <td key={cellIndex} title={String(cell)}>{cell}</td>
                  ))}</tr>
                ))}</tbody>
              </table>
            )}
          </div>
        </>
      )}

      {reasonFor && (
        <Modal title={mn.action.requestRevision} onClose={() => setReasonFor(null)}>
          <form
            onSubmit={async (event: FormEvent) => {
              event.preventDefault();
              try {
                await decideWrittenReport(reasonFor, "request_revision", reason);
                setReasonFor(null);
                toast(mn.toast.saved);
                await reloadLists();
                if (activeId === reasonFor) setDetail(await getWrittenReport(reasonFor));
              } catch (error) {
                catchError(error, toast);
              }
            }}
            style={{ display: "grid", gap: 10 }}
          >
            <Field label={mn.field.reason}><textarea value={reason} onChange={(event) => setReason(event.target.value)} required /></Field>
            <button className="btn danger" type="submit">{mn.action.requestRevision}</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
