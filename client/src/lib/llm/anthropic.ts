import type { TLLMProvider, TStreamHandlers } from "./types";
import { describeHttpError, readSSE } from "./sse";
import { fetchWithRetry } from "./retry";
import { endFromAnthropic, streamErrorMessage } from "./endReason";

const ENDPOINT = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";
// Current Claude models think before answering, and thinking counts towards
// this limit, so it must leave room for both. It is a ceiling, not a target.
const MAX_TOKENS = 16000;

type TAnthropicEvent = {
  type?: string;
  delta?: { type?: string; text?: string; stop_reason?: string | null };
  error?: unknown;
  message?: { usage?: { input_tokens?: number; output_tokens?: number } };
  usage?: { output_tokens?: number };
};

type TStreamState = { stopReason?: string; error?: string };

const handleEvent = (
  data: string,
  handlers: TStreamHandlers,
  usage: { inputTokens: number; outputTokens: number },
  state: TStreamState
): void => {
  let event: TAnthropicEvent;
  try {
    event = JSON.parse(data) as TAnthropicEvent;
  } catch {
    return;
  }

  if (event.type === "error") {
    state.error = streamErrorMessage(event) ?? "The provider reported an error while answering.";
    return;
  }

  if (event.type === "message_delta" && event.delta?.stop_reason) state.stopReason = event.delta.stop_reason;

  if (event.type === "content_block_delta" && event.delta?.text) {
    handlers.onDelta(event.delta.text);
    return;
  }

  if (event.type === "message_start" && event.message?.usage?.input_tokens != null) {
    usage.inputTokens = event.message.usage.input_tokens;
    handlers.onUsage({ ...usage });
    return;
  }

  if (event.type === "message_delta" && event.usage?.output_tokens != null) {
    usage.outputTokens = event.usage.output_tokens;
    handlers.onUsage({ ...usage });
  }
};

export const anthropicProvider: TLLMProvider = {
  name: "anthropic",
  displayName: "Claude (Anthropic)",
  sendChat: async ({ apiKey, model, system, messages, signal, handlers }) => {
    const usage = { inputTokens: 0, outputTokens: 0 };
    try {
      const response = await fetchWithRetry(
        ENDPOINT,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": API_VERSION,
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({ model, max_tokens: MAX_TOKENS, system, messages, stream: true }),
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
          handleEvent(data, handlers, usage, state);
        },
        signal
      );
      if (signal.aborted) return;
      if (state.error) handlers.onError(state.error);
      else handlers.onDone(endFromAnthropic(state.stopReason));
    } catch (error) {
      if (signal.aborted) return;
      handlers.onError(error instanceof Error ? error.message : "Unknown error");
    }
  },
};
