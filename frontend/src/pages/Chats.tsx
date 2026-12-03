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
import { mn } from "../lib/mn";
import { useT } from "../lib/i18n";
import { catchError, useApp } from "../App";
import { dataBackend } from "../lib/supabase/client";

export function ChatsPage() {
  const { toast } = useApp();
  const t = useT();
  const { matches } = useBrand();
  const [chats, setChats] = useState<ChatListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [body, setBody] = useState("");
  const visible = useMemo(() => chats.filter((row) => matches(row.project.brand)), [chats, matches]);

  async function loadChats(initial = false) {
    if (initial) {
      setLoading(true);
      setError("");
    }
    try {
      setChats(await listChats());
    } catch (reason) {
      if (!initial) {
        catchError(reason, toast);
        return;
      }
      setError(reason instanceof Error ? reason.message : mn.toast.error);
      setChats([]);
    } finally {
      if (initial) setLoading(false);
    }
  }

  useEffect(() => {
    void loadChats(true);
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
      setThreadLoading(false);
      return;
    }
    let stop = false;
    let markedThrough = "";
    async function pull(initial = false) {
      if (initial) setThreadLoading(true);
      try {
        const data = await listChatMessages(current!);
        if (stop) return;
        setMessages(data.messages);
        setReadOnly(data.read_only);
        const newest = data.messages[data.messages.length - 1]?.id ?? "";
        if (newest === markedThrough) return;
        markedThrough = newest;
        await markChatRead(current!).catch(() => undefined);
      } catch (reason) {
        if (!stop) catchError(reason, toast);
      } finally {
        if (!stop && initial) setThreadLoading(false);
      }
    }
    void pull(true);
    const unsubscribe = subscribeChatMessages(current, () => {
      if (document.hidden) return;
      void pull(false);
    });
    const pollMs = dataBackend() === "supabase" ? 60000 : 15000;
    let timer = 0;
    function arm() {
      window.clearInterval(timer);
      timer = 0;
      if (document.hidden) return;
      timer = window.setInterval(() => {
        if (document.hidden) return;
        void pull(false);
      }, pollMs);
    }
    function onVisibility() {
      if (document.hidden) {
        window.clearInterval(timer);
        timer = 0;
        return;
      }
      void pull(false);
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
      void loadChats();
    } catch (reason) {
      catchError(reason, toast);
    }
  }

  const active = visible.find((chat) => chat.id === current) || null;

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t("chats.title")}</h1>
      </div>
      {loading ? <div className="card empty" role="status">{t("toast.loading")}</div> : null}
      {error ? <div className="card mementos-form-error" role="alert">{error}</div> : null}
      {!loading && !error && (
        <div className="mementos-chat-shell">
          <div className="mementos-chat-list" role="listbox" aria-label={t("chats.title")}>
            {visible.map((chat) => (
              <button
                key={chat.id}
                type="button"
                role="option"
                aria-selected={current === chat.id}
                className={`mementos-chat-list-item${current === chat.id ? " active" : ""}`}
                onClick={() => setCurrent(chat.id)}
              >
                <strong className="truncate-1" title={chat.project.name}>{chat.project.name}</strong>
                <span className="muted truncate-1" style={{ fontSize: 11 }}>
                  {chat.unread ? `${chat.unread}` : chat.last_message || t("chats.noMessages")}
                </span>
              </button>
            ))}
            {visible.length === 0 && <p className="empty" style={{ padding: 16 }}>{t("chats.empty")}</p>}
          </div>
          <div className="mementos-chat-pane">
            <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border-hairline)" }}>
              <strong className="truncate-1" title={active?.project.name || undefined}>
                {active?.project.name || t("chats.empty")}
              </strong>
            </div>
            <div className="mementos-chat-messages">
              {threadLoading ? <p className="empty" role="status">{t("toast.loading")}</p> : null}
              {!threadLoading &&
                messages.map((message) => (
                  <div key={message.id} className={`mementos-bubble ${message.mine ? "mine" : "theirs"}`}>
                    {!message.mine && (
                      <div className="meta" style={{ opacity: 0.85, marginBottom: 4 }}>
                        {message.sender.name}
                      </div>
                    )}
                    <div className="message-body">{message.body}</div>
                  </div>
                ))}
              {!threadLoading && messages.length === 0 && <p className="empty">{t("chats.noMessages")}</p>}
            </div>
            <form className="mementos-chat-composer" onSubmit={send}>
              <input
                value={body}
                onChange={(event) => setBody(event.target.value)}
                disabled={readOnly || !current}
                placeholder={readOnly ? t("chats.readOnly") : t("field.message")}
                aria-label={t("field.message")}
              />
              <button className="btn" disabled={readOnly || !current}>
                {t("action.send")}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
