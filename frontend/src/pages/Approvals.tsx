import { useEffect, useMemo, useState } from "react";
import { useBrand } from "../brand";
import { decideApproval, listApprovals, type ApprovalListRow } from "../lib/data";
import { catchError, useApp } from "../App";
import { EmptyState, Field, Modal, PageHeader, Status } from "../ui";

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
      toast("Ажил дууссан төлөвт орлоо.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <PageHeader title="Баталгаажуулалт" lede="Нэг батлагч хангалттай" />
      {visible.length === 0 && <EmptyState title="Хүлээгдэж буй хяналт алга." hint="Submitted reviews appear here for approval." />}
      <div className="cards">
        {visible.map((row) => (
          <article key={row.id} className="card" style={{ display: "grid", gap: 10, minHeight: 148 }}>
            <Status value={row.task.status} />
            <div>
              <h2>{row.task.title}</h2>
              <p className="muted">{row.task.project.name} · {row.requested_by.name}</p>
              <p>{row.comment || "Тайлбаргүй."}</p>
            </div>
            <div className="toolbar">
              <button className="btn pine" onClick={() => approve(row.id)}>Батлах</button>
              <button className="btn danger" onClick={() => { setReasonFor(row.id); setReason(""); }}>Засварт</button>
            </div>
          </article>
        ))}
      </div>
      {reasonFor && (
        <Modal title="Засварын шалтгаан" onClose={() => setReasonFor(null)}>
          <Field label="Шалтгаан"><textarea value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
          <button className="btn danger" onClick={async () => {
            try {
              await decideApproval(reasonFor, "request-revision", { reason });
              setReasonFor(null);
              toast("Засварт буцаалаа.");
              load();
            } catch (error) { catchError(error, toast); }
          }}>Буцаах</button>
        </Modal>
      )}
    </div>
  );
}
