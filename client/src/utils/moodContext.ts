import { MOODS, type TMonthLabel, type TMoodKey } from "../constants/moods";
import { MOOD_WEIGHTS } from "../constants/moodWeights";
import { aggregateYearData, normalizeEntry } from "./data";
import { getAvailableYears, getTotalDaysTracked } from "./appHelpers";
import { parseDateKeyStrict } from "./dateHelpers";
import type { TAggregatedRow, TLegacyEntriesMap as TEntriesMap } from "./types";

export type TBuildMoodContextOptions = {
  includeNotes: boolean;
  // Adds the day-by-day mood grid. Off by default: without it only aggregates
  // leave the device.
  includeDaily?: boolean;
};

type TNoteLine = { date: string; text: string };
type TMonthAverage = { month: TMonthLabel; average: number; days: number };

// Total logged days represented in a month row (split days sum to 1).
const monthDays = (row: TAggregatedRow): number =>
  MOODS.reduce((sum, mood) => sum + row[mood.key], 0);

// Weighted mood score averaged across the given rows; higher is better.
const weightedAverage = (rows: TAggregatedRow[]): number => {
  let weightedSum = 0;
  let totalCount = 0;
  for (const row of rows) {
    for (const mood of MOODS) {
      const count = row[mood.key];
      weightedSum += count * MOOD_WEIGHTS[mood.key];
      totalCount += count;
    }
  }
  if (totalCount === 0) return 0;
  return weightedSum / totalCount;
};

const formatCount = (value: number): string => String(Math.round(value * 100) / 100);

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

// Monday-based index (Mon = 0 ... Sun = 6) of a local date.
const weekdayIndex = (date: Date): number => (date.getDay() + 6) % 7;

// Score of one day: the mood's weight, or the mean of both for a split day.
const dayScore = (first: TMoodKey, second: TMoodKey | null): number =>
  second && second !== first ? (MOOD_WEIGHTS[first] + MOOD_WEIGHTS[second]) / 2 : MOOD_WEIGHTS[first];

// Mean mood score per weekday for one year. Computed here rather than left to
// the model: language models are unreliable at working out which weekday a
// date falls on and at averaging hundreds of values.
const weekdayAverages = (entries: TEntriesMap, year: number): { label: string; average: number; days: number }[] => {
  const sums = WEEKDAYS.map(() => ({ total: 0, days: 0 }));
  for (const dateKey of Object.keys(entries)) {
    const date = parseDateKeyStrict(dateKey);
    if (!date || date.getFullYear() !== year) continue;
    const entry = normalizeEntry(entries[dateKey]);
    if (!entry?.first) continue;
    const bucket = sums[weekdayIndex(date)];
    bucket.total += dayScore(entry.first, entry.second);
    bucket.days += 1;
  }
  return WEEKDAYS.map((label, index) => ({
    label,
    average: sums[index].days > 0 ? sums[index].total / sums[index].days : 0,
    days: sums[index].days,
  })).filter((entry) => entry.days > 0);
};

const GRID_LETTERS: Record<TMoodKey, string> = { Great: "A", Good: "B", Okay: "C", Bad: "D", Awful: "E" };

const pad = (value: number): string => String(value).padStart(2, "0");
const toKey = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// Day-by-day moods as one row per week with one column per weekday. This is
// several times smaller than a date-keyed list, and the weekday is carried by
// the column, so the model never has to derive it.
//
//   week of     Mon Tue Wed Thu Fri Sat Sun
//   2025-01-06  B   D   B   CA  .   B   D
export const buildWeekGrid = (entries: TEntriesMap): string[] => {
  const moodByDate = new Map<string, string>();
  for (const dateKey of Object.keys(entries)) {
    const date = parseDateKeyStrict(dateKey);
    const entry = normalizeEntry(entries[dateKey]);
    if (!date || !entry?.first) continue;
    const second = entry.second && entry.second !== entry.first ? GRID_LETTERS[entry.second] : "";
    moodByDate.set(toKey(date), GRID_LETTERS[entry.first] + second);
  }
  if (moodByDate.size === 0) return [];

  const sortedKeys = [...moodByDate.keys()].sort();
  const first = parseDateKeyStrict(sortedKeys[0]) as Date;
  const last = parseDateKeyStrict(sortedKeys[sortedKeys.length - 1]) as Date;

  const lines = [
    `Letters: ${MOODS.map((mood) => `${GRID_LETTERS[mood.key]}=${mood.key}`).join(", ")}. "." = nothing logged. Two letters = split day (first half, second half).`,
    `week of     ${WEEKDAYS.join(" ")}`,
  ];

  // Walk Monday to Monday in local time; constructing each date from parts
  // keeps the walk correct across daylight-saving changes.
  const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() - weekdayIndex(first));
  for (let offset = 0; ; offset += 7) {
    const monday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
    if (monday > last) break;

    const cells: string[] = [];
    let hasData = false;
    for (let day = 0; day < 7; day += 1) {
      const cell = moodByDate.get(toKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + day)));
      if (cell) hasData = true;
      cells.push((cell ?? ".").padEnd(3));
    }
    // Weeks with nothing logged are left out; the dates show the gap.
    if (hasData) lines.push(`${toKey(monday)}  ${cells.join(" ").trimEnd()}`);
  }
  return lines;
};

