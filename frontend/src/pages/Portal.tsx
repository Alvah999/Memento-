import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { signOut } from "../lib/auth";
import {
  downloadAttachment,
  getPortalSummary,
  listPortalFeedback,
  sendPortalFeedback,
  type PortalSummary,
} from "../lib/data";
import { mn } from "../lib/mn";
import { catchError, useApp } from "../App";

export function PortalPage() {
  const { me, refresh, toast } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState<PortalSummary | null>(null);
  useEffect(() => {
    if (!me?.permissions.client) return;
    getPortalSummary().then(setData).catch((error) => catchError(error, toast));
  }, [me, toast]);
  if (!me) return <div className="page" role="status">{mn.toast.loading}</div>;
  if (!me.permissions.client) {
    return (
      <div className="page" style={{ maxWidth: 640, margin: "0 auto" }}>
        <div className="page-head">
          <h1>{mn.nav.portal}</h1>
        </div>
        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div className="toolbar">
            <button className="btn" type="button" onClick={() => navigate("/")}>{mn.action.back}</button>
            <button
              className="btn ghost"
              type="button"
              onClick={async () => {
                await signOut();
                await refresh();
                navigate("/login");
              }}
            >
              {mn.action.login}
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (!data) return <div className="page" role="status">{mn.toast.loading}</div>;
  return (
    <div className="page" style={{ maxWidth: 980, margin: "0 auto" }}>
      <div className="page-head">
        <div>
          <div className="mark"><i>M</i> MEMENTO</div>
          <h1>{me.first_name}</h1>
        </div>
        <button
          className="btn ghost"
          onClick={async () => {
            await signOut();
            await refresh();
            navigate("/login");
          }}
        >
          {mn.nav.logout}
        </button>
      </div>
      <PortalHome data={data} onSent={() => getPortalSummary().then(setData)} />
    </div>
  );
}

function PortalHome({ data, onSent }: { data: PortalSummary; onSent: () => void }) {
  const { toast } = useApp();
  const [history, setHistory] = useState<{ id: string; kind: string; body: string; material: string }[]>([]);
  useEffect(() => {
    listPortalFeedback().then(setHistory).catch((error) => catchError(error, toast));
  }, [data.feedback_count, toast]);

  async function send(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      await sendPortalFeedback(id, String(form.get("body") || ""), String(form.get("type") || "feedback"));
      formElement.reset();
      toast(mn.toast.sent);
      onSent();
    } catch (error) {
      catchError(error, toast);
    }
  }

  return (
    <>
      <div className="cards">
        {data.brands.map((brand) => (
          <article key={brand.id} className="card">
            <div className="swatch" style={{ background: brand.color }} />
            <h2>{brand.name}</h2>
          </article>
        ))}
      </div>
      <h2>{mn.nav.materials}</h2>
      {data.materials.length === 0 && <div className="empty">{mn.empty.materials}</div>}
      {data.materials.map((material) => (
        <article key={material.id} className="card" style={{ display: "grid", gap: 8 }}>
          <strong>{material.name} · v{material.version}</strong>
          <p className="muted">{material.brand} · {material.project}</p>
          {material.description ? <p>{material.description}</p> : null}
          {material.kind === "link" && material.url ? (
            <a href={material.url} target="_blank" rel="noreferrer">Нээх</a>
          ) : material.kind === "file" ? (
            <button
              type="button"
              className="btn"
              onClick={() => downloadAttachment(material.id, material.name).catch((error) => catchError(error, toast))}
            >
              {mn.action.download}
            </button>
          ) : null}
          <form onSubmit={(event) => send(event, material.id)} className="composer">
            <select name="type" aria-label="Төрөл">
              <option value="feedback">Санал</option>
              <option value="revision">Засвар</option>
            </select>
            <input name="body" placeholder="Санал" required aria-label="Санал" />
            <button className="btn copper" type="submit">{mn.action.send}</button>
          </form>
        </article>
      ))}
      <h2>Түүх</h2>
      <div className="card">
        {history.length === 0 && <p className="empty">{mn.empty.feedback}</p>}
        {history.map((row) => (
          <p key={row.id}>
            <b>{row.material}</b> · {row.kind === "revision" ? "Засвар" : "Санал"} · {row.body}
          </p>
        ))}
      </div>
    </>
  );
}
