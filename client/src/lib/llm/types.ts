export type TLLMProviderName = "anthropic" | "openai" | "gemini";

export type TChatMessage = { role: "user" | "assistant"; content: string };

export type TLLMConfig = {
  provider: TLLMProviderName;
  model: string;
  apiKey: string;
  // Optional OpenAI-compatible endpoint override (e.g. Groq, OpenRouter,
  // Mistral). Empty/undefined = the provider's own default endpoint.
  baseUrl?: string;
  includeNotes: boolean;
  // Send the day-by-day mood grid as well as the aggregates. Off by default.
  includeDaily: boolean;
  consented: boolean;
  // Bounds how many prior turns are sent per request (caps token growth in long chats).
  maxHistoryTurns: number;
  // Optional soft warn threshold; null = off. Warns, never blocks.
  warnAfterMessages: number | null;
};

// Populated from the provider's usage payload when the stream reports it.
export type TUsage = { inputTokens: number; outputTokens: number } | null;

export type TStreamHandlers = {
  onDelta: (text: string) => void;
  onUsage: (usage: TUsage) => void;
  onDone: () => void;
  // status = the provider's HTTP status, when the failure was an HTTP error.
  onError: (message: string, status?: number) => void;
  // The provider was busy and the request is being sent again.
  onRetry?: (notice: { attempt: number; maxAttempts: number; status: number }) => void;
};

export type TLLMProvider = {
  readonly name: TLLMProviderName;
  readonly displayName: string;
  sendChat: (args: {
    apiKey: string;
    model: string;
    baseUrl?: string;
    system: string;
    messages: TChatMessage[];
    signal: AbortSignal;
    handlers: TStreamHandlers;
  }) => Promise<void>;
};
