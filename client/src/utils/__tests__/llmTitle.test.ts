import test from "node:test";
import assert from "node:assert/strict";
import { buildTitleMessages, cleanTitle, TITLE_MAX_LENGTH } from "../../lib/llm/title";
import { loadChats, setChatTitle, upsertChat } from "../chatStore";
import type { TChatMessage } from "../../lib/llm/types";

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};
const user = (content: string): TChatMessage => ({ role: "user", content });
const assistant = (content: string): TChatMessage => ({ role: "assistant", content });

test("cleanTitle strips what models add around a title", () => {
  assert.equal(cleanTitle("October 2025 vs October 2026"), "October 2025 vs October 2026");
  assert.equal(cleanTitle('"Comparing two Octobers."'), "Comparing two Octobers");
  assert.equal(cleanTitle("**Title:** Mood trends in spring\n\nHope that helps!"), "Mood trends in spring");
  assert.equal(cleanTitle("\n\n## «Mes de octubre»  "), "Mes de octubre");
  assert.equal(cleanTitle("Title - Weekday   patterns"), "Weekday patterns");
});

test("cleanTitle rejects empty output and shortens a long one", () => {
  for (const raw of ["", "   \n ", '""', "**"]) assert.equal(cleanTitle(raw), null);
  const long = cleanTitle("word ".repeat(40))!;
  assert.equal(long.length <= TITLE_MAX_LENGTH, true);
  assert.ok(long.endsWith("…"));
});

test("buildTitleMessages sends only clipped question and answer", () => {
  const [message, ...rest] = buildTitleMessages(`  ${"q".repeat(900)}  `, "a".repeat(5000));
  assert.equal(rest.length, 0);
  assert.equal(message.role, "user");
  assert.ok(message.content.length < 1400, String(message.content.length));
  assert.ok(message.content.startsWith("Question:\nqqq"));
  assert.ok(message.content.includes("\n\nAnswer:\naaa"));
});

test("an AI title replaces the first-question title and survives later turns", () => {
  const storage = memoryStorage();
  upsertChat(storage, "a", [user("how was october compared to last year?"), assistant("Same.")], 1000);
  upsertChat(storage, "b", [user("other")], 2000);
  assert.equal(loadChats(storage)[1].title, "how was october compared to last year?");

  const named = setChatTitle(storage, "a", "Two Octobers compared");
  assert.deepEqual(
    named.map((chat) => [chat.id, chat.title, chat.titled ?? false, chat.updatedAt]),
    [
      ["b", "other", false, 2000],
      ["a", "Two Octobers compared", true, 1000],
    ]
  );

  const later = upsertChat(storage, "a", [user("how was october compared to last year?"), assistant("Same."), user("and november?")], 3000);
  assert.equal(later[0].title, "Two Octobers compared");
  assert.equal(later[0].titled, true);
  assert.equal(loadChats(storage)[0].title, "Two Octobers compared");
});

test("setChatTitle does nothing for a chat that was deleted", () => {
  const storage = memoryStorage();
  upsertChat(storage, "a", [user("q")], 1000);
  assert.deepEqual(setChatTitle(storage, "gone", "Title").map((chat) => chat.title), ["q"]);
});
