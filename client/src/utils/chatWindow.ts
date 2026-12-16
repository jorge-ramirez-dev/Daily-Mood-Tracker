import type { TChatMessage } from "../lib/llm/types";

// Caps how much history is sent per request without touching what's on screen.
// Keeps the last `maxTurns` exchanges (a turn ≈ one user + one assistant message)
// and never starts the window on an assistant message, so providers that require
// the conversation to open on a user turn stay happy.
export const windowChatHistory = (messages: TChatMessage[], maxTurns: number): TChatMessage[] => {
  if (maxTurns <= 0) return messages.slice(-1);

  const windowed = messages.slice(-maxTurns * 2);
  if (windowed.length > 0 && windowed[0].role === "assistant") {
    return windowed.slice(1);
  }
  return windowed;
};

// Removes the empty placeholder bubble a reply that never arrived leaves behind.
export const dropEmptyReply = (messages: TChatMessage[]): TChatMessage[] => {
  const last = messages[messages.length - 1];
  return last && last.role === "assistant" && !last.content ? messages.slice(0, -1) : messages;
};

// The conversation up to and including the last question, for asking it again
// after a failure: a partial or empty reply to it is discarded. null when
// there is no question to repeat.
export const historyForRetry = (messages: TChatMessage[]): TChatMessage[] | null => {
  const last = messages[messages.length - 1];
  const history = last?.role === "assistant" ? messages.slice(0, -1) : messages;
  return history.length > 0 && history[history.length - 1].role === "user" ? history : null;
};
