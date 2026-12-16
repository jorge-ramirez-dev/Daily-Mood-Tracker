// Retrying for the provider adapters. A provider that answers "overloaded" or
// "busy" usually works a second later, so the request is repeated a few times
// before the user is shown an error. Only the initial response is retried:
// once a reply has started streaming, nothing is sent again.

// 529 is Anthropic's "overloaded".
const BUSY_STATUSES = new Set([500, 502, 503, 504, 529]);
const RATE_LIMIT_STATUS = 429;

export const MAX_BUSY_RETRIES = 3;
// A rate limit is often a spent quota, which waiting does not fix: try once.
export const MAX_RATE_LIMIT_RETRIES = 1;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 8000;

export const isBusyStatus = (status: number): boolean => BUSY_STATUSES.has(status);
export const isRetryableStatus = (status: number): boolean =>
  isBusyStatus(status) || status === RATE_LIMIT_STATUS;

export const maxRetriesFor = (status: number): number => {
  if (isBusyStatus(status)) return MAX_BUSY_RETRIES;
  if (status === RATE_LIMIT_STATUS) return MAX_RATE_LIMIT_RETRIES;
  return 0;
};

// Seconds or an HTTP date. Browsers only expose the header when the provider
// allows it, so this is a bonus, not something to rely on.
export const parseRetryAfter = (value: string | null, now: number = Date.now()): number | null => {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : null;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
};

// 1s, 2s, 4s (plus jitter), or what the provider asked for. null = the
// provider asked for a wait too long to sit through; give up instead.
export const retryDelayMs = (attempt: number, retryAfterMs: number | null, jitter: number = Math.random()): number | null => {
  if (retryAfterMs != null) return retryAfterMs > MAX_DELAY_MS ? null : retryAfterMs;
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1)) + Math.round(jitter * 250);
};

const abortableSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });

export type TRetryNotice = { attempt: number; maxAttempts: number; status: number };

type TRetryOptions = {
  signal?: AbortSignal;
  onRetry?: (notice: TRetryNotice) => void;
  // Injectable for tests.
  fetchImpl?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

export const fetchWithRetry = async (
  url: string,
  init: RequestInit,
  { signal, onRetry, fetchImpl = fetch, sleep = abortableSleep }: TRetryOptions = {}
): Promise<Response> => {
  let attempt = 0;
  while (true) {
    const response = await fetchImpl(url, { ...init, signal });
    if (response.ok) return response;

    const maxAttempts = maxRetriesFor(response.status);
    if (attempt >= maxAttempts || signal?.aborted) return response;

    attempt += 1;
    const delay = retryDelayMs(attempt, parseRetryAfter(response.headers.get("retry-after")));
    if (delay == null) return response;

    // The failed body is not needed; free the connection.
    await response.body?.cancel().catch(() => undefined);
    onRetry?.({ attempt, maxAttempts, status: response.status });
    await sleep(delay, signal);
    // Cancelled while waiting: end like a cancelled fetch does, so callers
    // treat it as a stop and not as the provider's error.
    signal?.throwIfAborted();
  }
};

// Adds what the user can do about it to a provider's own error text.
export const withStatusHint = (message: string, status?: number): string => {
  if (status == null) return message;
  if (isBusyStatus(status)) {
    return `${message}\n\nThe provider is busy right now. Wait a moment and press Retry, or pick another model in Settings.`;
  }
  if (status === RATE_LIMIT_STATUS) {
    return `${message}\n\nThis key has hit its rate limit or quota. Wait a bit and press Retry, or check your plan with the provider.`;
  }
  return message;
};
