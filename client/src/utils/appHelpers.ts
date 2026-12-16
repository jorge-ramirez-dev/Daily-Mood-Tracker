import type { TEntriesMap, TLegacyEntriesMap, TNormalizedEntry } from "./types";
import { areEntriesEqual, isEmptyEntry, normalizeEntry } from "./data";
import { decodeEntries, entriesToCsv, type TDecodedEntries } from "./entriesCodec";
import { parseDateKeyStrict } from "./dateHelpers";

export const getTodayKey = (date: Date = new Date()): string => {
  const timezoneOffset = date.getTimezoneOffset() * 60000;
  const localISO = new Date(date.getTime() - timezoneOffset).toISOString().slice(0, 10);
  return localISO;
};

export const formatTodayLabel = (date: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(date);

export const getAvailableYears = (entries: TLegacyEntriesMap, currentYear: number): number[] => {
  const years = new Set<number>();
  Object.keys(entries).forEach((key) => {
    const parsed = parseDateKeyStrict(key);
    if (parsed) years.add(parsed.getFullYear());
  });
  years.add(currentYear);
  return Array.from(years).sort((a, b) => b - a);
};

export const getTotalDaysTracked = (entries: TLegacyEntriesMap, year: number): number => {
  return Object.entries(entries).filter(([date, value]) => {
    const parsed = parseDateKeyStrict(date);
    if (!parsed || parsed.getFullYear() !== year) return false;
    const normalized = normalizeEntry(value);
    return Boolean(normalized?.first);
  }).length;
};

const BOM = "\uFEFF";

export const downloadTextFile = (content: string, fileName: string, mimeType = "text/plain;charset=utf-8"): void => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

// Downloads every entry as a CSV backup file. The byte-order mark makes Excel
// read the file as UTF-8, so accented characters in notes survive a
// double-click open; the importer strips it again.
export const downloadBackup = (entries: TEntriesMap): void => {
  downloadTextFile(BOM + entriesToCsv(entries), `mood-tracker-backup-${getTodayKey()}.csv`, "text/csv;charset=utf-8");
};

export type TEntryConflict = {
  dateKey: string;
  current: TNormalizedEntry;
  incoming: TNormalizedEntry;
};

export type TMergeStats = {
  added: number;
  unchanged: number;
  conflicts: number;
};

export type TMergeResult = {
  mergedEntries: TEntriesMap;
  conflicts: TEntryConflict[];
  stats: TMergeStats;
};

// Reads a backup file in the current CSV format or the older JSON format.
// The format is detected from the content, not the file extension.
export const parseBackupFile = async (file: Pick<File, "text">): Promise<TDecodedEntries> =>
  decodeEntries(await file.text());

export const mergeEntries = (currentEntries: TEntriesMap, incomingEntries: TEntriesMap): TMergeResult => {
  const conflicts: TEntryConflict[] = [];
  const mergedEntries = { ...currentEntries };
  const stats: TMergeStats = { added: 0, unchanged: 0, conflicts: 0 };

  for (const dateKey of Object.keys(incomingEntries)) {
    const incoming = normalizeEntry(incomingEntries[dateKey]);
    if (!incoming || isEmptyEntry(incoming)) continue;

    const current = normalizeEntry(mergedEntries[dateKey]);

    // No local entry for this day — nothing to decide, adopt the incoming one.
    if (!current || isEmptyEntry(current)) {
      mergedEntries[dateKey] = incoming;
      stats.added += 1;
      continue;
    }

    // Identical entry — skip the unnecessary overwrite.
    if (areEntriesEqual(current, incoming)) {
      stats.unchanged += 1;
      continue;
    }

    // Real difference (mood or note) — let the user decide, keep local for now.
    conflicts.push({ dateKey, current, incoming });
    stats.conflicts += 1;
  }

  return { mergedEntries, conflicts, stats };
};

export const applyEntryConflictResolution = (
  entries: TEntriesMap,
  dateKey: string,
  incoming: TNormalizedEntry
): TEntriesMap => {
  if (!incoming || isEmptyEntry(incoming)) return entries;
  return { ...entries, [dateKey]: { first: incoming.first, second: incoming.second, note: incoming.note } };
};

export const formatEntryForConflict = (entry: TNormalizedEntry): string => {
  if (!entry) return "(empty)";

  const moods = [entry.first, entry.second].filter(Boolean).join(" + ");
  const moodLabel = moods || "No mood";
  return entry.note ? `${moodLabel} — "${entry.note}"` : moodLabel;
};

const pluralDays = (count: number): string => `${count} ${count === 1 ? "day" : "days"}`;

// Wording for the "the cloud copy differs from this device" prompts shown
// before a backup would overwrite it. `remoteOnly` = days that exist only in
// the cloud; `differing` = days present on both sides with different content.
export const describeRemoteDifferences = (remoteOnly: number, differing: number): { found: string; lost: string } => {
  const found = [
    remoteOnly > 0 ? `${pluralDays(remoteOnly)} that ${remoteOnly === 1 ? "is" : "are"} not on this device` : null,
    differing > 0 ? `${pluralDays(differing)} that ${differing === 1 ? "differs" : "differ"} from this device` : null,
  ]
    .filter(Boolean)
    .join(" and ");

  const lost = [
    remoteOnly > 0 ? `${pluralDays(remoteOnly)} stored only in Drive will be deleted from it.` : null,
    differing > 0 ? `${pluralDays(differing)} will be replaced with this device's version.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return { found, lost };
};

export const describeSkippedRows = (skipped: number): string =>
  skipped > 0
    ? `${skipped} ${skipped === 1 ? "row was" : "rows were"} skipped (unreadable date or unknown mood).`
    : "";

// Shown when importing a backup file: says that an old-format file still
// works but new backups are CSV, and reports anything that could not be read.
export const describeImportSource = (decoded: Pick<TDecodedEntries, "format" | "skipped">): string =>
  [
    decoded.format === "json" ? "This is an older JSON backup. It still works; new backups are saved as CSV." : "",
    describeSkippedRows(decoded.skipped),
  ]
    .filter(Boolean)
    .join(" ");
