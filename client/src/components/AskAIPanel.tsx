import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAskAI } from "../hooks/useAskAI";
import { LLMSettings } from "./LLMSettings";
import { Markdown } from "./Markdown";
import { ChatHistory } from "./ChatHistory";
import { PROMPT_SUGGESTIONS } from "../constants/prompts";
import type { TEntriesMap } from "../utils/types";

type TProps = {
  entries: TEntriesMap;
  isOpen: boolean;
  onClose: () => void;
};

// Dark-launch switch, same pattern as ASK_AI_ENABLED in App.tsx: the
// passphrase field and chat Export/Import buttons only appear once set.
const CHAT_EXPORT_ENABLED = import.meta.env.VITE_ENABLE_CHAT_EXPORT === "true";

// Overlay bottom-sheet / docked panel rendered in a portal on top of the page.
// Stays mounted while closed (returns null) so the chat thread and session usage
// survive open/close; config persists via localStorage regardless.
export const AskAIPanel = ({ entries, isOpen, onClose }: TProps) => {
  const ai = useAskAI(entries);
  const [view, setView] = useState<"chat" | "settings" | "history">("chat");
  const showSettings = view === "settings";
  const setShowSettings = (show: boolean) => setView(show ? "settings" : "chat");
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [ai.messages, ai.error, ai.retryNote, ai.cutOff, view, isOpen]);

  // Land on Settings first when the panel opens unconfigured.
  useEffect(() => {
    if (isOpen && !ai.isReady) setShowSettings(true);
  }, [isOpen, ai.isReady]);

  if (!isOpen) return null;

  const handleSend = () => {
    const question = draft;
    setDraft("");
    ai.send(question);
  };

  const sessionTotal = ai.sessionUsage.inputTokens + ai.sessionUsage.outputTokens;

  return createPortal(
    <div className="ask-ai" role="dialog" aria-modal="true" aria-label="Ask AI">
      <button type="button" className="ask-ai__scrim" aria-label="Close" onClick={onClose} />

      <section className="ask-ai__panel">
        <header className="ask-ai__header">
          <span className="ask-ai__title">✦ Ask AI</span>
          <div className="ask-ai__header-actions">
            {view === "chat" ? (
              <>
                <button type="button" className="ask-ai__ghost" onClick={() => setView("history")}>
                  History
                </button>
                <button type="button" className="ask-ai__ghost" onClick={() => setView("settings")}>
                  Settings
                </button>
              </>
            ) : (
              <button type="button" className="ask-ai__ghost" onClick={() => setView("chat")}>
                Back to chat
              </button>
            )}
            <button type="button" className="ask-ai__ghost" aria-label="Close" onClick={onClose}>
              ✕
            </button>
          </div>
        </header>

        {showSettings ? (
          <div className="ask-ai__body">
            <LLMSettings config={ai.config} onUpdateConfig={ai.updateConfig} showExportSettings={CHAT_EXPORT_ENABLED} />
            {ai.isReady && (
              <button type="button" className="ask-ai__done" onClick={() => setShowSettings(false)}>
                Done
              </button>
            )}
          </div>
        ) : view === "history" ? (
          <div className="ask-ai__body">
            <ChatHistory
              chats={ai.chats}
              activeId={ai.chatId}
              onOpen={(id) => {
                ai.openChat(id);
                setView("chat");
              }}
              onDelete={ai.deleteChat}
              onDeleteAll={ai.deleteAllChats}
              onNewChat={() => {
                ai.newChat();
                setView("chat");
              }}
              exportEnabled={CHAT_EXPORT_ENABLED}
              onExport={ai.exportChat}
              onImportFile={ai.importChat}
            />
          </div>
        ) : (
          <>
            <div className="ask-ai__body" ref={listRef}>
              {ai.messages.length === 0 ? (
                <div className="ask-ai__suggestions">
                  <p className="ask-ai__hint">Ask about your mood data:</p>
                  {PROMPT_SUGGESTIONS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="ask-ai__chip"
                      disabled={!ai.isReady || ai.status === "streaming"}
                      onClick={() => ai.send(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              ) : (
                ai.messages.map((message, index) => {
                  const isPending =
                    ai.status === "streaming" && index === ai.messages.length - 1 && message.role === "assistant";
                  if (isPending && !message.content) {
                    return (
                      <div
                        key={index}
                        className="ask-ai__message ask-ai__message--assistant ask-ai__message--waiting"
                        role="status"
                        aria-label={ai.retryNote ?? "Waiting for the answer"}
                      >
                        <span className="ask-ai__typing" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                        {ai.retryNote && <span className="ask-ai__retry-note">{ai.retryNote}</span>}
                      </div>
                    );
                  }
                  // Replies are Markdown; what the user typed is shown as typed.
                  if (message.role === "assistant") {
                    return (
                      <div key={index} className="ask-ai__message ask-ai__message--assistant ask-ai__message--rich">
                        <Markdown source={message.content}>
                          {isPending && <span className="ask-ai__caret" aria-hidden="true" />}
                        </Markdown>
                        {isPending && ai.retryNote && (
                          <p className="ask-ai__retry-note ask-ai__retry-note--below" role="status">
                            {ai.retryNote}
                          </p>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div key={index} className={`ask-ai__message ask-ai__message--${message.role}`}>
                      {message.content}
                    </div>
                  );
                })
              )}
              {ai.warning && <p className="ask-ai__warning">{ai.warning}</p>}
              {ai.cutOff && ai.status !== "streaming" && (
                <div className="ask-ai__cut-off" role="status">
                  <p>{ai.cutOff.message}</p>
                  {ai.cutOff.canContinue && (
                    <button type="button" className="ask-ai__retry" onClick={() => void ai.continueAnswer()}>
                      Continue
                    </button>
                  )}
                </div>
              )}
              {ai.error && (
                <div className="ask-ai__error" role="alert">
                  <p>{ai.error}</p>
                  {ai.canRetry && (
                    <button type="button" className="ask-ai__retry" onClick={() => void ai.retry()}>
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>

            <footer className="ask-ai__footer">
              <div className="ask-ai__meta">
                {sessionTotal > 0 && (
                  <span>
                    Session: {ai.sessionUsage.inputTokens} in / {ai.sessionUsage.outputTokens} out tokens
                  </span>
                )}
                {ai.messages.length > 0 && (
                  <button type="button" className="ask-ai__ghost" onClick={ai.newChat}>
                    New chat
                  </button>
                )}
              </div>

              <div className="ask-ai__input-row">
                <textarea
                  className="ask-ai__input"
                  rows={1}
                  value={draft}
                  placeholder={ai.isReady ? "Ask a question…" : "Add your API key in Settings first"}
                  disabled={!ai.isReady}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.shiftKey) return;
                    event.preventDefault();
                    if (ai.status !== "streaming" && draft.trim()) handleSend();
                  }}
                />
                {ai.status === "streaming" ? (
                  <button type="button" className="ask-ai__send" onClick={ai.stop}>
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ask-ai__send"
                    disabled={!ai.isReady || !draft.trim()}
                    onClick={handleSend}
                  >
                    Send
                  </button>
                )}
              </div>
            </footer>
          </>
        )}
      </section>
    </div>,
    document.body
  );
};
