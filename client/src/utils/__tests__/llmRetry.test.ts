import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchWithRetry,
  isRetryableStatus,
  maxRetriesFor,
  parseRetryAfter,
  retryDelayMs,
  withStatusHint,
} from "../../lib/llm/retry";
import { dropEmptyReply, historyForRetry } from "../chatWindow";
import type { TChatMessage } from "../../lib/llm/types";

const respond = (status: number, headers: Record<string, string> = {}) => new Response("{}", { status, headers });

// Returns the queued responses in order and records the calls.
const fakeFetch = (statuses: (number | Response)[]) => {
  const calls: RequestInit[] = [];
  const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    calls.push(init ?? {});
    const next = statuses[Math.min(calls.length - 1, statuses.length - 1)];
    return typeof next === "number" ? respond(next) : next;
  }) as typeof fetch;
  return { fetchImpl, calls };
};

const noSleep = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
};

test("which statuses are retried, and how often", () => {
  for (const status of [500, 502, 503, 504, 529]) assert.equal(maxRetriesFor(status), 3);
  assert.equal(maxRetriesFor(429), 1);
  for (const status of [400, 401, 403, 404]) {
    assert.equal(maxRetriesFor(status), 0);
    assert.equal(isRetryableStatus(status), false);
  }
});

test("fetchWithRetry returns a good answer without retrying", async () => {
  const { fetchImpl, calls } = fakeFetch([200]);
  const { sleep, waits } = noSleep();
  const response = await fetchWithRetry("u", { method: "POST" }, { fetchImpl, sleep });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.deepEqual(waits, []);
});

test("fetchWithRetry repeats a busy request until it works, and reports each try", async () => {
  const { fetchImpl, calls } = fakeFetch([503, 503, 200]);
  const { sleep, waits } = noSleep();
  const notices: string[] = [];
  const response = await fetchWithRetry(
    "u",
    { method: "POST", body: "payload" },
    { fetchImpl, sleep, onRetry: (n) => notices.push(`${n.attempt}/${n.maxAttempts}:${n.status}`) }
  );
  assert.equal(response.status, 200);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.body === "payload" && call.method === "POST"));
  assert.deepEqual(notices, ["1/3:503", "2/3:503"]);
  assert.equal(waits.length, 2);
  assert.ok(waits[0] >= 1000 && waits[0] <= 1250 && waits[1] >= 2000 && waits[1] <= 2250, waits.join());
});

test("fetchWithRetry gives up after three retries and returns the last failure", async () => {
  const { fetchImpl, calls } = fakeFetch([503]);
  const { sleep } = noSleep();
  const response = await fetchWithRetry("u", {}, { fetchImpl, sleep });
  assert.equal(response.status, 503);
  assert.equal(calls.length, 4);
});

test("fetchWithRetry retries a rate limit once, and other errors never", async () => {
  const limited = fakeFetch([429]);
  await fetchWithRetry("u", {}, { fetchImpl: limited.fetchImpl, sleep: noSleep().sleep });
  assert.equal(limited.calls.length, 2);

  for (const status of [400, 401, 404]) {
    const { fetchImpl, calls } = fakeFetch([status]);
    const response = await fetchWithRetry("u", {}, { fetchImpl, sleep: noSleep().sleep });
    assert.equal(response.status, status);
    assert.equal(calls.length, 1);
  }
});

test("fetchWithRetry honours a short Retry-After and gives up on a long one", async () => {
  const short = fakeFetch([respond(503, { "retry-after": "3" }), 200]);
  const shortSleep = noSleep();
  await fetchWithRetry("u", {}, { fetchImpl: short.fetchImpl, sleep: shortSleep.sleep });
  assert.deepEqual(shortSleep.waits, [3000]);

  const long = fakeFetch([respond(429, { "retry-after": "3600" }), 200]);
  const response = await fetchWithRetry("u", {}, { fetchImpl: long.fetchImpl, sleep: noSleep().sleep });
  assert.equal(response.status, 429);
  assert.equal(long.calls.length, 1);
});

test("fetchWithRetry stops retrying once the request is cancelled", async () => {
  const controller = new AbortController();
  const { fetchImpl, calls } = fakeFetch([503]);
  await assert.rejects(
    fetchWithRetry("u", {}, { fetchImpl, signal: controller.signal, sleep: async () => controller.abort() }),
    { name: "AbortError" }
  );
  assert.equal(calls.length, 1);
});

test("parseRetryAfter reads seconds and dates", () => {
  assert.equal(parseRetryAfter(null), null);
  assert.equal(parseRetryAfter("2"), 2000);
  assert.equal(parseRetryAfter("-1"), null);
  assert.equal(parseRetryAfter("soon"), null);
  const now = Date.parse("2026-12-16T12:00:00Z");
  assert.equal(parseRetryAfter("Wed, 16 Dec 2026 12:00:05 GMT", now), 5000);
});

test("retryDelayMs doubles, is capped, and respects the provider", () => {
  assert.equal(retryDelayMs(1, null, 0), 1000);
  assert.equal(retryDelayMs(2, null, 0), 2000);
  assert.equal(retryDelayMs(3, null, 0), 4000);
  assert.equal(retryDelayMs(9, null, 0), 8000);
  assert.equal(retryDelayMs(1, 500, 0), 500);
  assert.equal(retryDelayMs(1, 60_000, 0), null);
});

test("withStatusHint explains busy and rate-limit errors only", () => {
  const busy = "This model is currently experiencing high demand.";
  assert.match(withStatusHint(busy, 503), /busy right now.*Retry/s);
  assert.match(withStatusHint("Overloaded", 529), /busy right now/);
  assert.match(withStatusHint("Too many requests", 429), /rate limit or quota/);
  assert.equal(withStatusHint("Invalid API key", 401), "Invalid API key");
  assert.equal(withStatusHint("Network down"), "Network down");
});

const user = (content: string): TChatMessage => ({ role: "user", content });
const assistant = (content: string): TChatMessage => ({ role: "assistant", content });

test("dropEmptyReply removes only an empty trailing reply", () => {
  assert.deepEqual(dropEmptyReply([user("q"), assistant("")]), [user("q")]);
  const answered = [user("q"), assistant("a")];
  assert.equal(dropEmptyReply(answered), answered);
  assert.deepEqual(dropEmptyReply([]), []);
});

test("historyForRetry ends on the last question, dropping a failed reply", () => {
  assert.deepEqual(historyForRetry([user("q1"), assistant("a1"), user("q2")]), [user("q1"), assistant("a1"), user("q2")]);
  assert.deepEqual(historyForRetry([user("q1"), assistant("half an ans")]), [user("q1")]);
  assert.deepEqual(historyForRetry([user("q1"), assistant("")]), [user("q1")]);
  assert.equal(historyForRetry([]), null);
  assert.equal(historyForRetry([assistant("stray")]), null);
});
