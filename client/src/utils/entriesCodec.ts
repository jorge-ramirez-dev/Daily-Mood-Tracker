import type { TMoodKey } from "../constants/moods";
import { MOODS } from "../constants/moods";
import { formatCsvRow, parseCsv, stripBom } from "./csv";
import { isEmptyEntry, normalizeEntry, serializeEntry } from "./data";
import { parseDateKeyStrict } from "./dateHelpers";
import type { TEntriesMap, TEntry, TLegacyEntriesMap, TStoredEntry } from "./types";

// The mood data file format: one row per logged day, sorted by date.
//
//   date,mood,mood2,note
//   2025-01-02,Bad,,"slept badly, long day"
//   2025-01-03,Good,Okay,
//
// - date:  YYYY-MM-DD
// - mood:  Great | Good | Okay | Bad | Awful (blank for a note-only day)
// - mood2: second mood of a split day, otherwise blank
// - note:  free text, quoted per RFC 4180 when needed
//
// Columns are found by header name, so extra columns added later (or by a
// spreadsheet) are ignored rather than breaking older versions of the app.
export const CSV_COLUMNS = ["date", "mood", "mood2", "note"] as const;

export type TDataFormat = "csv" | "json";

export type TDecodedEntries = {
  entries: TEntriesMap;
  format: TDataFormat;
  // Rows/keys that were dropped: unreadable date or unknown mood name.
  skipped: number;
};

const MOOD_BY_LOWERCASE = new Map<string, TMoodKey>(MOODS.map((mood) => [mood.key.toLowerCase(), mood.key]));

const pad = (value: number): string => String(value).padStart(2, "0");

// Canonical zero-padded key, or null when the text is not a real calendar date.
const toDateKey = (raw: string): string | null => {
  const parsed = parseDateKeyStrict(raw.trim());
  if (!parsed) return null;
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
};

export const entriesToCsv = (entries: TEntriesMap): string => {
  const lines = [formatCsvRow(CSV_COLUMNS)];
  for (const dateKey of Object.keys(entries).sort()) {
    const entry = normalizeEntry(entries[dateKey]);
    if (!entry || isEmptyEntry(entry)) continue;
    lines.push(formatCsvRow([dateKey, entry.first ?? "", entry.second ?? "", entry.note ?? ""]));
  }
  return `${lines.join("\n")}\n`;
};

// Blank is a valid "no mood"; anything else must be a known mood name.
const parseMoodCell = (cell: string | undefined): { ok: boolean; mood: TMoodKey | null } => {
  const text = (cell ?? "").trim();
  if (text === "") return { ok: true, mood: null };
  const mood = MOOD_BY_LOWERCASE.get(text.toLowerCase());
  return mood ? { ok: true, mood } : { ok: false, mood: null };
};

export const csvToEntries = (text: string): { entries: TEntriesMap; skipped: number } => {
  const rows = parseCsv(text);
  const entries: TEntriesMap = {};
  if (rows.length === 0) return { entries, skipped: 0 };

  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const column = (name: (typeof CSV_COLUMNS)[number]) => header.indexOf(name);
  const dateIndex = column("date");
  const moodIndex = column("mood");
  if (dateIndex === -1 || moodIndex === -1) {
    throw new Error('This CSV file is missing the "date" and "mood" columns of a mood tracker export');
  }
  const mood2Index = column("mood2");
  const noteIndex = column("note");

  let skipped = 0;
  for (const row of rows.slice(1)) {
    const dateKey = toDateKey(row[dateIndex] ?? "");
    const first = parseMoodCell(row[moodIndex]);
    const second = parseMoodCell(mood2Index === -1 ? "" : row[mood2Index]);
    if (!dateKey || !first.ok || !second.ok) {
      skipped += 1;
      continue;
    }

    const note = noteIndex === -1 ? "" : (row[noteIndex] ?? "");
    const entry = normalizeEntry({ first: first.mood, second: second.mood, note });
    if (!entry || isEmptyEntry(entry)) {
      skipped += 1;
      continue;
    }
    entries[dateKey] = entry;
  }

  return { entries, skipped };
};

const hasContent = (value: unknown): boolean => {
  if (typeof value === "string") return value !== "";
  if (!value || typeof value !== "object") return false;
  return Object.values(value).some((field) => field !== null && field !== undefined && field !== "");
};

// LEGACY JSON reader. Accepts both shapes the old app produced: the bare
// { "2025-01-01": ... } map (localStorage, cloud file) and the backup wrapper
// { version, exportDate, entries: { ... } }.
export const legacyToEntries = (raw: unknown): { entries: TEntriesMap; skipped: number } => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("This JSON file does not contain mood tracker data");
  }

  const wrapped = (raw as { entries?: unknown }).entries;
  const source = (
    wrapped && typeof wrapped === "object" && !Array.isArray(wrapped) ? wrapped : raw
  ) as Record<string, unknown>;

  const entries: TEntriesMap = {};
  let skipped = 0;
  for (const [rawKey, value] of Object.entries(source)) {
    const dateKey = toDateKey(rawKey);
    const entry = dateKey ? normalizeEntry(value as TStoredEntry) : null;
    if (!dateKey || !entry || isEmptyEntry(entry)) {
      // A blank day was never data; only report keys that held something.
      if (hasContent(value)) skipped += 1;
      continue;
    }
    entries[dateKey] = entry;
  }
  return { entries, skipped };
};

// LEGACY JSON writer: the exact compact shape older versions of the app read.
// Used only while a device has not been converted to CSV yet.
export const entriesToLegacyJson = (entries: TEntriesMap): string => {
  const legacy: TLegacyEntriesMap = {};
  for (const dateKey of Object.keys(entries).sort()) {
    const entry: TEntry | null = normalizeEntry(entries[dateKey]);
    if (!entry || isEmptyEntry(entry)) continue;
    legacy[dateKey] = serializeEntry(entry);
  }
  return JSON.stringify(legacy);
};

export const detectFormat = (text: string): TDataFormat | null => {
  const trimmed = stripBom(text).trimStart();
  if (trimmed === "") return null;
  if (trimmed.startsWith("{")) return "json";
  const firstLine = trimmed.split(/\r?\n|\r/, 1)[0].toLowerCase();
  const columns = firstLine.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
  return columns.includes("date") && columns.includes("mood") ? "csv" : null;
};

// Reads mood data in either format, telling the caller which one it was.
export const decodeEntries = (text: string): TDecodedEntries => {
  const format = detectFormat(text);
  if (format === "csv") return { ...csvToEntries(text), format };
  if (format === "json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(stripBom(text));
    } catch {
      throw new Error("This JSON file is damaged and could not be read");
    }
    return { ...legacyToEntries(parsed), format };
  }
  throw new Error("This file is not a mood tracker CSV or JSON file");
};
