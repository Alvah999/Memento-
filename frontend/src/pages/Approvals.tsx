import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useBrand } from "../brand";
import { decideApproval, downloadAttachment, listApprovals, type ApprovalListRow } from "../lib/data";
import { canDecideApprovals } from "../lib/authz";
import { mn } from "../lib/mn";
import { catchError, useApp } from "../App";
import { Field, Modal, Status } from "../ui";

type Row = ApprovalListRow;

export function ApprovalsPage() {
  const { me, toast } = useApp();
  const { matches } = useBrand();
  const [rows, setRows] = useState<Row[]>([]);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const allowed = canDecideApprovals(me);
  async function load() { setRows(await listApprovals()); }
  useEffect(() => {
    if (!allowed) return;
    load().catch((error) => catchError(error, toast));
  }, [allowed, toast]);
  const visible = useMemo(() => rows.filter((row) => matches(row.task.project.brand)), [rows, matches]);

  if (!allowed) return <Navigate to="/" replace />;

  async function approve(id: string) {
    try {
      await decideApproval(id, "approve");
      toast(mn.toast.saved);
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head"><h1>{mn.nav.approvals}</h1></div>
      {visible.length === 0 && <div className="card empty">{mn.empty.approvals}</div>}
      <div className="cards">
        {visible.map((row) => (
          <article key={row.id} className="card">
            <Status value={row.task.status} />
            <h2>{row.task.title}</h2>
            <p className="muted">{row.task.project.name} · {row.requested_by.name}</p>
            {row.comment ? <p>{row.comment}</p> : null}
            {(row.deliverables || []).map((version) => (
              <div key={version.version_number} className="approval-deliverables">
                <strong>v{version.version_number}</strong>
                <ul className="compact-deliverables-list">
                  {version.attachments.map((file) => (
                    <li key={file.attachment_id}>
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => downloadAttachment(file.attachment_id, file.name).catch((error) => catchError(error, toast))}
                      >
                        {file.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="toolbar">
              <button className="btn pine" onClick={() => approve(row.id)}>{mn.action.approve}</button>
              <button className="btn danger" onClick={() => { setReasonFor(row.id); setReason(""); }}>{mn.action.requestRevision}</button>
            </div>
          </article>
        ))}
      </div>
      {reasonFor && (
        <Modal title={mn.action.requestRevision} onClose={() => setReasonFor(null)}>
          <Field label={mn.field.reason}><textarea value={reason} onChange={(event) => setReason(event.target.value)} required /></Field>
          <button className="btn danger" onClick={async () => {
            try {
              await decideApproval(reasonFor, "request-revision", { reason });
              setReasonFor(null);
              toast(mn.toast.saved);
              load();
            } catch (error) { catchError(error, toast); }
          }}>{mn.action.requestRevision}</button>
        </Modal>
      )}
    </div>
  );
}
