import type { TChatMessage } from "../lib/llm/types";

// Saved Ask AI conversations. They live only in this browser's localStorage:
// they are not part of the entries file, cloud sync or backups, and are never
// sent anywhere except, when a chat is continued, to the AI provider as the
// conversation so far.

export type TChat = {
  id: string;
  title: string;
  // true once the title was written by the AI; until then it is the first
  // question, shortened.
  titled?: boolean;
  createdAt: number;
  updatedAt: number;
  messages: TChatMessage[];
};

export const CHATS_STORAGE_KEY = "mood-tracker.chats";
export const ACTIVE_CHAT_STORAGE_KEY = "mood-tracker.chats.active";
// Oldest chats beyond this are dropped, so history cannot crowd out mood data.
export const MAX_CHATS = 50;
const TITLE_LENGTH = 60;

type TStorage = Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;

export const newChatId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// First question, on one line, shortened.
export const titleFor = (messages: TChatMessage[]): string => {
  const first = messages.find((message) => message.role === "user")?.content ?? "";
  const line = first.replace(/\s+/g, " ").trim();
  if (!line) return "New chat";
  return line.length > TITLE_LENGTH ? `${line.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : line;
};

const isMessage = (value: unknown): value is TChatMessage => {
  const message = value as TChatMessage | null;
  return (
    typeof message === "object" &&
    message !== null &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string"
  );
};

export const toChat = (value: unknown): TChat | null => {
  const chat = value as Partial<TChat> | null;
  if (typeof chat !== "object" || chat === null) return null;
  if (typeof chat.id !== "string" || !chat.id || !Array.isArray(chat.messages)) return null;
  const messages = chat.messages.filter(isMessage);
  if (messages.length === 0) return null;
  const updatedAt = typeof chat.updatedAt === "number" && Number.isFinite(chat.updatedAt) ? chat.updatedAt : 0;
  const createdAt = typeof chat.createdAt === "number" && Number.isFinite(chat.createdAt) ? chat.createdAt : updatedAt;
  const title = typeof chat.title === "string" && chat.title ? chat.title : titleFor(messages);
  return { id: chat.id, title, ...(chat.titled === true ? { titled: true } : {}), createdAt, updatedAt, messages };
};

const newestFirst = (chats: TChat[]): TChat[] => [...chats].sort((a, b) => b.updatedAt - a.updatedAt);

// Newest first. Anything unreadable is skipped, never thrown.
export const loadChats = (storage: TStorage): TChat[] => {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(CHATS_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const chats = parsed
      .map(toChat)
      .filter((chat): chat is TChat => chat !== null && !seen.has(chat.id) && (seen.add(chat.id), true));
    return newestFirst(chats);
  } catch {
    return [];
  }
};

// Writes the list and returns what was actually kept. When the browser's
// storage is full, the oldest chats are dropped until it fits.
export const saveChats = (storage: TStorage, chats: TChat[]): TChat[] => {
  let kept = newestFirst(chats).slice(0, MAX_CHATS);
  if (!storage) return kept;
  while (true) {
    try {
      if (kept.length === 0) storage.removeItem(CHATS_STORAGE_KEY);
      else storage.setItem(CHATS_STORAGE_KEY, JSON.stringify(kept));
      return kept;
    } catch {
      if (kept.length === 0) return kept;
      kept = kept.slice(0, -1);
    }
  }
};

const sameMessages = (a: TChatMessage[], b: TChatMessage[]): boolean =>
  a.length === b.length && a.every((message, index) => message.role === b[index].role && message.content === b[index].content);

// Adds the chat or replaces its messages. Reads storage first so a chat saved
// from another tab is not overwritten. Opening a chat without changing it
// does not move it to the top.
export const upsertChat = (storage: TStorage, id: string, messages: TChatMessage[], now: number): TChat[] => {
  const chats = loadChats(storage);
  if (messages.length === 0) return chats;
  const existing = chats.find((chat) => chat.id === id);
  if (existing && sameMessages(existing.messages, messages)) return chats;
  const chat: TChat = {
    id,
    ...(existing?.titled ? { title: existing.title, titled: true } : { title: titleFor(messages) }),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    messages,
  };
  return saveChats(storage, [chat, ...chats.filter((other) => other.id !== id)]);
};

// Names a saved chat without moving it in the list. Does nothing if the chat
// was deleted meanwhile.
export const setChatTitle = (storage: TStorage, id: string, title: string): TChat[] => {
  const chats = loadChats(storage);
  if (!chats.some((chat) => chat.id === id)) return chats;
  return saveChats(
    storage,
    chats.map((chat) => (chat.id === id ? { ...chat, title, titled: true } : chat))
  );
};

export const removeChat = (storage: TStorage, id: string): TChat[] =>
  saveChats(storage, loadChats(storage).filter((chat) => chat.id !== id));

export const removeAllChats = (storage: TStorage): TChat[] => saveChats(storage, []);

export const loadActiveChatId = (storage: TStorage): string | null => {
  try {
    return storage?.getItem(ACTIVE_CHAT_STORAGE_KEY) || null;
  } catch {
    return null;
  }
};

export const saveActiveChatId = (storage: TStorage, id: string): void => {
  try {
    storage?.setItem(ACTIVE_CHAT_STORAGE_KEY, id);
  } catch {
    // Forgetting which chat was open is harmless.
  }
};
