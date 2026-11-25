import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { download } from "../api";
import { signOut } from "../lib/auth";
import {
  getPortalSummary,
  listPortalFeedback,
  sendPortalFeedback,
  type PortalSummary,
} from "../lib/data";
import { catchError, useApp } from "../App";

export function PortalPage() {
  const { me, refresh, toast } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState<PortalSummary | null>(null);
  useEffect(() => {
    if (!me?.permissions.client) return;
    getPortalSummary().then(setData).catch((error) => catchError(error, toast));
  }, [me, toast]);
  if (!me) return <div className="page">Ачаалж байна…</div>;
  if (!me.permissions.client) {
    return (
      <div className="page" style={{ maxWidth: 640, margin: "0 auto" }}>
        <div className="page-head">
          <div>
            <div className="mark">
              <i>M</i> CLIENT
            </div>
            <h1>Client Portal</h1>
            <p className="muted">This portal is a separate workspace for client accounts. Internal modules stay in MEMENTO OS.</p>
          </div>
        </div>
        <div className="card" style={{ display: "grid", gap: 12 }}>
          <p className="muted">Sign in as a client to view shared materials and send feedback. Workspace tools are not available here.</p>
          <div className="toolbar">
            <button className="btn" type="button" onClick={() => navigate("/")}>
              Back to workspace
            </button>
            <button
              className="btn ghost"
              type="button"
              onClick={async () => {
                await signOut();
                await refresh();
                navigate("/login");
              }}
            >
              Client login
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (!data) return <div className="page">Ачаалж байна…</div>;
  return (
    <div className="page" style={{ maxWidth: 980, margin: "0 auto" }}>
      <div className="page-head">
        <div>
          <div className="mark">
            <i>M</i> CLIENT
          </div>
          <h1>Сайн байна уу, {me.first_name}</h1>
          <p className="muted">Зөвхөн тантай хуваалцсан материал. Дотоод ажил, санхүү, чат харагдахгүй.</p>
        </div>
        <button
          className="btn ghost"
          onClick={async () => {
            await signOut();
            await refresh();
            navigate("/login");
          }}
        >
          Гарах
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
      toast("Санал илгээгдлээ. Ажлын төлөв өөрчлөгдөхгүй.");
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
      <h2>Хуваалцсан материал · {data.materials.length}</h2>
      {data.materials.map((material) => (
        <article key={material.id} className="card" style={{ display: "grid", gap: 8 }}>
          <strong>
            {material.name} · v{material.version}
          </strong>
          <p className="muted">
            {material.brand} · {material.project}
          </p>
          <p>{material.description}</p>
          {material.kind === "link" && material.url ? (
            <a href={material.url} target="_blank" rel="noreferrer">
              Нээх
            </a>
          ) : material.kind === "file" ? (
            <button
              type="button"
              className="btn"
              onClick={() =>
                download(`/attachments/${material.id}/download/`, material.name).catch((error) =>
                  catchError(error, toast),
                )
              }
            >
              Татах
            </button>
          ) : null}
          <form onSubmit={(event) => send(event, material.id)} className="composer">
            <select name="type">
              <option value="feedback">Санал</option>
              <option value="revision">Засварын хүсэлт</option>
            </select>
            <input name="body" placeholder="Саналаа бичнэ үү" required />
            <button className="btn copper" type="submit">
              Илгээх
            </button>
          </form>
        </article>
      ))}
      <h2>Миний түүх</h2>
      <div className="card">
        {history.length === 0 && <p className="muted">Санал хараахан алга.</p>}
        {history.map((row) => (
          <p key={row.id}>
            <b>{row.material}</b> · {row.kind === "revision" ? "Засвар" : "Санал"} · {row.body}
          </p>
        ))}
      </div>
    </>
  );
}
