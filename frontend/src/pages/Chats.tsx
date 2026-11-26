import { FormEvent, useEffect, useMemo, useState } from "react";
import { useBrand } from "../brand";
import {
  listChatMessages,
  listChats,
  markChatRead,
  sendChatMessage,
  subscribeChatMessages,
  type ChatListRow,
  type ChatMessage,
} from "../lib/data";
import { catchError, useApp } from "../App";
import { dataBackend } from "../lib/supabase/client";

export function ChatsPage() {
  const { toast } = useApp();
  const { matches } = useBrand();
  const [chats, setChats] = useState<ChatListRow[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readOnly, setReadOnly] = useState(false);
  const [body, setBody] = useState("");
  const visible = useMemo(() => chats.filter((row) => matches(row.project.brand)), [chats, matches]);

  async function loadChats() {
    setChats(await listChats());
  }
  useEffect(() => {
    loadChats().catch((error) => catchError(error, toast));
  }, []);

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
    let markedThrough = "";
    async function pull() {
      const data = await listChatMessages(current!);
      if (stop) return;
      setMessages(data.messages);
      setReadOnly(data.read_only);
      const newest = data.messages[data.messages.length - 1]?.id ?? "";
      if (newest === markedThrough) return;
      markedThrough = newest;
      await markChatRead(current!).catch(() => undefined);
    }
    pull().catch((error) => catchError(error, toast));
    const unsubscribe = subscribeChatMessages(current, () => {
      if (document.hidden) return;
      pull().catch(() => undefined);
    });
    // Django has no realtime channel, so a visible tab polls slowly.
    // Supabase realtime is the live path; the timer is only a fallback.
    // Hidden tabs make no chat requests.
    const pollMs = dataBackend() === "supabase" ? 60000 : 15000;
    let timer = 0;
    function arm() {
      window.clearInterval(timer);
      timer = 0;
      if (document.hidden) return;
      timer = window.setInterval(() => {
        if (document.hidden) return;
        pull().catch(() => undefined);
      }, pollMs);
    }
    function onVisibility() {
      if (document.hidden) {
        window.clearInterval(timer);
        timer = 0;
        return;
      }
      pull().catch(() => undefined);
      arm();
    }
    document.addEventListener("visibilitychange", onVisibility);
    arm();
    return () => {
      stop = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [current, toast]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!current || !body.trim()) return;
    try {
      await sendChatMessage(current, body);
      setBody("");
      const data = await listChatMessages(current);
      setMessages(data.messages);
      loadChats();
    } catch (error) {
      catchError(error, toast);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Чат</h1>
      </div>
      <div className="split">
        <div className="card chat-list">
          {visible.map((chat) => (
            <button
              key={chat.id}
              className={`btn ${current === chat.id ? "" : "ghost"}`}
              onClick={() => setCurrent(chat.id)}
            >
              {chat.project.name}
              <small style={{ display: "block" }}>{chat.unread ? `${chat.unread}` : chat.last_message}</small>
            </button>
          ))}
          {visible.length === 0 && <p className="empty">Чат алга</p>}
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
            <input
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={readOnly}
              placeholder={readOnly ? "Зөвхөн унших" : "Мессеж"}
              aria-label="Мессеж"
            />
            <button className="btn" disabled={readOnly}>
              Илгээх
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
