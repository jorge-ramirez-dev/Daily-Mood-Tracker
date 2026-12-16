// Why a streamed reply ended. Providers say so in different words; without
// reading it, an answer that was cut short looks the same as a finished one.

export type TEndKind =
  | "complete" // the model finished
  | "length" // the model's output limit was reached
  | "filtered" // the provider's safety/content filters ended it
  | "interrupted"; // the stream closed without the provider saying it was done

export type TEnd = { kind: TEndKind; detail?: string };

const COMPLETE: TEnd = { kind: "complete" };
const INTERRUPTED: TEnd = { kind: "interrupted" };

// Gemini: candidates[].finishReason, or promptFeedback.blockReason when the
// question itself was blocked.
export const endFromGemini = (finishReason: string | undefined, blockReason?: string): TEnd => {
  if (blockReason) return { kind: "filtered", detail: blockReason };
  if (!finishReason) return INTERRUPTED;
  if (finishReason === "STOP") return COMPLETE;
  if (finishReason === "MAX_TOKENS") return { kind: "length" };
  return { kind: "filtered", detail: finishReason };
};

// Anthropic: message_delta.delta.stop_reason.
export const endFromAnthropic = (stopReason: string | undefined): TEnd => {
  if (!stopReason) return INTERRUPTED;
  if (stopReason === "max_tokens" || stopReason === "model_context_window_exceeded") return { kind: "length" };
  if (stopReason === "refusal") return { kind: "filtered", detail: stopReason };
  if (stopReason === "pause_turn") return INTERRUPTED;
  return COMPLETE;
};

// OpenAI and compatible endpoints: choices[].finish_reason, then "[DONE]".
// Some compatible endpoints send no finish_reason; "[DONE]" is enough there.
export const endFromOpenAI = (finishReason: string | undefined, sawDone: boolean): TEnd => {
  if (finishReason === "length") return { kind: "length" };
  if (finishReason === "content_filter") return { kind: "filtered", detail: finishReason };
  if (finishReason || sawDone) return COMPLETE;
  return INTERRUPTED;
};

// What to tell the user; null when the answer is complete.
export const describeEnd = (end: TEnd): string | null => {
  switch (end.kind) {
    case "complete":
      return null;
    case "length":
      return "The answer stopped here because it reached the model's length limit.";
    case "filtered":
      return `The provider ended this answer early${end.detail ? ` (reason: ${end.detail})` : ""}. This is usually its safety or content filter; rewording the question may help.`;
    case "interrupted":
      return "The connection closed before the answer was finished.";
  }
};

// Asking to continue helps when the answer ran out of room or the connection
// dropped; a filter would most likely stop it again.
export const canContinueAfter = (end: TEnd): boolean => end.kind === "length" || end.kind === "interrupted";

export const CONTINUE_PROMPT = "Please continue exactly where you stopped, without repeating what you already wrote.";

// Mid-stream error objects ({"error": {"message": …}} or {"type": "error", …}).
export const streamErrorMessage = (event: unknown): string | null => {
  const error = (event as { error?: unknown } | null)?.error;
  if (!error) return null;
  if (typeof error === "string") return error;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && message ? message : "The provider reported an error while answering.";
};
