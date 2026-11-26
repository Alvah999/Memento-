import { useEffect, useMemo, useState } from "react";
import { useBrand } from "../brand";
import { decideApproval, listApprovals, type ApprovalListRow } from "../lib/data";
import { mn } from "../lib/mn";
import { catchError, useApp } from "../App";
import { Field, Modal, Status } from "../ui";

type Row = ApprovalListRow;

export function ApprovalsPage() {
  const { toast } = useApp();
  const { matches } = useBrand();
  const [rows, setRows] = useState<Row[]>([]);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  async function load() { setRows(await listApprovals()); }
  useEffect(() => { load().catch((error) => catchError(error, toast)); }, []);
  const visible = useMemo(() => rows.filter((row) => matches(row.task.project.brand)), [rows, matches]);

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
