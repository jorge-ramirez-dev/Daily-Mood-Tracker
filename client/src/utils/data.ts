import type { TMoodKey } from "../constants/moods";
import { MOODS, MONTHS } from "../constants/moods";
import type { TAggregatedRow, TNormalizedEntry, TStoredEntry } from "./types";
import { parseDateKeyStrict } from "./dateHelpers";

const baseMoodCounts = MOODS.reduce<Record<TMoodKey, number>>((acc, mood) => {
  acc[mood.key] = 0;
  return acc;
}, {} as Record<TMoodKey, number>);

const buildEmptyYear = (): TAggregatedRow[] =>
  MONTHS.map((month, monthIndex) => ({
    month,
    monthIndex,
    ...baseMoodCounts,
  }));

const MOOD_KEYS = new Set<string>(MOODS.map((mood) => mood.key));

export const isMoodKey = (value: unknown): value is TMoodKey => typeof value === "string" && MOOD_KEYS.has(value);

const toMood = (value: unknown): TMoodKey | null => (isMoodKey(value) ? value : null);

// Reads an entry in any shape the app has ever stored (see TStoredEntry) and
// returns the single canonical shape. Unknown mood names become null rather
// than being trusted, since this also runs on imported and cloud data.
export const normalizeEntry = (value: TStoredEntry | undefined): TNormalizedEntry => {
  if (!value) return null;

  if (typeof value === "string") {
    const mood = toMood(value);
    return mood ? { first: mood, second: null, note: null } : null;
  }
  if (typeof value === "object") {
    const first = toMood(value.first) ?? toMood(value.primary) ?? toMood(value.mood);
    const second = toMood(value.second) ?? toMood(value.secondary);
    const note = typeof value.note === "string" && value.note !== "" ? value.note : null;
    if (!first && second) {
      return { first: second, second: null, note };
    }
    return { first, second, note };
  }
  return null;
};

// A day with neither a mood nor a note carries no information and is not stored.
export const isEmptyEntry = (entry: TNormalizedEntry): boolean => !entry || (!entry.first && !entry.note);

export const areEntriesEqual = (a: TStoredEntry | undefined, b: TStoredEntry | undefined): boolean => {
  const normalizedA = normalizeEntry(a);
  const normalizedB = normalizeEntry(b);
  if (!normalizedA && !normalizedB) return true;
  if (!normalizedA || !normalizedB) return false;
  return (
    normalizedA.first === normalizedB.first &&
    normalizedA.second === normalizedB.second &&
    normalizedA.note === normalizedB.note
  );
};

// LEGACY: produces the compact polymorphic shape of the old JSON format. Only
// entriesToLegacyJson should need this; in-memory entries stay as TEntry.
export const serializeEntry = ({ first, second, note }: { first: TMoodKey | null; second: TMoodKey | null; note: string | null }): TStoredEntry => {
  if (!first && !note) return null;

  // Note-only entry (no mood yet)
  if (!first) return { note };

  // If there's a note, always return object format
  if (note) {
    return { first, ...(second && { second }), note };
  }

  // Original logic for entries without notes
  if (!second) return first;
  return { first, second };
};

const addMoodCount = (row: TAggregatedRow, moodKey: TMoodKey | null, weight: number) => {
  if (!moodKey) return;
  if (!Object.prototype.hasOwnProperty.call(row, moodKey)) return;
  const nextValue = (row[moodKey] ?? 0) + weight;
  row[moodKey] = Math.round(nextValue * 100) / 100;
};

export const aggregateYearData = (entries: Record<string, TStoredEntry> = {}, year = new Date().getFullYear()) => {
  const template = buildEmptyYear();

  Object.entries(entries).forEach(([dateKey, moodValue]) => {
    const parsed = parseDateKeyStrict(dateKey);
    if (!parsed) return;
    if (parsed.getFullYear() !== year) return;
    const monthIndex = parsed.getMonth();
    if (!template[monthIndex]) return;

    const normalized = normalizeEntry(moodValue);
    if (!normalized?.first) return;
    const hasSplit = normalized.second && normalized.second !== normalized.first;

    if (hasSplit) {
      addMoodCount(template[monthIndex], normalized.first, 0.5);
      addMoodCount(template[monthIndex], normalized.second, 0.5);
    } else {
      addMoodCount(template[monthIndex], normalized.first, 1);
    }
  });

  return template;
};

export const hasYearData = (data: TAggregatedRow[] = []) => data.some((row) => MOODS.some((mood) => row[mood.key] > 0));
