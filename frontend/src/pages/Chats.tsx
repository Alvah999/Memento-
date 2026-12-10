import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useBrand } from "../brand";
import {
  downloadAttachment,
  listChatMessages,
  listChats,
  markChatRead,
  sendChatMessage,
  subscribeChatMessages,
  type ChatListRow,
  type ChatMessage,
} from "../lib/data";
import { catchError, useApp } from "../App";
import { useT } from "../lib/i18n";
import { dataBackend } from "../lib/supabase/client";
import { CompactDeliverables, deliverableIds, type DeliverableRef } from "../components/CompactDeliverables";

export function ChatsPage() {
  const { toast } = useApp();
  const t = useT();
  const { matches } = useBrand();
  const [params, setParams] = useSearchParams();
  const requestedChat = params.get("chat");
  const requestedProject = params.get("project");
  const [chats, setChats] = useState<ChatListRow[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readOnly, setReadOnly] = useState(true);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<DeliverableRef[]>([]);
  const [uploadsBusy, setUploadsBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [chatsLoading, setChatsLoading] = useState(true);
  const [chatsError, setChatsError] = useState("");
  const visible = useMemo(() => chats.filter((row) => matches(row.project.brand)), [chats, matches]);

  async function loadChats() {
    setChats(await listChats());
  }
  useEffect(() => {
    let cancelled = false;
    listChats()
      .then((rows) => { if (!cancelled) setChats(rows); })
      .catch((error: unknown) => {
        if (!cancelled) setChatsError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => { if (!cancelled) setChatsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (requestedChat || requestedProject) {
      const requested = visible.find((row) => row.id === requestedChat || row.project.id === requestedProject);
      setCurrent(requested?.id ?? null);
      return;
    }
    if (visible.some((row) => row.id === current)) return;
    const next = visible[0]?.id || null;
    setCurrent(next);
    if (!next) {
      setMessages([]);
      setReadOnly(true);
      setBody("");
      setFiles([]);
    }
  }, [visible, current, requestedChat, requestedProject]);

  useEffect(() => {
    setMessages([]);
    setReadOnly(true);
    setBody("");
    setFiles([]);
    setUploadsBusy(false);
  }, [current]);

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
      if (!newest || newest === markedThrough || document.hidden) return;
      await markChatRead(current!, newest);
      if (stop) return;
      markedThrough = newest;
      setChats((rows) => rows.map((row) => row.id === current ? { ...row, unread: 0 } : row));
    }
    pull().catch((error) => catchError(error, toast));
    const unsubscribe = subscribeChatMessages(current, () => {
      if (document.hidden) return;
      pull().catch(() => undefined);
    });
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
    if (!current || sending || uploadsBusy || (!body.trim() && files.length === 0)) return;
    setSending(true);
    try {
      await sendChatMessage(current, body, deliverableIds(files));
      setBody("");
      setFiles([]);
      const data = await listChatMessages(current);
      setMessages(data.messages);
      await loadChats();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setSending(false);
    }
  }

  const active = visible.find((chat) => chat.id === current) || null;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Чат</h1>
      </div>
      <div className="mementos-chat-shell">
        <div className="mementos-chat-list" role="listbox" aria-label="Ярианууд">
          {visible.map((chat) => (
            <button
              key={chat.id}
              type="button"
              role="option"
              aria-selected={current === chat.id}
              className={`mementos-chat-list-item${current === chat.id ? " active" : ""}`}
              disabled={sending}
              onClick={() => setParams({ chat: chat.id }, { replace: true })}
            >
              <strong>{chat.project.name}</strong>
              <span className="muted" style={{ fontSize: 11 }}>
                {chat.unread ? `${chat.unread} шинэ` : chat.last_message || "Мессеж алга"}
              </span>
            </button>
          ))}
          {chatsLoading && <p className="empty" role="status" style={{ padding: 16 }}>{t("toast.loading")}</p>}
          {chatsError && <p className="mementos-form-error" role="alert">{chatsError}</p>}
          {!chatsLoading && !chatsError && visible.length === 0 && <p className="empty" style={{ padding: 16 }}>Чат алга</p>}
        </div>
        <div className="mementos-chat-pane">
          <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border-hairline)" }}>
            <strong>{active?.project.name || "Яриа сонгоно уу"}</strong>
          </div>
          <div className="mementos-chat-messages">
            {messages.map((message) => (
              <div key={message.id} className={`mementos-bubble ${message.mine ? "mine" : "theirs"}`}>
                {!message.mine && (
                  <div className="meta" style={{ opacity: 0.85, marginBottom: 4, whiteSpace: "nowrap" }}>
                    {message.sender.name}
                  </div>
                )}
                {message.body ? <div className="message-body">{message.body}</div> : null}
                {(message.attachments || []).length > 0 && (
                  <ul className="chat-attachments">
                    {message.attachments!.map((file) => (
                      <li key={file.id}>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => downloadAttachment(file.id, file.name).catch((error) => catchError(error, toast))}
                        >
                          {file.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {messages.length === 0 && <p className="empty">Мессеж алга</p>}
          </div>
          {!readOnly && current ? (
            <div className="mementos-chat-attach">
              <CompactDeliverables
                key={current}
                projectId={active?.project.id || null}
                value={files}
                onChange={setFiles}
                onBusyChange={setUploadsBusy}
                label="Хавсралт"
                allowExisting
              />
            </div>
          ) : null}
          <form className="mementos-chat-composer" onSubmit={send}>
            <input
              value={body}
              onChange={(event) => setBody(event.target.value)}
              disabled={readOnly || !current || uploadsBusy || sending}
              placeholder={readOnly ? "Зөвхөн унших" : "Мессеж бичих…"}
              aria-label="Мессеж"
            />
            <button
              className="btn"
              disabled={readOnly || !current || uploadsBusy || sending || (!body.trim() && files.length === 0)}
            >
              Илгээх
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
