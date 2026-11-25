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
    async function pull() {
      const data = await listChatMessages(current!);
      if (stop) return;
      setMessages(data.messages);
      setReadOnly(data.read_only);
      await markChatRead(current!).catch(() => undefined);
    }
    pull().catch((error) => catchError(error, toast));
    const unsubscribe = subscribeChatMessages(current, () => {
      pull().catch(() => undefined);
    });
    const timer = window.setInterval(() => {
      pull().catch(() => undefined);
    }, 4000);
    return () => {
      stop = true;
      unsubscribe();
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
        <div>
          <p className="muted">Төсөл бүр нэг чат</p>
          <h1>Чат</h1>
        </div>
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
            <input
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={readOnly}
              placeholder={readOnly ? "Зөвхөн унших" : "Мессеж"}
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
