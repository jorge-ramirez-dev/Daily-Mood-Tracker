import test from "node:test";
import assert from "node:assert/strict";
import {
  canContinueAfter,
  describeEnd,
  endFromAnthropic,
  endFromGemini,
  endFromOpenAI,
  streamErrorMessage,
} from "../../lib/llm/endReason";

test("Gemini: finish reasons", () => {
  assert.deepEqual(endFromGemini("STOP"), { kind: "complete" });
  assert.deepEqual(endFromGemini("MAX_TOKENS"), { kind: "length" });
  for (const reason of ["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "SPII", "BLOCKLIST", "OTHER", "SOMETHING_NEW"]) {
    assert.deepEqual(endFromGemini(reason), { kind: "filtered", detail: reason });
  }
  assert.deepEqual(endFromGemini(undefined), { kind: "interrupted" });
  assert.deepEqual(endFromGemini(undefined, "SAFETY"), { kind: "filtered", detail: "SAFETY" });
});

test("Anthropic: stop reasons", () => {
  assert.deepEqual(endFromAnthropic("end_turn"), { kind: "complete" });
  assert.deepEqual(endFromAnthropic("stop_sequence"), { kind: "complete" });
  assert.deepEqual(endFromAnthropic("max_tokens"), { kind: "length" });
  assert.deepEqual(endFromAnthropic("refusal"), { kind: "filtered", detail: "refusal" });
  assert.deepEqual(endFromAnthropic("pause_turn"), { kind: "interrupted" });
  assert.deepEqual(endFromAnthropic(undefined), { kind: "interrupted" });
});

test("OpenAI and compatible endpoints: finish reasons", () => {
  assert.deepEqual(endFromOpenAI("stop", true), { kind: "complete" });
  assert.deepEqual(endFromOpenAI("length", true), { kind: "length" });
  assert.deepEqual(endFromOpenAI("content_filter", true), { kind: "filtered", detail: "content_filter" });
  // A compatible endpoint that only sends [DONE] is still a finished answer.
  assert.deepEqual(endFromOpenAI(undefined, true), { kind: "complete" });
  assert.deepEqual(endFromOpenAI("stop", false), { kind: "complete" });
  assert.deepEqual(endFromOpenAI(undefined, false), { kind: "interrupted" });
});

test("describeEnd says nothing for a finished answer and explains the rest", () => {
  assert.equal(describeEnd({ kind: "complete" }), null);
  assert.match(describeEnd({ kind: "length" })!, /length limit/);
  assert.match(describeEnd({ kind: "interrupted" })!, /connection closed/);
  assert.match(describeEnd({ kind: "filtered", detail: "SAFETY" })!, /reason: SAFETY/);
  assert.doesNotMatch(describeEnd({ kind: "filtered" })!, /reason:/);
});

test("Continue is offered only where it can help", () => {
  assert.equal(canContinueAfter({ kind: "length" }), true);
  assert.equal(canContinueAfter({ kind: "interrupted" }), true);
  assert.equal(canContinueAfter({ kind: "filtered", detail: "SAFETY" }), false);
  assert.equal(canContinueAfter({ kind: "complete" }), false);
});

test("streamErrorMessage reads error objects sent inside a stream", () => {
  assert.equal(streamErrorMessage({ error: { message: "Overloaded" } }), "Overloaded");
  assert.equal(streamErrorMessage({ type: "error", error: { type: "overloaded_error", message: "Busy" } }), "Busy");
  assert.equal(streamErrorMessage({ error: "plain" }), "plain");
  assert.match(streamErrorMessage({ error: { code: 500 } })!, /reported an error/);
  assert.equal(streamErrorMessage({ candidates: [] }), null);
  assert.equal(streamErrorMessage(null), null);
});
