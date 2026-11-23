import { FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { useBrand } from "../brand";
import { catchError, useApp } from "../App";

type Chat = { id: string; project: { name: string; brand: string }; read_only: boolean; last_message: string; unread: number };
type Message = { id: string; body: string; sender: { name: string }; created_at: string; mine: boolean };

export function ChatsPage() {
  const { toast } = useApp();
  const { matches } = useBrand();
  const [chats, setChats] = useState<Chat[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [readOnly, setReadOnly] = useState(false);
  const [body, setBody] = useState("");
  const visible = useMemo(() => chats.filter((row) => matches(row.project.brand)), [chats, matches]);

  async function loadChats() {
    const data = await api<{ results: Chat[] }>("/chats/");
    setChats(data.results);
  }
  useEffect(() => { loadChats().catch((error) => catchError(error, toast)); }, []);
  useEffect(() => {
    if (visible.some((row) => row.id === current)) return;
    const next = visible[0]?.id || null;
    setCurrent(next);
    if (!next) {
      setMessages([]);
      setReadOnly(true);
      setBody("");
    }
  }, [visible, current]);

  useEffect(() => {
    if (!current) {
      setMessages([]);
      setReadOnly(true);
      return;
    }
    let stop = false;
    async function pull() {
      const data = await api<{ messages: Message[]; read_only: boolean }>(`/chats/${current}/messages/`);
      if (stop) return;
      setMessages(data.messages);
      setReadOnly(data.read_only);
      await api(`/chats/${current}/read/`, { method: "POST", body: {} });
    }
    pull();
    const timer = window.setInterval(pull, 4000);
    return () => { stop = true; window.clearInterval(timer); };
  }, [current]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!current || !body.trim()) return;
    try {
      await api(`/chats/${current}/messages/`, { method: "POST", body: { body } });
      setBody("");
      const data = await api<{ messages: Message[] }>(`/chats/${current}/messages/`);
      setMessages(data.messages);
      loadChats();
    } catch (error) { catchError(error, toast); }
  }

  return (
    <div className="page">
      <div className="page-head"><div><p className="muted">Төсөл бүр нэг чат</p><h1>Чат</h1></div></div>
      <div className="split">
        <div className="card chat-list">
          {visible.map((chat) => (
            <button key={chat.id} className={`btn ${current === chat.id ? "" : "ghost"}`} onClick={() => setCurrent(chat.id)}>
              {chat.project.name}
              <small style={{ display: "block" }}>{chat.unread ? `${chat.unread} шинэ` : chat.last_message}</small>
            </button>
          ))}
          {visible.length === 0 && <p className="empty">Энэ брэндийн чат алга.</p>}
        </div>
        <div className="card">
          <div className="thread">
            {messages.map((message) => (
              <div key={message.id} className={`bubble ${message.mine ? "mine" : ""}`}>
                <b>{message.sender.name}</b>
                <div>{message.body}</div>
              </div>
            ))}
          </div>
          <form className="composer" onSubmit={send}>
            <input value={body} onChange={(event) => setBody(event.target.value)} disabled={readOnly} placeholder={readOnly ? "Зөвхөн унших" : "Мессеж"} />
            <button className="btn" disabled={readOnly}>Илгээх</button>
          </form>
        </div>
      </div>
    </div>
  );
}
