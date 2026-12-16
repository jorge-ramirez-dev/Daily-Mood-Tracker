import test from "node:test";
import assert from "node:assert/strict";
import { conflictMessage, conflictTitle, resolveEntryConflicts, type TConflictAnswer } from "../conflictResolution";
import type { TEntryConflict } from "../appHelpers";
import type { TEntriesMap, TEntry } from "../types";

const entry = (first: TEntry["first"], note: string | null = null): TEntry => ({ first, second: null, note });

const merged: TEntriesMap = {
  "2026-01-01": entry("Good"),
  "2026-01-02": entry("Bad"),
  "2026-01-03": entry("Okay"),
};
const conflicts: TEntryConflict[] = [
  { dateKey: "2026-01-01", current: entry("Good"), incoming: entry("Great") },
  { dateKey: "2026-01-02", current: entry("Bad"), incoming: entry("Awful") },
];

const answering = (answers: TConflictAnswer[]) => {
  const asked: string[] = [];
  const ask = async ({ conflict, position, total }: { conflict: TEntryConflict; position: number; total: number }) => {
    asked.push(`${conflict.dateKey} ${position}/${total}`);
    return answers[asked.length - 1];
  };
  return { ask, asked };
};

test("resolveEntryConflicts applies only the days answered with incoming", async () => {
  const { ask, asked } = answering(["incoming", "current"]);
  const resolved = await resolveEntryConflicts(merged, conflicts, ask);
  assert.deepEqual(asked, ["2026-01-01 1/2", "2026-01-02 2/2"]);
  assert.deepEqual(resolved, { ...merged, "2026-01-01": entry("Great") });
});

test("resolveEntryConflicts returns null when the user backs out, even after earlier answers", async () => {
  const { ask, asked } = answering(["incoming", "abort"]);
  assert.equal(await resolveEntryConflicts(merged, conflicts, ask), null);
  assert.equal(asked.length, 2);
});

test("resolveEntryConflicts stops asking once aborted", async () => {
  const { ask, asked } = answering(["abort", "incoming"]);
  assert.equal(await resolveEntryConflicts(merged, conflicts, ask), null);
  assert.equal(asked.length, 1);
});

test("resolveEntryConflicts never mutates the entries it was given", async () => {
  const before = JSON.stringify(merged);
  await resolveEntryConflicts(merged, conflicts, answering(["incoming", "incoming"]).ask);
  assert.equal(JSON.stringify(merged), before);
});

test("resolveEntryConflicts with no conflicts returns the merge unchanged", async () => {
  const { ask, asked } = answering([]);
  assert.equal(await resolveEntryConflicts(merged, [], ask), merged);
  assert.equal(asked.length, 0);
});

test("conflict wording shows progress and both versions", () => {
  const question = { conflict: conflicts[1], position: 2, total: 2 };
  assert.equal(conflictTitle(question), "Entry Conflict (2 of 2)");
  assert.equal(conflictTitle({ ...question, position: 1, total: 1 }), "Entry Conflict");
  const message = conflictMessage(question);
  assert.match(message, /Conflict on 2026-01-02/);
  assert.match(message, /Current:\nBad/);
  assert.match(message, /Incoming:\nAwful/);
});
