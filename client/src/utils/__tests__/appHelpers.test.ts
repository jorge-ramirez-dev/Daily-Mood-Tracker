import test from "node:test";
import assert from "node:assert/strict";
import {
  applyEntryConflictResolution,
  describeImportSource,
  describeRemoteDifferences,
  formatEntryForConflict,
  formatTodayLabel,
  getTodayKey,
  mergeEntries,
  parseBackupFile,
} from "../appHelpers";
import type { TMoodKey } from "../../constants/moods";
import type { TEntriesMap, TEntry } from "../types";

// Builds a canonical entry tersely: entry("Good"), entry("Good", "Bad"), entry("Good", null, "note").
const entry = (first: TMoodKey | null, second: TMoodKey | null = null, note: string | null = null): TEntry => ({
  first,
  second,
  note,
});

test("getTodayKey returns ISO date adjusted for timezone", () => {
  const mockDate = new Date("2024-03-05T12:00:00Z");
  // Use same date regardless of runtime timezone by passing explicit Date
  const key = getTodayKey(mockDate);
  assert.equal(key, "2024-03-05");
});

test("formatTodayLabel formats using en-US long form", () => {
  const mockDate = new Date("2024-10-10T09:00:00Z");
  const label = formatTodayLabel(mockDate);
  assert.equal(label, "Thursday, October 10");
});

test("mergeEntries skips identical entries without overwriting", () => {
  const current: TEntriesMap = { "2024-01-01": entry("Good", null, "abc"), "2024-01-02": entry("Bad") };
  const incoming: TEntriesMap = { "2024-01-01": entry("Good", null, "abc"), "2024-01-02": entry("Bad") };

  const { mergedEntries, conflicts, stats } = mergeEntries(current, incoming);

  assert.equal(conflicts.length, 0);
  assert.deepEqual(stats, { added: 0, unchanged: 2, conflicts: 0 });
  // The exact same object references are preserved — nothing was rewritten.
  assert.equal(mergedEntries["2024-01-01"], current["2024-01-01"]);
  assert.equal(mergedEntries["2024-01-02"], current["2024-01-02"]);
});

test("mergeEntries adds entries missing locally without prompting", () => {
  const current: TEntriesMap = {};
  const incoming: TEntriesMap = { "2024-01-01": entry("Good", null, "abc") };

  const { mergedEntries, conflicts, stats } = mergeEntries(current, incoming);

  assert.equal(conflicts.length, 0);
  assert.deepEqual(stats, { added: 1, unchanged: 0, conflicts: 0 });
  assert.deepEqual(mergedEntries["2024-01-01"], entry("Good", null, "abc"));
});

test("mergeEntries surfaces a conflict when the note differs", () => {
  const current: TEntriesMap = { "2024-01-01": entry("Good", null, "abc") };
  const incoming: TEntriesMap = { "2024-01-01": entry("Good", null, "123") };

  const { mergedEntries, conflicts, stats } = mergeEntries(current, incoming);

  assert.equal(conflicts.length, 1);
  assert.deepEqual(stats, { added: 0, unchanged: 0, conflicts: 1 });
  assert.equal(conflicts[0].dateKey, "2024-01-01");
  assert.deepEqual(conflicts[0].current, { first: "Good", second: null, note: "abc" });
  assert.deepEqual(conflicts[0].incoming, { first: "Good", second: null, note: "123" });
  // Local value is kept until the user resolves the conflict.
  assert.deepEqual(mergedEntries["2024-01-01"], entry("Good", null, "abc"));
});

test("mergeEntries surfaces a conflict when only the mood differs", () => {
  const current: TEntriesMap = { "2024-01-01": entry("Good") };
  const incoming: TEntriesMap = { "2024-01-01": entry("Bad") };

  const { conflicts, stats } = mergeEntries(current, incoming);

  assert.equal(conflicts.length, 1);
  assert.equal(stats.conflicts, 1);
});

test("applyEntryConflictResolution replaces the whole entry with the incoming one", () => {
  const entries: TEntriesMap = { "2024-01-01": entry("Good", null, "abc") };
  const resolved = applyEntryConflictResolution(entries, "2024-01-01", {
    first: "Bad",
    second: null,
    note: "123",
  });

  assert.deepEqual(resolved["2024-01-01"], entry("Bad", null, "123"));
  // Original object is not mutated.
  assert.deepEqual(entries["2024-01-01"], entry("Good", null, "abc"));
});

test("formatEntryForConflict renders moods and note", () => {
  assert.equal(formatEntryForConflict({ first: "Good", second: null, note: "abc" }), 'Good — "abc"');
  assert.equal(formatEntryForConflict({ first: "Good", second: "Bad", note: null }), "Good + Bad");
  assert.equal(formatEntryForConflict({ first: null, second: null, note: "note only" }), 'No mood — "note only"');
  assert.equal(formatEntryForConflict(null), "(empty)");
});

test("mergeEntries reports days that exist only in the incoming copy, which a blind backup would delete", () => {
  const local: TEntriesMap = { "2024-01-01": entry("Good") };
  const remote: TEntriesMap = { "2024-01-01": entry("Good"), "2024-01-02": entry("Bad"), "2024-01-03": entry("Great") };

  const { mergedEntries, conflicts, stats } = mergeEntries(local, remote);

  assert.equal(stats.added, 2);
  assert.equal(conflicts.length, 0);
  assert.deepEqual(Object.keys(mergedEntries).sort(), ["2024-01-01", "2024-01-02", "2024-01-03"]);
});

test("describeRemoteDifferences words the backup prompts", () => {
  assert.deepEqual(describeRemoteDifferences(1, 0), {
    found: "1 day that is not on this device",
    lost: "1 day stored only in Drive will be deleted from it.",
  });
  assert.deepEqual(describeRemoteDifferences(3, 2), {
    found: "3 days that are not on this device and 2 days that differ from this device",
    lost: "3 days stored only in Drive will be deleted from it. 2 days will be replaced with this device's version.",
  });
  assert.equal(describeRemoteDifferences(0, 1).found, "1 day that differs from this device");
});

test("mergeEntries stores adopted entries in the canonical shape", () => {
  const { mergedEntries } = mergeEntries({}, { "2024-01-01": entry("Good", "Bad", "x") });
  assert.deepEqual(mergedEntries["2024-01-01"], { first: "Good", second: "Bad", note: "x" });
});

test("parseBackupFile reads CSV and legacy JSON backups alike", async () => {
  const csv = await parseBackupFile({ text: async () => "date,mood,mood2,note\n2024-01-01,Good,,hi\n" });
  assert.equal(csv.format, "csv");
  assert.deepEqual(csv.entries, { "2024-01-01": entry("Good", null, "hi") });

  const legacy = await parseBackupFile({
    text: async () => JSON.stringify({ version: "1.0", exportDate: "x", entries: { "2024-01-01": "Good" } }),
  });
  assert.equal(legacy.format, "json");
  assert.deepEqual(legacy.entries, { "2024-01-01": entry("Good") });

  await assert.rejects(parseBackupFile({ text: async () => "hello world" }), /not a mood tracker/);
});

test("describeImportSource flags old JSON files and skipped rows", () => {
  assert.equal(describeImportSource({ format: "csv", skipped: 0 }), "");
  assert.match(describeImportSource({ format: "json", skipped: 0 }), /older JSON backup/);
  assert.match(describeImportSource({ format: "csv", skipped: 2 }), /^2 rows were skipped/);
  assert.match(describeImportSource({ format: "json", skipped: 1 }), /CSV\. 1 row was skipped/);
});
