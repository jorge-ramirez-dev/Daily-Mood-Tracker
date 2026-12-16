import type { TLLMProviderName } from "../lib/llm/types";

export type TModelOption = { id: string; label: string };

export type TProviderCatalog = {
  name: TLLMProviderName;
  displayName: string;
  // Provider's privacy / data-retention policy, surfaced next to the consent gate.
  policyUrl: string;
  // Cheap model chosen so casual BYOK use stays inexpensive; power users opt up.
  defaultModel: string;
  // Starting list only. Providers retire models every few months, so the
  // settings panel can replace it with the live list from the provider
  // (lib/llm/models.ts). Checked against each provider's model page on
  // 2026-12-16; when updating, also add the removed ids to RETIRED_MODELS.
  models: TModelOption[];
};

export const LLM_CATALOG: Record<TLLMProviderName, TProviderCatalog> = {
  anthropic: {
    name: "anthropic",
    displayName: "Claude (Anthropic)",
    policyUrl: "https://www.anthropic.com/legal/privacy",
    defaultModel: "claude-haiku-5-5",
    models: [
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (cheapest)" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5 (most capable)" },
    ],
  },
  openai: {
    name: "openai",
    displayName: "OpenAI",
    policyUrl: "https://openai.com/policies/privacy-policy",
    defaultModel: "gpt-6-luna",
    models: [
      { id: "gpt-6-luna", label: "GPT-6 Luna (cheapest)" },
      { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
      { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
      { id: "gpt-6.3-astra", label: "GPT-6.3 Astra (most capable)" },
    ],
  },
  gemini: {
    name: "gemini",
    displayName: "Gemini (Google)",
    policyUrl: "https://ai.google.dev/gemini-api/terms",
    defaultModel: "gemini-3.8-flash",
    models: [
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (cheapest)" },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
      { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
      { id: "gemini-4-carbon", label: "Gemini 4 Carbon (most capable)" },
    ],
  },
};

// Models this app once offered that the provider has since shut down or
// scheduled for shutdown, mapped to what to use instead. A saved setting that
// still names one is moved over on load, so nobody is left with a model that
// only returns errors.
export const RETIRED_MODELS: Record<TLLMProviderName, Record<string, string>> = {
  anthropic: {},
  openai: {
    // Leave the API on 2027-01-14; OpenAI names gpt-6-luna as the replacement.
    "gpt-4o-mini": "gpt-6-luna",
    "gpt-4o": "gpt-6-luna",
  },
  gemini: {
    // Shut down 2026-06-01.
    "gemini-2.0-flash": "gemini-3.8-flash",
    // Deprecated 2026-11-02; Google already routes it to gemini-3.8-flash.
    "gemini-2.5-pro": "gemini-3.8-flash",
  },
};

export const DEFAULT_MAX_HISTORY_TURNS = 8;
