import test from "node:test";
import assert from "node:assert/strict";
import { buildMoodContext, buildWeekGrid } from "../moodContext";
import type { TLegacyEntriesMap } from "../types";

const SAMPLE_ENTRIES: TLegacyEntriesMap = {
  "2024-01-01": "Great",
  "2024-01-02": { first: "Good", second: "Bad" },
  "2024-02-10": { first: "Awful", note: "Rough day at work" },
  "2024-03-05": { first: "Okay", note: "Quiet Sunday" },
};

test("buildMoodContext emits per-year aggregates", () => {
  const context = buildMoodContext(SAMPLE_ENTRIES, { includeNotes: false });

  assert.match(context, /Year 2024: 4 days tracked\./);
  assert.match(context, /Mood counts:/);
  assert.match(context, /Great 1/);
  assert.match(context, /Average mood score:/);
  assert.match(context, /Best month:/);
  assert.match(context, /Toughest month:/);
});

test("buildMoodContext excludes notes by default", () => {
  const context = buildMoodContext(SAMPLE_ENTRIES, { includeNotes: false });

  assert.doesNotMatch(context, /DAILY NOTES/);
  assert.doesNotMatch(context, /Rough day at work/);
  assert.doesNotMatch(context, /Quiet Sunday/);
});

test("buildMoodContext includes notes only when opted in", () => {
  const context = buildMoodContext(SAMPLE_ENTRIES, { includeNotes: true });

  assert.match(context, /DAILY NOTES/);
  assert.match(context, /2024-02-10: Rough day at work/);
  assert.match(context, /2024-03-05: Quiet Sunday/);
});

test("buildMoodContext handles empty entries", () => {
  const context = buildMoodContext({}, { includeNotes: true });

  assert.match(context, /has not logged any mood entries/);
});

test("buildMoodContext omits the notes section when opted in but no notes exist", () => {
  const context = buildMoodContext({ "2024-05-01": "Good" }, { includeNotes: true });

  assert.doesNotMatch(context, /DAILY NOTES/);
});

// 2024-01-01 is a Monday.
const WEEK_ENTRIES: TLegacyEntriesMap = {
  "2024-01-01": "Great", // Mon
  "2024-01-02": { first: "Good", second: "Bad" }, // Tue, split
  "2024-01-07": "Awful", // Sun
  "2024-01-08": "Good", // Mon, next week
  "2024-01-24": { note: "note only, no mood" }, // not a logged mood
  "2024-02-05": "Okay", // Mon, after an empty gap
};

test("buildMoodContext reports averages per month so trend questions are answerable", () => {
  const context = buildMoodContext(WEEK_ENTRIES, { includeNotes: false });
  // Jan: Great 2 + split (1 + -1)/2... counted as half Good, half Bad + Awful -2 + Good 1 over 4 days.
  assert.match(context, /Average by month, in order \(days logged\): Jan 0\.25 \(4d\), Feb 0\.50 \(1d\)\./);
});

test("buildMoodContext reports averages per weekday so weekday questions are answerable", () => {
  const context = buildMoodContext(WEEK_ENTRIES, { includeNotes: false });
  // Mon: Great 2, Good 1, Okay 0.5 -> 1.17 over 3 days. Tue: split Good/Bad -> 0. Sun: Awful -> -2.
  assert.match(context, /Average by weekday \(days logged\): Mon 1\.17 \(3d\), Tue 0\.00 \(1d\), Sun -2\.00 \(1d\)\./);
});

test("buildMoodContext sends only aggregates unless day-by-day sharing is opted in", () => {
  const byDefault = buildMoodContext(WEEK_ENTRIES, { includeNotes: false });
  assert.doesNotMatch(byDefault, /DAY-BY-DAY/);
  assert.doesNotMatch(byDefault, /2024-01-01/);

  const optedIn = buildMoodContext(WEEK_ENTRIES, { includeNotes: false, includeDaily: true });
  assert.match(optedIn, /DAY-BY-DAY MOODS \(user opted in to share these\):/);
  assert.match(optedIn, /2024-01-01 {2}A/);
  assert.doesNotMatch(optedIn, /note only/);
});

test("buildWeekGrid lays days out Monday to Sunday and skips empty weeks", () => {
  assert.deepEqual(buildWeekGrid(WEEK_ENTRIES), [
    'Letters: A=Great, B=Good, C=Okay, D=Bad, E=Awful. "." = nothing logged. Two letters = split day (first half, second half).',
    "week of     Mon Tue Wed Thu Fri Sat Sun",
    "2024-01-01  A   BD  .   .   .   .   E",
    "2024-01-08  B   .   .   .   .   .   .",
    "2024-02-05  C   .   .   .   .   .   .",
  ]);
});

test("buildWeekGrid starts the first row on the Monday of the first logged week", () => {
  // 2024-03-03 is a Sunday: its row is the week of Monday 2024-02-26.
  assert.deepEqual(buildWeekGrid({ "2024-03-03": "Good" }).slice(2), ["2024-02-26  .   .   .   .   .   .   B"]);
});

test("buildWeekGrid returns nothing when no mood is logged", () => {
  assert.deepEqual(buildWeekGrid({}), []);
  assert.deepEqual(buildWeekGrid({ "2024-01-01": { note: "just a note" } }), []);
});
