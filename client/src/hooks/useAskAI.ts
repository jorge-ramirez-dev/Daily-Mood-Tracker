import { useCallback, useEffect, useRef, useState } from "react";
import type { TChatMessage, TLLMConfig, TUsage } from "../lib/llm/types";
import type { TEntriesMap } from "../utils/types";
import { getProvider, loadLLMConfig, saveLLMConfig } from "../lib/llm";
import { withModelHint } from "../lib/llm/models";
import { withStatusHint } from "../lib/llm/retry";
import { canContinueAfter, CONTINUE_PROMPT, describeEnd, type TEnd } from "../lib/llm/endReason";
import { buildTitleMessages, cleanTitle, TITLE_SYSTEM_PROMPT } from "../lib/llm/title";
import { buildMoodContext } from "../utils/moodContext";
import { dropEmptyReply, historyForRetry, windowChatHistory } from "../utils/chatWindow";
import { decryptChat, encryptChat } from "../utils/chatEncryption";
import { downloadTextFile } from "../utils/appHelpers";
import {
  loadActiveChatId,
  loadChats,
  newChatId,
  removeAllChats,
  removeChat,
  saveActiveChatId,
  setChatTitle,
  upsertChat,
  type TChat,
} from "../utils/chatStore";

// A readable file name from a chat title: lowercase, non-alphanumeric runs
// collapsed to one hyphen, trimmed.
const slugifyTitle = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "chat";

export type TAskStatus = "idle" | "streaming" | "error";
export type TSessionUsage = { inputTokens: number; outputTokens: number };

// Error-handling ceilings only (not a UX cap): abort a single turn that streams
// unboundedly or hangs, so a provider bug or retry loop can't spend forever.
const RUNAWAY_CHAR_LIMIT = 100_000;
// Counted from the last sign of life, not from the start: a long answer that
// keeps arriving is fine, a silent connection is not.
const STALL_TIMEOUT_MS = 120_000;
// How often an answer that broke off is continued without asking.
const MAX_AUTO_CONTINUES = 3;
const TITLE_TIMEOUT_MS = 30_000;

const getStorage = (): Storage | null => (typeof window === "undefined" ? null : window.localStorage);

