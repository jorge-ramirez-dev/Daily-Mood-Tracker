import type { TLLMProviderName } from "./types";
import type { TModelOption } from "../../constants/llmModels";
import { describeHttpError } from "./sse";

// Asks the provider which models the user's own key can use, so the model
// picker does not depend on a list baked into the app. Only the API key is
// sent; no mood data.

const byLabel = (a: TModelOption, b: TModelOption) => a.label.localeCompare(b.label, undefined, { numeric: true });

const dedupe = (options: TModelOption[]): TModelOption[] => {
  const seen = new Set<string>();
  return options.filter((option) => (seen.has(option.id) ? false : (seen.add(option.id), true)));
};

type TAnthropicModel = { id?: unknown; display_name?: unknown; lifecycle?: unknown };

// Anthropic returns newest first; that order is kept.
export const parseAnthropicModels = (payload: unknown): TModelOption[] => {
  const data = (payload as { data?: TAnthropicModel[] } | null)?.data;
  if (!Array.isArray(data)) return [];
  return dedupe(
    data
      .filter((model) => typeof model.id === "string" && model.lifecycle !== "retired")
      .map((model) => {
        const id = model.id as string;
        const name = typeof model.display_name === "string" && model.display_name ? model.display_name : id;
        return { id, label: model.lifecycle === "deprecated" ? `${name} (deprecated)` : name };
      })
  );
};

// OpenAI's list mixes chat models with image, audio, embedding and other
// endpoints. Keep the families that answer /chat/completions.
const OPENAI_CHAT_ID = /^(gpt-|chatgpt-|o\d)/;
const OPENAI_NOT_CHAT =
  /(image|audio|realtime|transcribe|tts|whisper|embedding|moderation|search|instruct|codex|computer-use|voice)/;

export const parseOpenAIModels = (payload: unknown, isCustomEndpoint = false): TModelOption[] => {
  const data = (payload as { data?: { id?: unknown }[] } | null)?.data;
  if (!Array.isArray(data)) return [];
  const ids = data.map((model) => model.id).filter((id): id is string => typeof id === "string" && id.length > 0);
  // Another vendor's OpenAI-compatible endpoint has its own naming: show all.
  const kept = isCustomEndpoint ? ids : ids.filter((id) => OPENAI_CHAT_ID.test(id) && !OPENAI_NOT_CHAT.test(id));
  return dedupe(kept.map((id) => ({ id, label: id }))).sort(byLabel);
};

type TGeminiModel = { name?: unknown; displayName?: unknown; supportedGenerationMethods?: unknown };
const GEMINI_NOT_CHAT = /(embedding|tts|image|live|audio|veo|imagen|aqa|robotics|computer-use)/;

export const parseGeminiModels = (payload: unknown): TModelOption[] => {
  const models = (payload as { models?: TGeminiModel[] } | null)?.models;
  if (!Array.isArray(models)) return [];
  return dedupe(
    models
      .filter(
        (model) =>
          typeof model.name === "string" &&
          Array.isArray(model.supportedGenerationMethods) &&
          model.supportedGenerationMethods.includes("generateContent")
      )
      .map((model) => {
        const id = (model.name as string).replace(/^models\//, "");
        const label = typeof model.displayName === "string" && model.displayName ? model.displayName : id;
        return { id, label };
      })
      .filter((option) => !GEMINI_NOT_CHAT.test(option.id))
  ).sort(byLabel);
};

const getJson = async (url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<unknown> => {
  const response = await fetch(url, { headers, signal });
  if (!response.ok) throw new Error(await describeHttpError(response));
  return response.json();
};

export const listModels = async (args: {
  provider: TLLMProviderName;
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<TModelOption[]> => {
  const { provider, apiKey, signal } = args;

  if (provider === "anthropic") {
    const payload = await getJson(
      "https://api.anthropic.com/v1/models?limit=100",
      {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      signal
    );
    return parseAnthropicModels(payload);
  }

  if (provider === "openai") {
    const customBase = args.baseUrl?.trim();
    const base = (customBase || "https://api.openai.com/v1").replace(/\/+$/, "");
    const payload = await getJson(`${base}/models`, { authorization: `Bearer ${apiKey}` }, signal);
    return parseOpenAIModels(payload, Boolean(customBase));
  }

  const payload = await getJson(
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
    { "x-goog-api-key": apiKey },
    signal
  );
  return parseGeminiModels(payload);
};

// ── Remembering the last fetched list (per provider and endpoint) ──────────

const CACHE_STORAGE_KEY = "mood-tracker.llm.models";

type TStorage = Pick<Storage, "getItem" | "setItem"> | null;

export const modelCacheKey = (provider: TLLMProviderName, baseUrl?: string): string =>
  `${provider}|${baseUrl?.trim().replace(/\/+$/, "") ?? ""}`;

const isOption = (value: unknown): value is TModelOption =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as TModelOption).id === "string" &&
  typeof (value as TModelOption).label === "string";

const readCache = (storage: TStorage): Record<string, TModelOption[]> => {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(CACHE_STORAGE_KEY) ?? "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const cache: Record<string, TModelOption[]> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (Array.isArray(value)) cache[key] = value.filter(isOption);
    }
    return cache;
  } catch {
    return {};
  }
};

export const loadCachedModels = (storage: TStorage, key: string): TModelOption[] | null => {
  const cached = readCache(storage)[key];
  return cached && cached.length > 0 ? cached : null;
};

export const saveCachedModels = (storage: TStorage, key: string, models: TModelOption[]): void => {
  try {
    storage?.setItem(CACHE_STORAGE_KEY, JSON.stringify({ ...readCache(storage), [key]: models }));
  } catch {
    // Not being able to remember the list is harmless.
  }
};

// ── Error wording ──────────────────────────────────────────────────────────

const MODEL_GONE = /(no longer available|not found|does not exist|not supported|deprecated|decommissioned|retired|invalid model|unknown model)/i;

// A provider error about the model itself is fixable by the user in settings;
// say so, since the provider's own text points at code they do not have.
export const withModelHint = (message: string): string =>
  /model/i.test(message) && MODEL_GONE.test(message)
    ? `${message}\n\nThis model is not available for your key. Open Settings, press "Refresh model list" and pick another model.`
    : message;
