import type { TChatMessage, TLLMProvider, TStreamHandlers } from "./types";
import { describeHttpError, readSSE } from "./sse";
import { fetchWithRetry } from "./retry";
import { endFromOpenAI, streamErrorMessage } from "./endReason";

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DONE_SENTINEL = "[DONE]";

// OpenAI-compatible providers (Groq, OpenRouter, Mistral, …) expose the same
// `{base}/chat/completions` route, so a base-URL swap is all that's needed.
const resolveEndpoint = (baseUrl?: string): string => {
  const base = (baseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return `${base}/chat/completions`;
};

type TOpenAIEvent = {
  choices?: { delta?: { content?: string }; finish_reason?: string | null }[];
  error?: unknown;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
};

type TStreamState = { finishReason?: string; sawDone: boolean; error?: string };

const handleEvent = (data: string, handlers: TStreamHandlers, state: TStreamState): void => {
  if (data === DONE_SENTINEL) {
    state.sawDone = true;
    return;
  }

  let event: TOpenAIEvent;
  try {
    event = JSON.parse(data) as TOpenAIEvent;
  } catch {
    return;
  }

  const error = streamErrorMessage(event);
  if (error) {
    state.error = error;
    return;
  }

  const delta = event.choices?.[0]?.delta?.content;
  if (delta) handlers.onDelta(delta);
  const finishReason = event.choices?.[0]?.finish_reason;
  if (finishReason) state.finishReason = finishReason;

  if (event.usage?.prompt_tokens != null && event.usage.completion_tokens != null) {
    handlers.onUsage({
      inputTokens: event.usage.prompt_tokens,
      outputTokens: event.usage.completion_tokens,
    });
  }
};

export const openaiProvider: TLLMProvider = {
  name: "openai",
  displayName: "OpenAI",
  sendChat: async ({ apiKey, model, baseUrl, system, messages, signal, handlers }) => {
    const payloadMessages: { role: string; content: string }[] = [
      { role: "system", content: system },
      ...messages.map((message: TChatMessage) => ({ role: message.role, content: message.content })),
    ];

    try {
      const response = await fetchWithRetry(
        resolveEndpoint(baseUrl),
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: payloadMessages,
            stream: true,
            stream_options: { include_usage: true },
          }),
        },
        { signal, onRetry: handlers.onRetry }
      );

      if (!response.ok) {
        handlers.onError(await describeHttpError(response), response.status);
        return;
      }

      const state: TStreamState = { sawDone: false };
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
      else handlers.onDone(endFromOpenAI(state.finishReason, state.sawDone));
    } catch (error) {
      if (signal.aborted) return;
      handlers.onError(error instanceof Error ? error.message : "Unknown error");
    }
  },
};
