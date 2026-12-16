import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVE_CHAT_STORAGE_KEY,
  CHATS_STORAGE_KEY,
  MAX_CHATS,
  loadActiveChatId,
  loadChats,
  newChatId,
  removeAllChats,
  removeChat,
  saveActiveChatId,
  saveChats,
  titleFor,
  upsertChat,
  type TChat,
} from "../chatStore";
import type { TChatMessage } from "../../lib/llm/types";

// In-memory localStorage; `limit` makes setItem fail like a full browser store.
const memoryStorage = (initial: Record<string, string> = {}, limit = Infinity) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > limit) throw new Error("QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
  };
};

const user = (content: string): TChatMessage => ({ role: "user", content });
const assistant = (content: string): TChatMessage => ({ role: "assistant", content });
const chat = (id: string, updatedAt: number, messages: TChatMessage[] = [user(`q ${id}`), assistant("a")]): TChat => ({
  id,
  title: `q ${id}`,
  createdAt: updatedAt,
  updatedAt,
  messages,
});

test("titleFor uses the first question, on one line, shortened", () => {
  assert.equal(titleFor([user("  How was\n my   March? "), assistant("Fine")]), "How was my March?");
  const long = titleFor([user("x".repeat(200))]);
  assert.equal(long.length, 60);
  assert.ok(long.endsWith("…"));
  assert.equal(titleFor([]), "New chat");
  assert.equal(titleFor([assistant("only a reply")]), "New chat");
});

test("upsertChat saves a new chat and loadChats reads it back", () => {
  const storage = memoryStorage();
  const saved = upsertChat(storage, "a", [user("Compare October"), assistant("**Same** average")], 1000);
  assert.deepEqual(saved, [
    {
      id: "a",
      title: "Compare October",
      createdAt: 1000,
      updatedAt: 1000,
      messages: [user("Compare October"), assistant("**Same** average")],
    },
  ]);
  assert.deepEqual(loadChats(storage), saved);
});

test("upsertChat updates a chat in place, keeps its creation time and moves it to the top", () => {
  const storage = memoryStorage();
  upsertChat(storage, "a", [user("first")], 1000);
  upsertChat(storage, "b", [user("second")], 2000);
  const chats = upsertChat(storage, "a", [user("first"), assistant("reply")], 3000);
  assert.deepEqual(
    chats.map((item) => [item.id, item.createdAt, item.updatedAt, item.messages.length]),
    [
      ["a", 1000, 3000, 2],
      ["b", 2000, 2000, 1],
    ]
  );
});

test("upsertChat leaves an unchanged chat where it is, and ignores an empty one", () => {
  const storage = memoryStorage();
  upsertChat(storage, "a", [user("first")], 1000);
  upsertChat(storage, "b", [user("second")], 2000);
  const before = storage.data.get(CHATS_STORAGE_KEY);
  const chats = upsertChat(storage, "a", [user("first")], 9000);
  assert.deepEqual(chats.map((item) => item.id), ["b", "a"]);
  assert.equal(storage.data.get(CHATS_STORAGE_KEY), before);
  assert.deepEqual(upsertChat(storage, "c", [], 9000).map((item) => item.id), ["b", "a"]);
});

test("upsertChat keeps a chat saved meanwhile by another tab", () => {
  const storage = memoryStorage();
  upsertChat(storage, "mine", [user("mine")], 1000);
  saveChats(storage, [...loadChats(storage), chat("other-tab", 1500)]);
  const chats = upsertChat(storage, "mine", [user("mine"), assistant("answer")], 2000);
  assert.deepEqual(chats.map((item) => item.id), ["mine", "other-tab"]);
});

test("removeChat and removeAllChats", () => {
  const storage = memoryStorage();
  saveChats(storage, [chat("a", 1), chat("b", 2), chat("c", 3)]);
  assert.deepEqual(removeChat(storage, "b").map((item) => item.id), ["c", "a"]);
  assert.deepEqual(removeChat(storage, "missing").map((item) => item.id), ["c", "a"]);
  assert.deepEqual(removeAllChats(storage), []);
  assert.equal(storage.data.has(CHATS_STORAGE_KEY), false);
  assert.deepEqual(loadChats(storage), []);
});

test("saveChats keeps only the newest chats", () => {
  const storage = memoryStorage();
  const many = Array.from({ length: MAX_CHATS + 5 }, (_, index) => chat(`c${index}`, index));
  const kept = saveChats(storage, many);
  assert.equal(kept.length, MAX_CHATS);
  assert.equal(kept[0].id, `c${MAX_CHATS + 4}`);
  assert.ok(!kept.some((item) => item.id === "c0"));
});

test("saveChats drops the oldest chats when storage is full, never throws", () => {
  const big = (id: string, at: number) => chat(id, at, [user("q".repeat(400))]);
  const storage = memoryStorage({}, 1200);
  const kept = saveChats(storage, [big("old", 1), big("mid", 2), big("new", 3)]);
  assert.deepEqual(kept.map((item) => item.id), ["new", "mid"]);
  assert.deepEqual(loadChats(storage).map((item) => item.id), ["new", "mid"]);

  const tiny = memoryStorage({}, 10);
  assert.deepEqual(saveChats(tiny, [big("a", 1)]), []);
});

test("loadChats skips anything unreadable", () => {
  assert.deepEqual(loadChats(null), []);
  assert.deepEqual(loadChats(memoryStorage({ [CHATS_STORAGE_KEY]: "{not json" })), []);
  assert.deepEqual(loadChats(memoryStorage({ [CHATS_STORAGE_KEY]: '{"a":1}' })), []);
  const mixed = JSON.stringify([
    chat("good", 5),
    { id: "no-messages", messages: [] },
    { id: 7, messages: [user("x")] },
    "junk",
    null,
    { id: "partly", updatedAt: 9, messages: [user("kept"), { role: "system", content: "x" }, { role: "user" }] },
    chat("good", 99),
  ]);
  const chats = loadChats(memoryStorage({ [CHATS_STORAGE_KEY]: mixed }));
  assert.deepEqual(chats.map((item) => item.id), ["partly", "good"]);
  assert.deepEqual(chats[0], { id: "partly", title: "kept", createdAt: 9, updatedAt: 9, messages: [user("kept")] });
  assert.equal(chats[1].updatedAt, 5);
});

test("active chat id round-trips, and ids are unique", () => {
  const storage = memoryStorage();
  assert.equal(loadActiveChatId(storage), null);
  saveActiveChatId(storage, "abc");
  assert.equal(storage.data.get(ACTIVE_CHAT_STORAGE_KEY), "abc");
  assert.equal(loadActiveChatId(storage), "abc");
  assert.equal(loadActiveChatId(null), null);
  assert.notEqual(newChatId(), newChatId());
});
