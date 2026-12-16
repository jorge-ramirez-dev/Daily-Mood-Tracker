import type { TChatMessage, TLLMProvider, TStreamHandlers } from "./types";
import { describeHttpError, readSSE } from "./sse";
import { fetchWithRetry } from "./retry";
import { endFromGemini, streamErrorMessage } from "./endReason";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";

type TGeminiEvent = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: unknown;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
};

// Gemini uses "model" (not "assistant") for the AI role in its contents array.
const toGeminiRole = (role: TChatMessage["role"]): "user" | "model" =>
  role === "assistant" ? "model" : "user";

type TStreamState = { finishReason?: string; blockReason?: string; error?: string };

const handleEvent = (data: string, handlers: TStreamHandlers, state: TStreamState): void => {
  let event: TGeminiEvent;
  try {
    event = JSON.parse(data) as TGeminiEvent;
  } catch {
    return;
  }

  const error = streamErrorMessage(event);
  if (error) {
    state.error = error;
    return;
  }

  const candidate = event.candidates?.[0];
  for (const part of candidate?.content?.parts ?? []) {
    // Thought summaries are the model's notes, not part of the answer.
    if (part.text && !part.thought) handlers.onDelta(part.text);
  }
  if (candidate?.finishReason) state.finishReason = candidate.finishReason;
  if (event.promptFeedback?.blockReason) state.blockReason = event.promptFeedback.blockReason;

  if (event.usageMetadata?.promptTokenCount != null) {
    handlers.onUsage({
      inputTokens: event.usageMetadata.promptTokenCount,
      outputTokens: event.usageMetadata.candidatesTokenCount ?? 0,
    });
  }
};

export const geminiProvider: TLLMProvider = {
  name: "gemini",
  displayName: "Gemini (Google)",
  sendChat: async ({ apiKey, model, system, messages, signal, handlers }) => {
    const endpoint = `${BASE_URL}/${model}:streamGenerateContent?alt=sse`;
    const contents = messages.map((message: TChatMessage) => ({
      role: toGeminiRole(message.role),
      parts: [{ text: message.content }],
    }));

    try {
      const response = await fetchWithRetry(
        endpoint,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
          }),
        },
        { signal, onRetry: handlers.onRetry }
      );

      if (!response.ok) {
        handlers.onError(await describeHttpError(response), response.status);
        return;
      }

      const state: TStreamState = {};
      await readSSE(
        response,
        (data) => {
          handlers.onActivity?.();
          handleEvent(data, handlers, state);
        },
        signal
      );
      if (signal.aborted) return;
      if (state.error) handlers.onError(state.error);
      else handlers.onDone(endFromGemini(state.finishReason, state.blockReason));
    } catch (error) {
      if (signal.aborted) return;
      handlers.onError(error instanceof Error ? error.message : "Unknown error");
    }
  },
};
