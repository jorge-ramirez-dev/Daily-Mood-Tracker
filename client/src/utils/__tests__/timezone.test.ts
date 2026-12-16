// Must run before any Date is created: pins this test file to a zone WEST of
// UTC, where parsing a date key as UTC midnight lands on the previous day.
// node --test runs each file in its own process, so this does not leak.
process.env.TZ = "America/Los_Angeles";

import test from "node:test";
import assert from "node:assert/strict";
import { aggregateYearData } from "../data";
import { getAvailableYears, getTotalDaysTracked } from "../appHelpers";
import { parseDateKeyStrict } from "../dateHelpers";
import { buildMoodContext, buildWeekGrid } from "../moodContext";
import type { TLegacyEntriesMap } from "../types";

const ENTRIES: TLegacyEntriesMap = {
  "2025-01-01": "Great",
  "2025-03-01": "Good",
  "2025-12-31": "Okay",
};

test("the test process really runs west of UTC", () => {
  assert.ok(new Date(2025, 0, 1).getTimezoneOffset() > 0);
});

test("aggregateYearData keeps the 1st of a month in its own month west of UTC", () => {
  const rows = aggregateYearData(ENTRIES, 2025);
  assert.equal(rows[0].Great, 1, "Jan 1 belongs to January 2025");
  assert.equal(rows[2].Good, 1, "Mar 1 belongs to March");
  assert.equal(rows[1].Good, 0, "Mar 1 must not leak into February");
  assert.equal(rows[11].Okay, 1);

  const previousYear = aggregateYearData(ENTRIES, 2024);
  assert.equal(previousYear[11].Great, 0, "Jan 1 2025 must not leak into December 2024");
});

test("getAvailableYears does not invent the previous year for a Jan 1 entry", () => {
  assert.deepEqual(getAvailableYears({ "2025-01-01": "Great" }, 2025), [2025]);
});

test("getTotalDaysTracked counts Jan 1 in its own year", () => {
  assert.equal(getTotalDaysTracked(ENTRIES, 2025), 3);
  assert.equal(getTotalDaysTracked(ENTRIES, 2024), 0);
});

test("parseDateKeyStrict builds local dates and rejects junk", () => {
  const parsed = parseDateKeyStrict("2025-01-01");
  assert.ok(parsed);
  assert.equal(parsed.getFullYear(), 2025);
  assert.equal(parsed.getMonth(), 0);
  assert.equal(parsed.getDate(), 1);

  assert.equal(parseDateKeyStrict("2025-02-30"), null);
  assert.equal(parseDateKeyStrict("not-a-date"), null);
  assert.equal(parseDateKeyStrict(""), null);
});

test("weekday stats and the week grid use the local calendar day west of UTC", () => {
  // 2024-01-01 is a Monday. Parsed as UTC it would be Sunday Dec 31 here.
  const entries: TLegacyEntriesMap = { "2024-01-01": "Great" };
  assert.match(buildMoodContext(entries, { includeNotes: false }), /Average by weekday \(days logged\): Mon 2\.00 \(1d\)\./);
  assert.deepEqual(buildWeekGrid(entries).slice(2), ["2024-01-01  A   .   .   .   .   .   ."]);
});
