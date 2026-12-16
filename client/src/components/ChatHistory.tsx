import { useState } from "react";
import type { TChat } from "../utils/chatStore";

type TProps = {
  chats: TChat[];
  activeId: string;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onDeleteAll: () => void;
  onNewChat: () => void;
};

const formatWhen = (timestamp: number): string =>
  new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const ALL = "all";

// Saved conversations, newest first. Deleting cannot be undone, so it takes a
// second press on the same button.
export const ChatHistory = ({ chats, activeId, onOpen, onDelete, onDeleteAll, onNewChat }: TProps) => {
  const [confirming, setConfirming] = useState<string | null>(null);

  const handleDelete = (id: string) => {
    if (confirming !== id) {
      setConfirming(id);
      return;
    }
    setConfirming(null);
    if (id === ALL) onDeleteAll();
    else onDelete(id);
  };

  return (
    <div className="chat-history">
      <div className="chat-history__top">
        <h3 className="chat-history__title">Chat history</h3>
        <button type="button" className="ask-ai__ghost" onClick={onNewChat}>
          New chat
        </button>
      </div>
      <p className="chat-history__note">
        Saved only in this browser. Not part of cloud sync or backups, and gone if you clear this site's data.
      </p>

      {chats.length === 0 ? (
        <p className="chat-history__empty">No saved chats yet. Ask something and it will appear here.</p>
      ) : (
        <ul className="chat-history__list">
          {chats.map((chat) => (
            <li key={chat.id} className={`chat-history__item${chat.id === activeId ? " chat-history__item--active" : ""}`}>
              <button type="button" className="chat-history__open" onClick={() => onOpen(chat.id)}>
                <span className="chat-history__name">{chat.title}</span>
                <span className="chat-history__meta">
                  {formatWhen(chat.updatedAt)} · {chat.messages.length} {chat.messages.length === 1 ? "message" : "messages"}
                  {chat.id === activeId ? " · open" : ""}
                </span>
              </button>
              <button
                type="button"
                className={`chat-history__delete${confirming === chat.id ? " chat-history__delete--confirm" : ""}`}
                aria-label={confirming === chat.id ? `Confirm deleting "${chat.title}"` : `Delete "${chat.title}"`}
                onClick={() => handleDelete(chat.id)}
                onBlur={() => setConfirming((current) => (current === chat.id ? null : current))}
              >
                {confirming === chat.id ? "Confirm" : "Delete"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {chats.length > 1 && (
        <button
          type="button"
          className={`chat-history__delete chat-history__delete--all${confirming === ALL ? " chat-history__delete--confirm" : ""}`}
          onClick={() => handleDelete(ALL)}
          onBlur={() => setConfirming((current) => (current === ALL ? null : current))}
        >
          {confirming === ALL ? `Confirm: delete all ${chats.length} chats` : "Delete all chats"}
        </button>
      )}
    </div>
  );
};