export const useAskAI = (entries: TEntriesMap) => {
  const [config, setConfig] = useState<TLLMConfig>(() => loadLLMConfig(getStorage()));
  // Saved conversations. The one that was open is restored after a reload.
  const [chats, setChats] = useState<TChat[]>(() => loadChats(getStorage()));
  const [chatId, setChatId] = useState<string>(() => {
    const active = loadActiveChatId(getStorage());
    return active && loadChats(getStorage()).some((chat) => chat.id === active) ? active : newChatId();
  });
  const [messages, setMessages] = useState<TChatMessage[]>(
    () => loadChats(getStorage()).find((chat) => chat.id === loadActiveChatId(getStorage()))?.messages ?? []
  );
  const [status, setStatus] = useState<TAskStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  // Shown in the waiting bubble while a busy provider is being asked again.
  const [retryNote, setRetryNote] = useState<string | null>(null);
  // Set when the last answer was cut short: why, and whether asking the model
  // to continue is worth offering.
  const [cutOff, setCutOff] = useState<{ message: string; canContinue: boolean } | null>(null);
  const [sessionUsage, setSessionUsage] = useState<TSessionUsage>({ inputTokens: 0, outputTokens: 0 });

  // The provider accepted the current question (the connection worked).
  const [connected, setConnected] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const savedThisTurnRef = useRef(false);

  useEffect(() => {
    saveActiveChatId(getStorage(), chatId);
  }, [chatId]);

  // Save the open chat as soon as the provider accepts a question, and again
  // when its reply ends; not on every streamed word. A question that never
  // reached the provider (bad key, offline) is not saved.
  useEffect(() => {
    if (!connected) return;
    if (status === "streaming") {
      if (savedThisTurnRef.current) return;
      savedThisTurnRef.current = true;
    } else {
      savedThisTurnRef.current = false;
    }
    const toSave = dropEmptyReply(messages);
    if (toSave.length === 0) return;
    setChats(upsertChat(getStorage(), chatId, toSave, Date.now()));
  }, [chatId, connected, messages, status]);

  useEffect(() => {
    saveLLMConfig(getStorage(), config);
  }, [config]);

  const updateConfig = useCallback((patch: Partial<TLLMConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRetryNote(null);
    setMessages(dropEmptyReply);
    setStatus((prev) => (prev === "streaming" ? "idle" : prev));
  }, []);

  // Shows `next` as the open conversation; whatever was open stays saved.
  const showChat = useCallback(
    (id: string, next: TChatMessage[]) => {
      stop();
      setChatId(id);
      setMessages(next);
      setStatus("idle");
      setSessionUsage({ inputTokens: 0, outputTokens: 0 });
      setWarning(null);
      setError(null);
      setCutOff(null);
      setConnected(false);
    },
    [stop]
  );

  const newChat = useCallback(() => showChat(newChatId(), []), [showChat]);

  const openChat = useCallback(
    (id: string) => {
      const chat = loadChats(getStorage()).find((item) => item.id === id);
      if (chat) showChat(chat.id, chat.messages);
    },
    [showChat]
  );

  const deleteChat = useCallback(
    (id: string) => {
      if (id === chatId) showChat(newChatId(), []);
      setChats(removeChat(getStorage(), id));
    },
    [chatId, showChat]
  );

  const deleteAllChats = useCallback(() => {
    showChat(newChatId(), []);
    setChats(removeAllChats(getStorage()));
  }, [showChat]);

  // Encrypts the chat with the passphrase from Ask AI settings and downloads
  // it. The passphrase and plaintext never leave the browser.
  const exportChat = useCallback(
    async (id: string) => {
      if (!config.exportPassphrase) {
        window.alert("Set a chat export passphrase in Ask AI settings first.");
        return;
      }
      const chat = chats.find((item) => item.id === id);
      if (!chat) return;
      const envelope = await encryptChat(chat, config.exportPassphrase);
      downloadTextFile(envelope, `${slugifyTitle(chat.title)}.chat.json`, "application/json");
    },
    [chats, config.exportPassphrase]
  );

  // Decrypts a previously exported file with the same passphrase and adds it
  // as a new chat. Never overwrites an existing chat.
  const importChat = useCallback(
    async (file: File) => {
      if (!config.exportPassphrase) {
        window.alert("Set a chat export passphrase in Ask AI settings first.");
        return;
      }
      try {
        const chat = await decryptChat(await file.text(), config.exportPassphrase);
        const id = newChatId();
        setChats(upsertChat(getStorage(), id, chat.messages, Date.now()));
        showChat(id, chat.messages);
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Could not import this chat.");
      }
    },
    [config.exportPassphrase, showChat]
  );

  // Asks the model for a short name for a chat. Best effort: any failure
  // leaves the first-question title in place.
  const nameChat = useCallback(
    async (id: string, question: string, answer: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TITLE_TIMEOUT_MS);
      let raw = "";
      let usage: TUsage = null;
      let ok = false;
      await getProvider(config.provider).sendChat({
        apiKey: config.apiKey,
        model: config.model,
        baseUrl: config.baseUrl,
        system: TITLE_SYSTEM_PROMPT,
        messages: buildTitleMessages(question, answer),
        signal: controller.signal,
        handlers: {
          onDelta: (text) => {
            raw += text;
          },
          onUsage: (next) => {
            usage = next;
          },
          onDone: () => {
            ok = true;
          },
          onError: () => undefined,
        },
      });
      clearTimeout(timer);
      const spent = usage as TUsage;
      if (spent) {
        setSessionUsage((prev) => ({
          inputTokens: prev.inputTokens + spent.inputTokens,
          outputTokens: prev.outputTokens + spent.outputTokens,
        }));
      }
      const title = ok ? cleanTitle(raw) : null;
      if (title) setChats(setChatTitle(getStorage(), id, title));
    },
    [config.apiKey, config.baseUrl, config.model, config.provider]
  );

  // Sends `history` (ending in the user's question) and streams the reply.
  // An answer that breaks off (length limit, dropped connection) is continued
  // automatically into the same bubble.
  const runTurn = useCallback(
    async (history: TChatMessage[]) => {
      setError(null);
      setWarning(null);
      setRetryNote(null);
      setCutOff(null);
      setConnected(false);
      setMessages([...history, { role: "assistant", content: "" }]);
      setStatus("streaming");

      if (config.warnAfterMessages != null && history.length > config.warnAfterMessages) {
        setWarning(`You've sent ${history.length} messages this session — mind your provider costs.`);
      }

      const turnChatId = chatId;
      const controller = new AbortController();
      abortRef.current = controller;
      let timedOut = false;
      let stallTimer: ReturnType<typeof setTimeout> | undefined;
      const stillAlive = () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, STALL_TIMEOUT_MS);
      };
      stillAlive();

      let assistantText = "";
      let tooLarge = false;
      let isConnected = false;
      const used = { inputTokens: 0, outputTokens: 0 };

      const fail = (message: string) => {
        setRetryNote(null);
        setMessages(dropEmptyReply);
        // Say so when part of an answer is already on screen.
        setError(assistantText ? `The answer was cut off. ${message}` : message);
        setStatus("error");
      };

      const system = buildMoodContext(entries, {
        includeNotes: config.includeNotes,
        includeDaily: config.includeDaily,
      });
      const windowed = windowChatHistory(history, config.maxHistoryTurns);

      const appendAssistant = (text: string) => {
        assistantText += text;
        setMessages((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "assistant", content: assistantText };
          return next;
        });
      };

      type TOutcome =
        | { type: "done"; end: TEnd }
        | { type: "error"; message: string; httpStatus?: number }
        | { type: "stopped" };

      // One request to the provider; resolves with how it ended.
      const request = async (requestMessages: TChatMessage[]): Promise<TOutcome> => {
        let outcome: TOutcome = { type: "stopped" };
        let requestUsage: TUsage = null;
        await getProvider(config.provider).sendChat({
          apiKey: config.apiKey,
          model: config.model,
          baseUrl: config.baseUrl,
          system,
          messages: requestMessages,
          signal: controller.signal,
          handlers: {
            onDelta: (text) => {
              // Stopped, or another chat was opened: this reply is not wanted.
              if (controller.signal.aborted) return;
              stillAlive();
              setRetryNote(null);
              appendAssistant(text);
              if (assistantText.length > RUNAWAY_CHAR_LIMIT) {
                tooLarge = true;
                controller.abort();
              }
            },
            onActivity: () => {
              if (controller.signal.aborted) return;
              stillAlive();
              // The provider accepted the question: from here the chat is saved.
              if (!isConnected) {
                isConnected = true;
                setConnected(true);
              }
            },
            onUsage: (usage) => {
              requestUsage = usage;
            },
            onRetry: ({ attempt, maxAttempts }) => {
              if (controller.signal.aborted) return;
              stillAlive();
              setRetryNote(`Provider busy, trying again (${attempt} of ${maxAttempts})`);
            },
            onDone: (end) => {
              outcome = { type: "done", end };
            },
            onError: (message, httpStatus) => {
              outcome = { type: "error", message, httpStatus };
            },
          },
        });
        const spent = requestUsage as TUsage;
        if (spent) {
          used.inputTokens += spent.inputTokens;
          used.outputTokens += spent.outputTokens;
        }
        return controller.signal.aborted ? { type: "stopped" } : outcome;
      };

      let outcome = await request(windowed);
      let continued = 0;
      while (continued < MAX_AUTO_CONTINUES && assistantText) {
        // Broke off: ran out of room, or the connection failed mid-answer. An
        // HTTP error or a filter stop is not something repeating will fix.
        const brokeOff =
          (outcome.type === "done" && canContinueAfter(outcome.end)) ||
          (outcome.type === "error" && outcome.httpStatus == null);
        if (!brokeOff) break;

        continued += 1;
        setRetryNote(`The answer broke off, continuing (${continued} of ${MAX_AUTO_CONTINUES})`);
        const lengthBefore = assistantText.length;
        outcome = await request([
          ...windowed,
          { role: "assistant", content: assistantText },
          { role: "user", content: CONTINUE_PROMPT },
        ]);
        // A continuation that adds nothing will not get further by repeating.
        if (assistantText.length === lengthBefore) break;
      }

      clearTimeout(stallTimer);
      if (abortRef.current === controller) abortRef.current = null;
      if (used.inputTokens || used.outputTokens) {
        setSessionUsage((prev) => ({
          inputTokens: prev.inputTokens + used.inputTokens,
          outputTokens: prev.outputTokens + used.outputTokens,
        }));
      }

      if (outcome.type === "stopped") {
        // Stop, or another chat was opened, ends quietly. These two do not.
        if (tooLarge) fail("Response stopped: it grew unexpectedly large.");
        else if (timedOut) fail("The provider went silent for two minutes. Press Retry, or pick another model in Settings.");
        return;
      }

      if (outcome.type === "error") {
        fail(withStatusHint(withModelHint(outcome.message), outcome.httpStatus));
      } else {
        const cutOffMessage = describeEnd(outcome.end);
        // Nothing arrived at all: that is a failed question, with Retry.
        if (!assistantText) {
          fail(cutOffMessage ?? "The provider sent an empty answer.");
          return;
        }
        if (cutOffMessage) setCutOff({ message: cutOffMessage, canContinue: canContinueAfter(outcome.end) });
        setRetryNote(null);
        setStatus("idle");
      }

      // Name the chat after its first answered question.
      const question = history.find((message) => message.role === "user")?.content;
      const saved = loadChats(getStorage()).find((chat) => chat.id === turnChatId);
      if (assistantText && question && !saved?.titled) void nameChat(turnChatId, question, assistantText);
    },
    [chatId, config, entries, nameChat]
  );

  const send = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || status === "streaming") return;
      if (!config.consented || !config.apiKey) {
        setError("Add your API key and accept the consent notice before asking.");
        setStatus("error");
        return;
      }
      await runTurn([...messages, { role: "user", content: trimmed }]);
    },
    [config.apiKey, config.consented, messages, runTurn, status]
  );

  // Asks the last question again after a failure, without retyping it.
  const retryHistory = status === "error" ? historyForRetry(messages) : null;
  const canRetry = retryHistory !== null && config.consented && config.apiKey.length > 0;
  const retry = useCallback(async () => {
    if (status !== "error") return;
    const history = historyForRetry(messages);
    if (history) await runTurn(history);
  }, [messages, runTurn, status]);

  // Asks the model to carry on after an answer that ran out of room.
  const continueAnswer = useCallback(() => send(CONTINUE_PROMPT), [send]);

  const isReady = config.consented && config.apiKey.length > 0;

  return {
    config,
    updateConfig,
    messages,
    status,
    error,
    warning,
    retryNote,
    cutOff,
    continueAnswer,
    sessionUsage,
    send,
    stop,
    retry,
    chats,
    chatId,
    newChat,
    openChat,
    deleteChat,
    deleteAllChats,
    exportChat,
    importChat,
    canRetry,
    isReady,
  };
};
