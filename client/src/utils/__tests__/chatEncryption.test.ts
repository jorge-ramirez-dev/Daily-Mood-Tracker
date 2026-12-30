import test from "node:test";
import assert from "node:assert/strict";
import { decryptChat, encryptChat } from "../chatEncryption";
import type { TChat } from "../chatStore";

const chat: TChat = {
  id: "chat-1",
  title: "How was my week?",
  createdAt: 1000,
  updatedAt: 2000,
  messages: [
    { role: "user", content: "How was my week?" },
    { role: "assistant", content: "Mostly good, with one rough Tuesday." },
  ],
};

test("round-trips a chat with the same passphrase", async () => {
  const envelope = await encryptChat(chat, "correct horse battery staple");
  const decrypted = await decryptChat(envelope, "correct horse battery staple");
  assert.deepEqual(decrypted, chat);
});

test("the exported file does not contain the plaintext", async () => {
  const envelope = await encryptChat(chat, "correct horse battery staple");
  assert.ok(!envelope.includes("Mostly good"));
  assert.ok(!envelope.includes(chat.title));
});

test("rejects the wrong passphrase", async () => {
  const envelope = await encryptChat(chat, "correct horse battery staple");
  await assert.rejects(() => decryptChat(envelope, "wrong passphrase"));
});

test("rejects tampered ciphertext", async () => {
  const envelope = JSON.parse(await encryptChat(chat, "correct horse battery staple"));
  envelope.ciphertext = envelope.ciphertext.slice(0, -4) + (envelope.ciphertext.slice(-4) === "AAAA" ? "BBBB" : "AAAA");
  await assert.rejects(() => decryptChat(JSON.stringify(envelope), "correct horse battery staple"));
});

test("rejects garbage input without throwing a raw crypto exception", async () => {
  await assert.rejects(() => decryptChat("not json at all", "any passphrase"), /Wrong passphrase or corrupted file/);
  await assert.rejects(() => decryptChat(JSON.stringify({ v: 1 }), "any passphrase"), /Wrong passphrase or corrupted file/);
});
