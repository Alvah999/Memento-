import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useBrand } from "../brand";
import { listApprovals, type ApprovalListRow } from "../lib/data";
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
      await api(`/approvals/${id}/approve/`, { method: "POST", body: {} });
      toast("Ажил дууссан төлөвт орлоо.");
      load();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head"><div><p className="muted">Нэг батлагч хангалттай</p><h1>Баталгаажуулалт</h1></div></div>
      {visible.length === 0 && <div className="card empty">Хүлээгдэж буй хяналт алга.</div>}
      <div className="cards">
        {visible.map((row) => (
          <article key={row.id} className="card">
            <Status value={row.task.status} />
            <h2>{row.task.title}</h2>
            <p className="muted">{row.task.project.name} · {row.requested_by.name}</p>
            <p>{row.comment || "Тайлбаргүй."}</p>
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
              await api(`/approvals/${reasonFor}/request-revision/`, { method: "POST", body: { reason } });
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
