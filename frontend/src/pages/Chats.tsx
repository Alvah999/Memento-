import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Hash,
  Lock,
  MessageSquare,
  Paperclip,
  Search,
  Send,
  FileText,
} from "lucide-react";
import { useBrand } from "../brand";
import { GoldenRetrieverUploader } from "../components/GoldenRetrieverUploader";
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
import { formatBytes } from "../components/GoldenRetrieverUploader/uploadApi";

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("") || "?"
  );
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function formatTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function dayKey(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

function dayLabel(iso: string) {
  const key = dayKey(iso);
  if (!key) return "";
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const todayKey = `${today.getFullYear()}.${pad(today.getMonth() + 1)}.${pad(today.getDate())}`;
  const yKey = `${yesterday.getFullYear()}.${pad(yesterday.getMonth() + 1)}.${pad(yesterday.getDate())}`;
  if (key === todayKey) return `${key} — Өнөөдөр`;
  if (key === yKey) return `${key} — Өчигдөр`;
  return key;
}

type StreamItem =
  | { type: "day"; key: string; label: string }
  | { type: "msg"; message: ChatMessage };

export function ChatsPage() {
  const { toast } = useApp();
  const { matches } = useBrand();
  const [chats, setChats] = useState<ChatListRow[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readOnly, setReadOnly] = useState(false);
  const [body, setBody] = useState("");
  const [query, setQuery] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [attachOpen, setAttachOpen] = useState(false);
  const streamRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const visible = useMemo(() => chats.filter((row) => matches(row.project.brand)), [chats, matches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter(
      (row) =>
        row.project.name.toLowerCase().includes(q) ||
        row.project.brand.toLowerCase().includes(q) ||
        row.last_message.toLowerCase().includes(q),
    );
  }, [visible, query]);

  const activeChats = useMemo(() => filtered.filter((row) => !row.read_only), [filtered]);
  const archivedChats = useMemo(() => filtered.filter((row) => row.read_only), [filtered]);
  const selected = useMemo(() => visible.find((row) => row.id === current) || null, [visible, current]);

  const stream = useMemo<StreamItem[]>(() => {
    const items: StreamItem[] = [];
    let lastDay = "";
    for (const message of messages) {
      const key = dayKey(message.created_at);
      if (key && key !== lastDay) {
        items.push({ type: "day", key, label: dayLabel(message.created_at) });
        lastDay = key;
      }
      items.push({ type: "msg", message });
    }
    return items;
  }, [messages]);

  async function loadChats() {
    setChats(await listChats());
  }

  useEffect(() => {
    loadChats().catch((error) => catchError(error, toast));
  }, [toast]);

  useEffect(() => {
    if (visible.some((row) => row.id === current)) return;
    const next = visible.find((row) => !row.read_only)?.id || visible[0]?.id || null;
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

  useEffect(() => {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, current]);

  useEffect(() => {
    if (selected?.read_only && !archiveOpen) setArchiveOpen(true);
  }, [selected, archiveOpen]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    if (!current || !body.trim() || readOnly) return;
    try {
      await sendChatMessage(current, body.trim());
      setBody("");
      if (inputRef.current) {
        inputRef.current.style.height = "auto";
      }
      const data = await listChatMessages(current);
      setMessages(data.messages);
      loadChats().catch(() => undefined);
    } catch (error) {
      catchError(error, toast);
    }
  }

  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  function onComposerInput() {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }

  function selectChat(id: string) {
    setCurrent(id);
    setAttachOpen(false);
    if (window.matchMedia("(max-width: 900px)").matches) setRailOpen(false);
  }

  return (
    <div className={`chat-workspace${!railOpen ? " rail-collapsed" : ""}`}>
      <aside className={`chat-rail${railOpen ? "" : " is-collapsed"}`} aria-label="Чат жагсаалт">
        <div className="chat-rail-head">
          <h1>Чат</h1>
          <label className="chat-search">
            <Search size={16} strokeWidth={1.9} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Мессеж хайх"
              aria-label="Мессеж хайх"
            />
          </label>
        </div>

        <div className="chat-rail-body">
          <section className="chat-rail-section">
            <span className="chat-rail-label">Идэвхтэй төслүүд</span>
            {activeChats.length === 0 && <p className="chat-rail-empty">Идэвхтэй чат алга.</p>}
            {activeChats.map((chat) => (
              <ChatRow key={chat.id} chat={chat} active={current === chat.id} onSelect={selectChat} />
            ))}
          </section>

          <section className="chat-rail-section">
            <button
              type="button"
              className="chat-archive-toggle"
              aria-expanded={archiveOpen}
              onClick={() => setArchiveOpen((value) => !value)}
            >
              <span>Архив</span>
              {archiveOpen ? <ChevronUp size={16} strokeWidth={2} aria-hidden="true" /> : <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />}
            </button>
            {archiveOpen && (
              <div className="chat-archive-list">
                {archivedChats.length === 0 && <p className="chat-rail-empty">Архив хоосон.</p>}
                {archivedChats.map((chat) => (
                  <ChatRow key={chat.id} chat={chat} active={current === chat.id} onSelect={selectChat} archived />
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>

      <main className="chat-main">
        {!selected ? (
          <div className="chat-empty">
            <span className="chat-empty-icon" aria-hidden="true">
              <MessageSquare size={24} strokeWidth={1.8} />
            </span>
            <h2>Чат сонгоно уу</h2>
            <p>Төслийн харилцан яриа энд харагдана.</p>
          </div>
        ) : (
          <>
            <header className="chat-thread-head">
              <div className="chat-thread-title">
                <button
                  type="button"
                  className="chat-rail-toggle"
                  aria-expanded={railOpen}
                  aria-label={railOpen ? "Чат жагсаалт нуух" : "Чат жагсаалт нээх"}
                  onClick={() => setRailOpen((value) => !value)}
                >
                  <Hash size={18} strokeWidth={1.9} aria-hidden="true" />
                </button>
                {selected.read_only ? (
                  <Archive size={18} strokeWidth={1.9} className="chat-thread-status-icon" aria-hidden="true" />
                ) : (
                  <span className="chat-dot chat-dot-primary" aria-hidden="true" />
                )}
                <h2>{selected.project.name}</h2>
                {selected.read_only ? (
                  <span className="chat-pill muted">Төсөл дууссан</span>
                ) : (
                  <span className="chat-pill success">Идэвхтэй</span>
                )}
              </div>
              <div className="chat-thread-meta">
                <span className="chat-brand-chip">{selected.project.brand}</span>
              </div>
            </header>

            <div ref={streamRef} className="chat-stream" id="messages-stream">
              {messages.length === 0 ? (
                <div className="chat-empty in-stream">
                  <span className="chat-empty-icon" aria-hidden="true">
                    <MessageSquare size={24} strokeWidth={1.8} />
                  </span>
                  <h3>{selected.project.name}</h3>
                  <p>Энэ төслийн харилцан яриа энд эхэлнэ. Эхний мессежээ илгээнэ үү.</p>
                </div>
              ) : (
                stream.map((item) =>
                  item.type === "day" ? (
                    <div key={`day-${item.key}`} className="chat-day">
                      <span />
                      <time>{item.label}</time>
                      <span />
                    </div>
                  ) : (
                    <article key={item.message.id} className={`chat-msg${item.message.mine ? " mine" : ""}`}>
                      <span className={`chat-avatar${item.message.mine ? " primary" : ""}`} aria-hidden="true">
                        {initials(item.message.sender.name)}
                      </span>
                      <div className="chat-msg-body">
                        <div className="chat-msg-meta">
                          <strong>{item.message.sender.name}</strong>
                          <time dateTime={item.message.created_at}>{formatTime(item.message.created_at)}</time>
                        </div>
                        {item.message.body ? <p>{item.message.body}</p> : null}
                        {item.message.attachment ? (
                          <div className="chat-attach-card">
                            <div className="chat-attach-main">
                              <span className="chat-attach-icon" aria-hidden="true">
                                <FileText size={18} strokeWidth={1.8} />
                              </span>
                              <div className="chat-attach-meta">
                                <strong>{item.message.attachment.name}</strong>
                                <span className="muted">
                                  {item.message.attachment.size != null
                                    ? formatBytes(item.message.attachment.size)
                                    : "Материал"}
                                </span>
                              </div>
                            </div>
                            <Link to="/files" className="chat-attach-link">
                              Материал хэсэгт харах
                            </Link>
                          </div>
                        ) : null}
                      </div>
                    </article>
                  ),
                )
              )}
            </div>

            {readOnly ? (
              <footer className="chat-composer locked">
                <Lock size={18} strokeWidth={1.9} aria-hidden="true" />
                <p>Энэ төсөл дууссан тул харилцан яриаг архивласан байна.</p>
              </footer>
            ) : (
              <footer className="chat-composer">
                {attachOpen && selected.project.id ? (
                  <div className="chat-attach-panel">
                    <GoldenRetrieverUploader
                      compact
                      projectId={selected.project.id}
                      onToast={(text, bad) => toast(text, bad)}
                      onUploaded={async (result) => {
                        try {
                          await sendChatMessage(selected.id, result.name, result.id);
                          setAttachOpen(false);
                          const data = await listChatMessages(selected.id);
                          setMessages(data.messages);
                          loadChats().catch(() => undefined);
                        } catch (error) {
                          catchError(error, toast);
                        }
                      }}
                    />
                  </div>
                ) : null}
                <form className="chat-composer-form" onSubmit={send}>
                  <button
                    type="button"
                    className="chat-attach-btn"
                    aria-label="Файл хавсаргах"
                    aria-expanded={attachOpen}
                    onClick={() => setAttachOpen((value) => !value)}
                  >
                    <Paperclip size={18} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={body}
                    onChange={(event) => {
                      setBody(event.target.value);
                      onComposerInput();
                    }}
                    onKeyDown={onComposerKey}
                    placeholder="Мессеж бичих..."
                    aria-label="Мессеж бичих"
                  />
                  <button type="submit" className="chat-send" disabled={!body.trim()}>
                    <span>Илгээх</span>
                    <Send size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </form>
              </footer>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function ChatRow({
  chat,
  active,
  onSelect,
  archived = false,
}: {
  chat: ChatListRow;
  active: boolean;
  onSelect: (id: string) => void;
  archived?: boolean;
}) {
  return (
    <button
      type="button"
      className={`chat-row${active ? " active" : ""}${archived ? " archived" : ""}`}
      onClick={() => onSelect(chat.id)}
    >
      <div className="chat-row-top">
        <div className="chat-row-title">
          {archived ? (
            <Archive size={16} strokeWidth={1.8} aria-hidden="true" />
          ) : (
            <span className="chat-dot chat-dot-primary" aria-hidden="true" />
          )}
          <span className="chat-row-name">{chat.project.name}</span>
        </div>
        {chat.unread > 0 && !archived ? <span className="chat-unread">{chat.unread}</span> : null}
        {archived ? <span className="chat-archived-tag">Архивласан</span> : null}
      </div>
      <span className="chat-row-preview">{chat.last_message || (archived ? "Архивласан төсөл" : "Шинэ төсөл үүссэн")}</span>
    </button>
  );
}
