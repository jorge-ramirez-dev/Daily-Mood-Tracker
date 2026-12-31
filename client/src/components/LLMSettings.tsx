import { useEffect, useState } from "react";
import type { TLLMConfig, TLLMProviderName } from "../lib/llm/types";
import { LLM_CATALOG, type TModelOption } from "../constants/llmModels";
import { listModels, loadCachedModels, modelCacheKey, saveCachedModels } from "../lib/llm/models";

type TProps = {
  config: TLLMConfig;
  onUpdateConfig: (patch: Partial<TLLMConfig>) => void;
  showExportSettings: boolean;
};

const WARN_DEFAULT = 20;

const getStorage = (): Storage | null => (typeof window === "undefined" ? null : window.localStorage);

type TModelLoad = { status: "idle" | "loading" | "error"; message?: string };

export const LLMSettings = ({ config, onUpdateConfig, showExportSettings }: TProps) => {
  const catalog = LLM_CATALOG[config.provider];
  const supportsCustomEndpoint = config.provider === "openai";

  // The built-in list is only a starting point; once fetched, the provider's
  // own list for this key replaces it (remembered per provider and endpoint).
  const cacheKey = modelCacheKey(config.provider, supportsCustomEndpoint ? config.baseUrl : undefined);
  const [liveModels, setLiveModels] = useState<TModelOption[] | null>(() => loadCachedModels(getStorage(), cacheKey));
  const [modelLoad, setModelLoad] = useState<TModelLoad>({ status: "idle" });
  useEffect(() => {
    setLiveModels(loadCachedModels(getStorage(), cacheKey));
    setModelLoad({ status: "idle" });
  }, [cacheKey]);

  const modelOptions = liveModels ?? catalog.models;
  const isModelInCatalog = modelOptions.some((option) => option.id === config.model);

  const handleRefreshModels = async () => {
    setModelLoad({ status: "loading" });
    try {
      const models = await listModels({
        provider: config.provider,
        apiKey: config.apiKey,
        baseUrl: supportsCustomEndpoint ? config.baseUrl : undefined,
      });
      if (models.length === 0) {
        setModelLoad({ status: "error", message: "The provider returned no chat models for this key." });
        return;
      }
      saveCachedModels(getStorage(), cacheKey, models);
      setLiveModels(models);
      setModelLoad({ status: "idle" });
    } catch (error) {
      setModelLoad({
        status: "error",
        message: `Could not load the list: ${error instanceof Error ? error.message : "unknown error"}`,
      });
    }
  };

  // When an OpenAI-compatible endpoint override is set, the real destination is
  // that host — reflect it in the key prompt and consent notice, not "OpenAI".
  const customHost = (() => {
    if (!supportsCustomEndpoint || !config.baseUrl) return null;
    try {
      return new URL(config.baseUrl).host;
    } catch {
      return null;
    }
  })();
  const destinationName = customHost ?? catalog.displayName;

  const handleProviderChange = (provider: TLLMProviderName) => {
    // Switching provider resets the model to that provider's cheap default and
    // re-arms the consent gate, since consent is destination-specific.
    onUpdateConfig({ provider, model: LLM_CATALOG[provider].defaultModel, consented: false });
  };

  const handleClearKey = () => {
    onUpdateConfig({ apiKey: "", consented: false });
  };

  const toggleWarn = (enabled: boolean) => {
    onUpdateConfig({ warnAfterMessages: enabled ? WARN_DEFAULT : null });
  };

  return (
    <div className="llm-settings">
      <h3 className="llm-settings__title">Ask AI settings</h3>
      <p className="llm-settings__description">
        Bring your own API key. Your key and mood data are sent only to the provider you pick —
        never to our servers.
      </p>

      <label className="llm-settings__field">
        <span className="llm-settings__label">Provider</span>
        <select
          className="llm-settings__control"
          value={config.provider}
          onChange={(event) => handleProviderChange(event.target.value as TLLMProviderName)}
        >
          {Object.values(LLM_CATALOG).map((provider) => (
            <option key={provider.name} value={provider.name}>
              {provider.displayName}
            </option>
          ))}
        </select>
      </label>

      <label className="llm-settings__field">
        <span className="llm-settings__label">Model</span>
        <select
          className="llm-settings__control"
          value={isModelInCatalog ? config.model : ""}
          onChange={(event) => onUpdateConfig({ model: event.target.value })}
        >
          {modelOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
          {!isModelInCatalog && <option value="">Custom: {config.model}</option>}
        </select>
        <input
          className="llm-settings__control"
          type="text"
          value={config.model}
          placeholder="Or type a model name"
          onChange={(event) => onUpdateConfig({ model: event.target.value })}
        />
      </label>

      <div className="llm-settings__models">
        <button
          type="button"
          className="llm-settings__clear"
          onClick={() => void handleRefreshModels()}
          disabled={!config.apiKey || modelLoad.status === "loading"}
        >
          {modelLoad.status === "loading" ? "Loading models…" : "Refresh model list"}
        </button>
        <span className="llm-settings__hint" role="status">
          {modelLoad.status === "error"
            ? modelLoad.message
            : liveModels
              ? `Showing the ${liveModels.length} models ${destinationName} offers for your key.`
              : config.apiKey
                ? `Showing a built-in list. Refresh to load what ${destinationName} offers for your key (sends only the key).`
                : "Showing a built-in list. Add your API key to load the current list from the provider."}
        </span>
      </div>

      {supportsCustomEndpoint && (
        <label className="llm-settings__field">
          <span className="llm-settings__label">Custom endpoint (optional)</span>
          <input
            className="llm-settings__control"
            type="text"
            value={config.baseUrl ?? ""}
            placeholder="https://api.groq.com/openai/v1"
            // Changing destination re-arms consent, which is destination-specific.
            onChange={(event) => onUpdateConfig({ baseUrl: event.target.value, consented: false })}
          />
          <span className="llm-settings__caution">
            Point at any OpenAI-compatible API (Groq, OpenRouter, Mistral…) for a free or cheaper
            key. Leave blank for OpenAI. Set a matching model above.
          </span>
        </label>
      )}

      <label className="llm-settings__field">
        <span className="llm-settings__label">API key</span>
        <input
          className="llm-settings__control"
          type="password"
          autoComplete="off"
          value={config.apiKey}
          placeholder={`Your ${destinationName} API key`}
          onChange={(event) => onUpdateConfig({ apiKey: event.target.value })}
        />
      </label>

      {showExportSettings && (
        <label className="llm-settings__field">
          <span className="llm-settings__label">Chat export passphrase</span>
          <input
            className="llm-settings__control"
            type="password"
            autoComplete="off"
            value={config.exportPassphrase}
            placeholder="Locks exported chat files"
            onChange={(event) => onUpdateConfig({ exportPassphrase: event.target.value })}
          />
          <span className="llm-settings__caution">
            Used only to lock and unlock chat files you export or import on this device. Never sent
            anywhere, including to {destinationName}.
          </span>
        </label>
      )}

      <label className="llm-settings__checkbox">
        <input
          type="checkbox"
          checked={config.includeDaily}
          onChange={(event) => onUpdateConfig({ includeDaily: event.target.checked })}
        />
        <span>
          Include my day-by-day moods
          <em className="llm-settings__caution">
            {" "}
            — off: only totals and averages (per month, per weekday) are sent. On: the mood of every logged day is
            sent too, so the AI can find streaks and specific dates.
          </em>
        </span>
      </label>

      <label className="llm-settings__checkbox">
        <input
          type="checkbox"
          checked={config.includeNotes}
          onChange={(event) => onUpdateConfig({ includeNotes: event.target.checked })}
        />
        <span>
          Include daily notes in what I send
          {config.includeNotes && (
            <em className="llm-settings__caution"> — your written notes are personal data; only enable if you're comfortable sharing them.</em>
          )}
        </span>
      </label>

      <div className="llm-settings__knobs">
        <label className="llm-settings__field llm-settings__field--inline">
          <span className="llm-settings__label">History turns kept</span>
          <input
            className="llm-settings__control llm-settings__control--number"
            type="number"
            min={1}
            max={50}
            value={config.maxHistoryTurns}
            onChange={(event) =>
              onUpdateConfig({ maxHistoryTurns: Math.max(1, Number(event.target.value) || 1) })
            }
          />
        </label>

        <label className="llm-settings__checkbox">
          <input
            type="checkbox"
            checked={config.warnAfterMessages != null}
            onChange={(event) => toggleWarn(event.target.checked)}
          />
          <span>Warn me after N messages</span>
        </label>

        {config.warnAfterMessages != null && (
          <label className="llm-settings__field llm-settings__field--inline">
            <span className="llm-settings__label">Warn after</span>
            <input
              className="llm-settings__control llm-settings__control--number"
              type="number"
              min={1}
              value={config.warnAfterMessages}
              onChange={(event) =>
                onUpdateConfig({ warnAfterMessages: Math.max(1, Number(event.target.value) || 1) })
              }
            />
          </label>
        )}
      </div>

      <label className="llm-settings__consent">
        <input
          type="checkbox"
          checked={config.consented}
          onChange={(event) => onUpdateConfig({ consented: event.target.checked })}
        />
        <span>
          I understand my selected mood data will be sent to {destinationName} using my own API key,
          subject to their{" "}
          {customHost ? (
            "privacy and data-retention terms"
          ) : (
            <a href={catalog.policyUrl} target="_blank" rel="noreferrer">
              privacy and data-retention terms
            </a>
          )}
          .
        </span>
      </label>

      {!(config.consented && config.apiKey) && (
        <p className="llm-settings__gate">Add your API key and accept the notice above to enable Ask AI.</p>
      )}

      {config.apiKey && (
        <button type="button" className="llm-settings__clear" onClick={handleClearKey}>
          Clear key &amp; disconnect
        </button>
      )}
    </div>
  );
};
