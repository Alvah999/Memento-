import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { FolderKanban, MessageCircle, Users, Smile, Paperclip, AtSign, Pin, Send } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useBrand } from "../brand";
import {
  broadcastChatTyping,
  createChat,
  deleteChatMessage,
  downloadAttachment,
  editChatMessage,
  listChatCandidates,
  listChatMessages,
  listChats,
  markChatRead,
  pinChatMessage,
  reactChatMessage,
  searchChatMessages,
  sendChatMessage,
  subscribeChatMessages,
  type ChatListRow,
  type ChatMessage,
} from "../lib/data";
import { catchError, useApp } from "../App";
import { useT } from "../lib/i18n";
import { dataBackend } from "../lib/supabase/client";
import { CompactDeliverables, deliverableIds, type DeliverableRef } from "../components/CompactDeliverables";

const QUICK_EMOJI = ["👍", "❤️", "😂", "🎉", "👀", "🙏"];

function isImage(mime?: string, name?: string) {
  if (mime?.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(name || "");
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "?";
}

function ChatIcon({ kind }: { kind: ChatListRow["kind"] }) {
  if (kind === "project") return <FolderKanban size={16} aria-hidden />;
  if (kind === "group") return <Users size={16} aria-hidden />;
  return <MessageCircle size={16} aria-hidden />;
}

export function ChatsPage() {
  const { me, toast } = useApp();
  const t = useT();
  const { matches, matchesId, brandId, brands } = useBrand();
  const [params, setParams] = useSearchParams();
  const requestedChat = params.get("chat");
  const requestedProject = params.get("project");
  const [chats, setChats] = useState<ChatListRow[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [receipts, setReceipts] = useState<{ user_id: string; name: string; last_read_at: string }[]>([]);
  const [readOnly, setReadOnly] = useState(true);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<DeliverableRef[]>([]);
  const [uploadsBusy, setUploadsBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [chatsLoading, setChatsLoading] = useState(true);
  const [chatsError, setChatsError] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchHits, setSearchHits] = useState<{ id: string; body: string; sender_name: string }[]>([]);
  const [typingLabel, setTypingLabel] = useState("");
  const [composerEmojiOpen, setComposerEmojiOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [candidates, setCandidates] = useState<{ id: string; name: string }[]>([]);
  const [composeOpen, setComposeOpen] = useState<"direct" | "group" | null>(null);
  const [composeTitle, setComposeTitle] = useState("");
  const [composePeople, setComposePeople] = useState<string[]>([]);
  const [mobilePane, setMobilePane] = useState<"list" | "thread">("list");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimer = useRef(0);
  const activeBrandId = useMemo(() => {
    if (brandId && brandId !== "all") return brandId;
    return brands.find((row) => row.id !== "all")?.id || "";
  }, [brandId, brands]);

  const visible = useMemo(
    () =>
      chats.filter(
        (row) =>
          matchesId(row.brand_id) ||
          (!row.brand_id && (!row.project.brand || matches(row.project.brand))),
      ),
    [chats, matches, matchesId],
  );

  async function loadChats() {
    setChats(await listChats());
  }

  useEffect(() => {
    let cancelled = false;
    listChats()
      .then((rows) => {
        if (!cancelled) setChats(rows);
      })
      .catch((error: unknown) => {
        if (!cancelled) setChatsError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setChatsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeBrandId || dataBackend() !== "supabase") return;
    listChatCandidates(activeBrandId)
      .then(setCandidates)
      .catch(() => setCandidates([]));
  }, [activeBrandId]);

  useEffect(() => {
    if (requestedChat || requestedProject) {
      const requested = visible.find((row) => row.id === requestedChat || row.project.id === requestedProject);
      setCurrent(requested?.id ?? null);
      if (requested) setMobilePane("thread");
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
    setReceipts([]);
    setReadOnly(true);
    setBody("");
    setFiles([]);
    setUploadsBusy(false);
    setReplyTo(null);
    setEditingId(null);
    setSearch("");
    setSearchHits([]);
    setTypingLabel("");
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
      setReceipts(("receipts" in data && data.receipts) || []);
      const newest = [...data.messages].reverse().find((row) => !row.deleted_at)?.id ?? "";
      if (!newest || newest === markedThrough || document.hidden) return;
      await markChatRead(current!, newest);
      if (stop) return;
      markedThrough = newest;
      setChats((rows) => rows.map((row) => (row.id === current ? { ...row, unread: 0 } : row)));
    }
    pull().catch((error) => catchError(error, toast));
    const unsubscribe = subscribeChatMessages(
      current,
      () => {
        if (document.hidden) return;
        pull().catch(() => undefined);
      },
      (payload) => {
        if (!payload.typing || payload.user_id === me?.id) {
          setTypingLabel("");
          return;
        }
        setTypingLabel(`${payload.name} ${t("chats.typing")}`);
        window.clearTimeout(typingTimer.current);
        typingTimer.current = window.setTimeout(() => setTypingLabel(""), 2500);
      },
    );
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
      window.clearTimeout(typingTimer.current);
    };
  }, [current, toast, me?.id, t]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, typingLabel]);

  useEffect(() => {
    if (!current || search.trim().length < 2) {
      setSearchHits([]);
      return;
    }
    const handle = window.setTimeout(() => {
      searchChatMessages(current, search.trim())
        .then((rows) => setSearchHits(Array.isArray(rows) ? rows : []))
        .catch(() => setSearchHits([]));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [current, search]);

  async function refreshThread() {
    if (!current) return;
    const data = await listChatMessages(current);
    setMessages(data.messages);
    setReadOnly(data.read_only);
    setReceipts(("receipts" in data && data.receipts) || []);
    await loadChats();
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!current || sending || uploadsBusy || (!body.trim() && files.length === 0 && !editingId)) return;
    setSending(true);
    try {
      if (editingId) {
        await editChatMessage(editingId, body);
        setEditingId(null);
      } else {
        await sendChatMessage(current, body, deliverableIds(files), replyTo?.id || null);
        setReplyTo(null);
        setFiles([]);
      }
      setBody("");
      await refreshThread();
    } catch (error) {
      catchError(error, toast);
    } finally {
      setSending(false);
    }
  }

  function onBodyChange(value: string) {
    setBody(value);
    if (!current || !me || readOnly) return;
    void broadcastChatTyping(current, { user_id: me.id, name: me.name, typing: true });
    if (value.includes("@")) setMentionOpen(true);
  }

  function insertMention(name: string) {
    const at = body.lastIndexOf("@");
    const next = `${body.slice(0, at < 0 ? body.length : at)}@${name.replace(/\s+/g, "")} `;
    setBody(next);
    setMentionOpen(false);
  }

  async function onCreateChat() {
    if (!activeBrandId || !composeOpen || composePeople.length === 0) return;
    try {
      const id = await createChat(
        composeOpen,
        activeBrandId,
        composePeople,
        composeOpen === "group" ? composeTitle.trim() : "",
      );
      setComposeOpen(null);
      setComposePeople([]);
      setComposeTitle("");
      await loadChats();
      setParams({ chat: id }, { replace: true });
      setMobilePane("thread");
    } catch (error) {
      catchError(error, toast);
    }
  }

  const active = visible.find((chat) => chat.id === current) || null;
  const pinned = messages.filter((row) => row.pinned && !row.deleted_at);

  function seenLabel(message: ChatMessage) {
    if (!message.mine || !receipts.length) return "";
    const seen = receipts.filter((row) => row.last_read_at >= message.created_at);
    if (!seen.length) return "";
    return `${t("chats.seenBy")}: ${seen.map((row) => row.name).slice(0, 3).join(", ")}`;
  }

  return (
    <div className="page">
      <div className="page-head mementos-chat-head">
        <h1>{t("chats.title")}</h1>
        <div className="mementos-chat-head-actions">
          <button type="button" className="btn ghost" disabled={!activeBrandId} onClick={() => setComposeOpen("direct")}>
            {t("chats.newDm")}
          </button>
          <button type="button" className="btn ghost" disabled={!activeBrandId} onClick={() => setComposeOpen("group")}>
            {t("chats.newGroup")}
          </button>
        </div>
      </div>

      {composeOpen && (
        <div className="mementos-chat-compose-panel" role="dialog" aria-label={t("chats.new")}>
          <strong>{composeOpen === "direct" ? t("chats.newDm") : t("chats.newGroup")}</strong>
          {composeOpen === "group" && (
            <input
              value={composeTitle}
              onChange={(event) => setComposeTitle(event.target.value)}
              placeholder={t("chats.groupTitle")}
              aria-label={t("chats.groupTitle")}
            />
          )}
          <div className="mementos-chat-people">
            <span className="muted">{t("chats.pickPeople")}</span>
            {candidates.map((person) => {
              const on = composePeople.includes(person.id);
              return (
                <button
                  key={person.id}
                  type="button"
                  className={`mementos-chat-person${on ? " active" : ""}`}
                  onClick={() =>
                    setComposePeople((ids) =>
                      on ? ids.filter((id) => id !== person.id) : composeOpen === "direct" ? [person.id] : [...ids, person.id],
                    )
                  }
                >
                  <span className="mementos-chat-avatar" aria-hidden>
                    {initials(person.name)}
                  </span>
                  {person.name}
                </button>
              );
            })}
          </div>
          <div className="mementos-chat-compose-actions">
            <button type="button" className="btn ghost" onClick={() => setComposeOpen(null)}>
              {t("chats.cancel")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={
                !composePeople.length || (composeOpen === "group" && composeTitle.trim().length < 1)
              }
              onClick={() => void onCreateChat()}
            >
              {t("chats.create")}
            </button>
          </div>
        </div>
      )}

      <div className={`mementos-chat-shell mementos-chat-shell--${mobilePane}`}>
        <div className="mementos-chat-list" role="listbox" aria-label={t("chats.conversations")}>
          {visible.map((chat) => (
            <button
              key={chat.id}
              type="button"
              role="option"
              aria-selected={current === chat.id}
              className={`mementos-chat-list-item${current === chat.id ? " active" : ""}`}
              disabled={sending}
              onClick={() => {
                setParams({ chat: chat.id }, { replace: true });
                setMobilePane("thread");
              }}
            >
              <span className="mementos-chat-list-icon" data-kind={chat.kind}>
                <ChatIcon kind={chat.kind} />
              </span>
              <span className="mementos-chat-list-copy">
                <strong>{chat.title || chat.project.name}</strong>
                <span className="muted">
                  {chat.unread ? `${chat.unread} ${t("chats.unread")}` : chat.last_message || t("chats.noPreview")}
                </span>
              </span>
              {chat.unread ? <span className="mementos-chat-unread">{chat.unread}</span> : null}
            </button>
          ))}
          {chatsLoading && (
            <p className="empty" role="status" style={{ padding: 16 }}>
              {t("toast.loading")}
            </p>
          )}
          {chatsError && (
            <p className="mementos-form-error" role="alert">
              {chatsError}
            </p>
          )}
          {!chatsLoading && !chatsError && visible.length === 0 && (
            <p className="empty" style={{ padding: 16 }}>
              {t("chats.empty")}
            </p>
          )}
        </div>

        <div className="mementos-chat-pane">
          <div className="mementos-chat-pane-head">
            <button type="button" className="btn ghost mementos-chat-back" onClick={() => setMobilePane("list")}>
              ←
            </button>
            <div className="mementos-chat-pane-title">
              <strong>{active?.title || active?.project.name || t("chats.select")}</strong>
              {typingLabel ? <span className="muted mementos-chat-typing">{typingLabel}</span> : null}
            </div>
            {current ? (
              <input
                className="mementos-chat-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("chats.search")}
                aria-label={t("chats.search")}
              />
            ) : null}
          </div>

          {searchHits.length > 0 && (
            <div className="mementos-chat-search-hits">
              {searchHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  className="mementos-chat-search-hit"
                  onClick={() => document.getElementById(`msg-${hit.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                >
                  <strong>{hit.sender_name}</strong>
                  <span>{hit.body.slice(0, 100)}</span>
                </button>
              ))}
            </div>
          )}

          {pinned.length > 0 && (
            <div className="mementos-chat-pins">
              <Pin size={14} aria-hidden />
              <span>{t("chats.pinned")}:</span>
              {pinned.slice(0, 3).map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="mementos-chat-pin-chip"
                  onClick={() => document.getElementById(`msg-${row.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
                >
                  {(row.body || row.attachments?.[0]?.name || "…").slice(0, 40)}
                </button>
              ))}
            </div>
          )}

          <div className="mementos-chat-messages">
            {messages.map((message) => (
              <div
                id={`msg-${message.id}`}
                key={message.id}
                className={`mementos-bubble ${message.mine ? "mine" : "theirs"}${message.deleted_at ? " deleted" : ""}`}
              >
                {!message.mine && (
                  <div className="meta mementos-chat-sender">
                    <span className="mementos-chat-avatar tiny" aria-hidden>
                      {initials(message.sender.name)}
                    </span>
                    {message.sender.name}
                  </div>
                )}
                {message.parent_preview ? (
                  <div className="mementos-chat-reply-preview">{message.parent_preview}</div>
                ) : null}
                {message.deleted_at ? (
                  <div className="message-body muted">{t("chats.deleted")}</div>
                ) : (
                  <>
                    {message.body ? <div className="message-body">{message.body}</div> : null}
                    {(message.attachments || []).length > 0 && (
                      <ul className="chat-attachments">
                        {message.attachments!.map((file) => (
                          <li key={file.id}>
                            {isImage(file.mime, file.name) ? (
                              <button
                                type="button"
                                className="mementos-chat-image-preview"
                                onClick={() => downloadAttachment(file.id, file.name).catch((error) => catchError(error, toast))}
                              >
                                {file.name}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn ghost"
                                onClick={() => downloadAttachment(file.id, file.name).catch((error) => catchError(error, toast))}
                              >
                                {file.name}
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
                <div className="mementos-chat-bubble-meta">
                  {message.edited_at && !message.deleted_at ? <span className="muted">{t("chats.edited")}</span> : null}
                  {message.pinned ? <Pin size={12} aria-label={t("chats.pinned")} /> : null}
                  {seenLabel(message) ? <span className="muted">{seenLabel(message)}</span> : null}
                </div>
                {(message.reactions || []).length > 0 && (
                  <div className="mementos-chat-reactions">
                    {message.reactions!.map((reaction) => (
                      <button
                        key={reaction.emoji}
                        type="button"
                        className={`mementos-chat-reaction${reaction.mine ? " mine" : ""}`}
                        onClick={() =>
                          reactChatMessage(message.id, reaction.emoji)
                            .then(refreshThread)
                            .catch((error) => catchError(error, toast))
                        }
                      >
                        {reaction.emoji} {reaction.count}
                      </button>
                    ))}
                  </div>
                )}
                {!message.deleted_at && !readOnly && (
                  <div className="mementos-chat-actions">
                    <button type="button" onClick={() => setReplyTo(message)}>
                      {t("chats.reply")}
                    </button>
                    {QUICK_EMOJI.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() =>
                          reactChatMessage(message.id, emoji)
                            .then(refreshThread)
                            .catch((error) => catchError(error, toast))
                        }
                      >
                        {emoji}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        pinChatMessage(message.id)
                          .then(refreshThread)
                          .catch((error) => catchError(error, toast))
                      }
                    >
                      {message.pinned ? t("chats.unpin") : t("chats.pin")}
                    </button>
                    {message.mine && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(message.id);
                            setBody(message.body);
                            setReplyTo(null);
                          }}
                        >
                          {t("chats.edit")}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            deleteChatMessage(message.id)
                              .then(refreshThread)
                              .catch((error) => catchError(error, toast))
                          }
                        >
                          {t("chats.delete")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
            {messages.length === 0 && <p className="empty">{t("chats.noMessages")}</p>}
            <div ref={messagesEndRef} />
          </div>

          {(replyTo || editingId) && (
            <div className="mementos-chat-context-bar">
              <span>{editingId ? t("chats.edit") : t("chats.reply")}: {(replyTo?.body || body).slice(0, 80)}</span>
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  setReplyTo(null);
                  setEditingId(null);
                  setBody("");
                }}
              >
                {t("chats.cancel")}
              </button>
            </div>
          )}

          {!readOnly && current ? (
            <div className="mementos-chat-attach">
              <CompactDeliverables
                key={current}
                projectId={active?.project.id || null}
                value={files}
                onChange={setFiles}
                onBusyChange={setUploadsBusy}
                label={t("chats.attach")}
                allowExisting
              />
            </div>
          ) : null}

          <form className="mementos-chat-composer" onSubmit={send}>
            <div className="mementos-chat-composer-tools">
              <button type="button" className="ghost-icon" aria-label={t("chats.attach")} disabled={readOnly || !current}>
                <Paperclip size={16} />
              </button>
              <button
                type="button"
                className="ghost-icon"
                aria-label={t("chats.emoji")}
                disabled={readOnly || !current}
                onClick={() => setComposerEmojiOpen((open) => !open)}
              >
                <Smile size={16} />
              </button>
              <button
                type="button"
                className="ghost-icon"
                aria-label={t("chats.mention")}
                disabled={readOnly || !current}
                onClick={() => {
                  setBody((value) => `${value}@`);
                  setMentionOpen(true);
                }}
              >
                <AtSign size={16} />
              </button>
            </div>
            {composerEmojiOpen && (
              <div className="mementos-chat-emoji-pop">
                {QUICK_EMOJI.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setBody((value) => `${value}${emoji}`);
                      setComposerEmojiOpen(false);
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
            {mentionOpen && candidates.length > 0 && (
              <div className="mementos-chat-mention-pop">
                {candidates.slice(0, 8).map((person) => (
                  <button key={person.id} type="button" onClick={() => insertMention(person.name)}>
                    {person.name}
                  </button>
                ))}
              </div>
            )}
            <input
              value={body}
              onChange={(event) => onBodyChange(event.target.value)}
              disabled={readOnly || !current || uploadsBusy || sending}
              placeholder={readOnly ? t("chats.readOnly") : t("chats.placeholder")}
              aria-label="Мессеж"
            />
            <button
              className="btn mementos-chat-send"
              disabled={readOnly || !current || uploadsBusy || sending || (!body.trim() && files.length === 0 && !editingId)}
            >
              <Send size={16} aria-hidden />
              Илгээх
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
