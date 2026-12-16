import test from "node:test";
import assert from "node:assert/strict";
import {
  loadCachedModels,
  modelCacheKey,
  parseAnthropicModels,
  parseGeminiModels,
  parseOpenAIModels,
  saveCachedModels,
  withModelHint,
} from "../../lib/llm/models";
import { defaultLLMConfig, loadLLMConfig, replaceRetiredModel } from "../../lib/llm";
import { LLM_CATALOG, RETIRED_MODELS } from "../../constants/llmModels";
import type { TLLMProviderName } from "../../lib/llm/types";

const memoryStorage = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

test("catalog: every default model is in its own list and nothing listed is retired", () => {
  for (const provider of Object.keys(LLM_CATALOG) as TLLMProviderName[]) {
    const { defaultModel, models } = LLM_CATALOG[provider];
    assert.ok(models.some((model) => model.id === defaultModel), `${provider} default missing from list`);
    for (const model of models) {
      assert.equal(RETIRED_MODELS[provider][model.id], undefined, `${model.id} is listed and retired`);
    }
    for (const replacement of Object.values(RETIRED_MODELS[provider])) {
      assert.ok(models.some((model) => model.id === replacement), `${replacement} is not offered`);
    }
  }
});

test("replaceRetiredModel moves a saved retired model to its replacement", () => {
  const config = { ...defaultLLMConfig(), provider: "gemini" as const, model: "gemini-2.0-flash" };
  assert.equal(replaceRetiredModel(config).model, "gemini-3.8-flash");
});

test("replaceRetiredModel leaves current and hand-typed models alone", () => {
  const current = { ...defaultLLMConfig(), provider: "gemini" as const, model: "gemini-4-carbon" };
  assert.equal(replaceRetiredModel(current), current);
  const typed = { ...defaultLLMConfig(), provider: "openai" as const, model: "my-fine-tune" };
  assert.equal(replaceRetiredModel(typed), typed);
});

test("replaceRetiredModel does not touch names on a custom endpoint", () => {
  const config = {
    ...defaultLLMConfig(),
    provider: "openai" as const,
    model: "gpt-4o",
    baseUrl: "https://openrouter.ai/api/v1",
  };
  assert.equal(replaceRetiredModel(config).model, "gpt-4o");
});

test("loadLLMConfig applies the replacement to what is stored", () => {
  const storage = memoryStorage({
    "mood-tracker.llm.config": JSON.stringify({ provider: "gemini", model: "gemini-2.0-flash", apiKey: "k" }),
  });
  const config = loadLLMConfig(storage);
  assert.equal(config.model, "gemini-3.8-flash");
  assert.equal(config.apiKey, "k");
});

test("parseAnthropicModels keeps order, drops retired, marks deprecated", () => {
  const options = parseAnthropicModels({
    data: [
      { id: "claude-opus-5-5", display_name: "Claude Opus 5.5", lifecycle: "active" },
      { id: "claude-old", display_name: "Claude Old", lifecycle: "deprecated" },
      { id: "claude-gone", display_name: "Claude Gone", lifecycle: "retired" },
      { id: "claude-bare" },
      { display_name: "no id" },
    ],
  });
  assert.deepEqual(options, [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "claude-old", label: "Claude Old (deprecated)" },
    { id: "claude-bare", label: "claude-bare" },
  ]);
});

test("parseOpenAIModels keeps chat models only on OpenAI's own endpoint", () => {
  const payload = {
    data: [
      { id: "gpt-6.2-sol" },
      { id: "gpt-6-luna" },
      { id: "gpt-image-2" },
      { id: "gpt-6-realtime" },
      { id: "text-embedding-4" },
      { id: "whisper-1" },
      { id: "o5" },
      { id: "gpt-6-luna" },
    ],
  };
  assert.deepEqual(
    parseOpenAIModels(payload).map((option) => option.id),
    ["gpt-6-luna", "gpt-6.2-sol", "o5"]
  );
});

test("parseOpenAIModels shows everything from a custom endpoint", () => {
  const payload = { data: [{ id: "llama-4-70b" }, { id: "mixtral-next" }] };
  assert.deepEqual(
    parseOpenAIModels(payload, true).map((option) => option.id),
    ["llama-4-70b", "mixtral-next"]
  );
});

test("parseGeminiModels keeps text models that support generateContent", () => {
  const options = parseGeminiModels({
    models: [
      { name: "models/gemini-3.8-flash", displayName: "Gemini 3.8 Flash", supportedGenerationMethods: ["generateContent", "countTokens"] },
      { name: "models/gemini-embedding-2", displayName: "Embedding 2", supportedGenerationMethods: ["embedContent"] },
      { name: "models/gemini-3.8-flash-tts", displayName: "TTS", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-4-live", displayName: "Live", supportedGenerationMethods: ["bidiGenerateContent"] },
      { name: "models/gemini-4-carbon", supportedGenerationMethods: ["generateContent"] },
    ],
  });
  assert.deepEqual(options, [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-4-carbon", label: "gemini-4-carbon" },
  ]);
});

test("model parsers return an empty list for unexpected payloads", () => {
  for (const payload of [null, undefined, "nope", {}, { data: "x" }, { models: 3 }]) {
    assert.deepEqual(parseAnthropicModels(payload), []);
    assert.deepEqual(parseOpenAIModels(payload), []);
    assert.deepEqual(parseGeminiModels(payload), []);
  }
});

test("model list cache is kept per provider and endpoint", () => {
  const storage = memoryStorage();
  const openai = modelCacheKey("openai");
  const groq = modelCacheKey("openai", "https://api.groq.com/openai/v1/");
  assert.notEqual(openai, groq);
  assert.equal(groq, modelCacheKey("openai", " https://api.groq.com/openai/v1 "));

  assert.equal(loadCachedModels(storage, openai), null);
  saveCachedModels(storage, openai, [{ id: "gpt-6-luna", label: "gpt-6-luna" }]);
  saveCachedModels(storage, groq, [{ id: "llama", label: "llama" }]);
  assert.deepEqual(loadCachedModels(storage, openai), [{ id: "gpt-6-luna", label: "gpt-6-luna" }]);
  assert.deepEqual(loadCachedModels(storage, groq), [{ id: "llama", label: "llama" }]);
});

test("model list cache ignores corrupt storage", () => {
  assert.equal(loadCachedModels(memoryStorage({ "mood-tracker.llm.models": "{not json" }), "openai|"), null);
  assert.equal(loadCachedModels(memoryStorage({ "mood-tracker.llm.models": '{"openai|":[{"id":1}]}' }), "openai|"), null);
  assert.equal(loadCachedModels(null, "openai|"), null);
});

test("withModelHint adds guidance only to model-availability errors", () => {
  const gone =
    "This model models/gemini-2.0-flash is no longer available. Please update your code to use models/gemini-3.8-flash.";
  assert.match(withModelHint(gone), /Refresh model list/);
  assert.match(withModelHint("The model `gpt-9` does not exist"), /Refresh model list/);
  assert.equal(withModelHint("Invalid API key"), "Invalid API key");
  assert.equal(withModelHint("Rate limit reached for model gpt-6-luna"), "Rate limit reached for model gpt-6-luna");
});
