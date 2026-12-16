import { useCallback, useEffect, useRef, useState } from "react";
import type { TChatMessage, TLLMConfig, TUsage } from "../lib/llm/types";
import type { TEntriesMap } from "../utils/types";
import { getProvider, loadLLMConfig, saveLLMConfig } from "../lib/llm";
import { withModelHint } from "../lib/llm/models";
import { withStatusHint } from "../lib/llm/retry";
import { buildMoodContext } from "../utils/moodContext";
import { dropEmptyReply, historyForRetry, windowChatHistory } from "../utils/chatWindow";
import {
  loadActiveChatId,
  loadChats,
  newChatId,
  removeAllChats,
  removeChat,
  saveActiveChatId,
  upsertChat,
  type TChat,
} from "../utils/chatStore";

export type TAskStatus = "idle" | "streaming" | "error";
export type TSessionUsage = { inputTokens: number; outputTokens: number };

// Error-handling ceilings only (not a UX cap): abort a single turn that streams
// unboundedly or hangs, so a provider bug or retry loop can't spend forever.
const RUNAWAY_CHAR_LIMIT = 100_000;
const RUNAWAY_TIMEOUT_MS = 120_000;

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
  const [sessionUsage, setSessionUsage] = useState<TSessionUsage>({ inputTokens: 0, outputTokens: 0 });

  const abortRef = useRef<AbortController | null>(null);
  const savedThisTurnRef = useRef(false);

  useEffect(() => {
    saveActiveChatId(getStorage(), chatId);
  }, [chatId]);

  // Save the open chat when a question is sent and when its reply ends, not
  // on every streamed word.
  useEffect(() => {
    if (status === "streaming") {
      if (savedThisTurnRef.current) return;
      savedThisTurnRef.current = true;
    } else {
      savedThisTurnRef.current = false;
    }
    const toSave = dropEmptyReply(messages);
    if (toSave.length === 0) return;
    setChats(upsertChat(getStorage(), chatId, toSave, Date.now()));
  }, [chatId, messages, status]);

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

  // Sends `history` (ending in the user's question) and streams the reply.
  const runTurn = useCallback(
    async (history: TChatMessage[]) => {
      setError(null);
      setWarning(null);
      setRetryNote(null);
      setMessages([...history, { role: "assistant", content: "" }]);
      setStatus("streaming");

      if (config.warnAfterMessages != null && history.length > config.warnAfterMessages) {
        setWarning(`You've sent ${history.length} messages this session — mind your provider costs.`);
      }

      const controller = new AbortController();
      abortRef.current = controller;
      let timedOut = false;
      const runawayTimer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, RUNAWAY_TIMEOUT_MS);

      const fail = (message: string) => {
        setRetryNote(null);
        setMessages(dropEmptyReply);
        setError(message);
        setStatus("error");
      };

      const system = buildMoodContext(entries, {
        includeNotes: config.includeNotes,
        includeDaily: config.includeDaily,
      });
      const windowed = windowChatHistory(history, config.maxHistoryTurns);

      let assistantText = "";
      let turnUsage: TUsage = null;

      const appendAssistant = (text: string) => {
        assistantText += text;
        setMessages((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "assistant", content: assistantText };
          return next;
        });
      };

      await getProvider(config.provider).sendChat({
        apiKey: config.apiKey,
        model: config.model,
        baseUrl: config.baseUrl,
        system,
        messages: windowed,
        signal: controller.signal,
        handlers: {
          onDelta: (text) => {
            // Stopped, or another chat was opened: this reply is not wanted.
            if (controller.signal.aborted) return;
            setRetryNote(null);
            appendAssistant(text);
            if (assistantText.length > RUNAWAY_CHAR_LIMIT) {
              controller.abort();
              fail("Response stopped: it grew unexpectedly large.");
            }
          },
          onUsage: (usage) => {
            turnUsage = usage;
          },
          onRetry: ({ attempt, maxAttempts }) => {
            if (controller.signal.aborted) return;
            setRetryNote(`Provider busy, trying again (${attempt} of ${maxAttempts})`);
          },
          onDone: () => {
            if (controller.signal.aborted) return;
            const finalUsage = turnUsage;
            if (finalUsage) {
              setSessionUsage((prev) => ({
                inputTokens: prev.inputTokens + finalUsage.inputTokens,
                outputTokens: prev.outputTokens + finalUsage.outputTokens,
              }));
            }
            setRetryNote(null);
            setMessages(dropEmptyReply);
            setStatus("idle");
          },
          onError: (message, httpStatus) => {
            if (controller.signal.aborted) return;
            fail(withStatusHint(withModelHint(message), httpStatus));
          },
        },
      });

      clearTimeout(runawayTimer);
      // An aborted request ends without onDone/onError; say why it stopped.
      if (timedOut) fail("The provider took too long to answer. Press Retry, or pick another model in Settings.");
      if (abortRef.current === controller) abortRef.current = null;
    },
    [config, entries]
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

  const isReady = config.consented && config.apiKey.length > 0;

  return {
    config,
    updateConfig,
    messages,
    status,
    error,
    warning,
    retryNote,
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
    canRetry,
    isReady,
  };
};