const buildYearSummary = (entries: TEntriesMap, year: number): string => {
  const rows = aggregateYearData(entries, year);
  const totalDays = getTotalDaysTracked(entries, year);

  const moodCounts = MOODS.map((mood) => {
    const count = rows.reduce((sum, row) => sum + row[mood.key], 0);
    return `${mood.key} ${Math.round(count * 100) / 100}`;
  }).join(", ");

  const overallAverage = weightedAverage(rows);

  const monthAverages: TMonthAverage[] = rows
    .map((row) => ({ month: row.month, average: weightedAverage([row]), days: monthDays(row) }))
    .filter((entry) => entry.days > 0);

  const best = monthAverages.reduce((leader, entry) => (entry.average > leader.average ? entry : leader));
  const toughest = monthAverages.reduce((leader, entry) => (entry.average < leader.average ? entry : leader));

  const byMonth = monthAverages
    .map((entry) => `${entry.month} ${entry.average.toFixed(2)} (${formatCount(entry.days)}d)`)
    .join(", ");

  const byWeekday = weekdayAverages(entries, year)
    .map((entry) => `${entry.label} ${entry.average.toFixed(2)} (${entry.days}d)`)
    .join(", ");

  return [
    `Year ${year}: ${totalDays} days tracked.`,
    `  Mood counts: ${moodCounts}.`,
    `  Average mood score: ${overallAverage.toFixed(2)} (range ${MOOD_WEIGHTS.Awful} to ${MOOD_WEIGHTS.Great}, higher is better).`,
    `  Best month: ${best.month} (avg ${best.average.toFixed(2)}). Toughest month: ${toughest.month} (avg ${toughest.average.toFixed(2)}).`,
    `  Average by month, in order (days logged): ${byMonth}.`,
    `  Average by weekday (days logged): ${byWeekday}.`,
  ].join("\n");
};

const collectNotes = (entries: TEntriesMap): TNoteLine[] => {
  const notes: TNoteLine[] = [];
  for (const date of Object.keys(entries).sort()) {
    const note = normalizeEntry(entries[date])?.note;
    if (!note) continue;
    notes.push({ date, text: note });
  }
  return notes;
};

// Builds the compact context sent as the LLM system prompt (and copied by
// "Copy for AI"). Reuses the app's existing aggregation so stats never drift
// from what the UI shows. By default only aggregates are emitted; the
// day-by-day grid and the daily notes are each appended only when opted in.
export const buildMoodContext = (entries: TEntriesMap, options: TBuildMoodContextOptions): string => {
  const currentYear = new Date().getFullYear();
  const years = getAvailableYears(entries, currentYear).filter(
    (year) => getTotalDaysTracked(entries, year) > 0
  );

  if (years.length === 0) {
    return "The user has not logged any mood entries yet.";
  }

  const lines: string[] = [
    "MOOD DATA SUMMARY",
    `Mood scale (weight): ${MOODS.map((mood) => `${mood.key}=${MOOD_WEIGHTS[mood.key]}`).join(", ")}.`,
    "Split days count as half toward each of two moods.",
    "",
  ];

  for (const year of years) {
    lines.push(buildYearSummary(entries, year));
  }

  if (options.includeDaily) {
    const grid = buildWeekGrid(entries);
    if (grid.length > 0) {
      lines.push("", "DAY-BY-DAY MOODS (user opted in to share these):", ...grid);
    }
  }

  if (options.includeNotes) {
    const notes = collectNotes(entries);
    if (notes.length > 0) {
      lines.push("", "DAILY NOTES (user opted in to share these):");
      for (const note of notes) {
        lines.push(`- ${note.date}: ${note.text}`);
      }
    }
  }

  return lines.join("\n");
};
