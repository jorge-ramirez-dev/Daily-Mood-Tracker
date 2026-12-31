import { toChat, type TChat } from "./chatStore";

// Encrypts a saved chat for export to a file. AES-GCM with a key derived from
// the user's passphrase (PBKDF2), so the file is unreadable without it, but
// the passphrase itself never leaves the browser.

const PBKDF2_ITERATIONS = 210_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

type TChatEnvelope = { v: 1; salt: string; iv: string; ciphertext: string };

const WRONG_PASSPHRASE_MESSAGE = "Wrong passphrase or corrupted file.";

const toBase64 = (bytes: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes)));

const fromBase64 = (value: string): Uint8Array => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

const deriveKey = async (passphrase: string, salt: BufferSource): Promise<CryptoKey> => {
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
};

export const encryptChat = async (chat: TChat, passphrase: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(chat));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);

  const envelope: TChatEnvelope = {
    v: 1,
    salt: toBase64(salt.buffer as ArrayBuffer),
    iv: toBase64(iv.buffer as ArrayBuffer),
    ciphertext: toBase64(ciphertext),
  };
  return JSON.stringify(envelope);
};

export const decryptChat = async (fileText: string, passphrase: string): Promise<TChat> => {
  let envelope: Partial<TChatEnvelope>;
  try {
    envelope = JSON.parse(fileText);
  } catch {
    throw new Error(WRONG_PASSPHRASE_MESSAGE);
  }
  if (envelope.v !== 1 || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
    throw new Error(WRONG_PASSPHRASE_MESSAGE);
  }

  try {
    const key = await deriveKey(passphrase, fromBase64(envelope.salt) as BufferSource);
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(envelope.iv) as BufferSource },
      key,
      fromBase64(envelope.ciphertext) as BufferSource
    );
    const chat = toChat(JSON.parse(new TextDecoder().decode(plaintext)));
    if (!chat) throw new Error(WRONG_PASSPHRASE_MESSAGE);
    return chat;
  } catch {
    throw new Error(WRONG_PASSPHRASE_MESSAGE);
  }
};
