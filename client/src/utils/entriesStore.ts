import { decodeEntries, entriesToCsv, entriesToLegacyJson, type TDataFormat } from "./entriesCodec";
import type { TEntriesMap } from "./types";

// Where mood entries live in localStorage.
//
// - CSV_KEY:           current format. Present once a device is on CSV.
// - LEGACY_JSON_KEY:   the original JSON store. A device that still has data
//                      here (and no CSV_KEY) keeps reading AND writing JSON
//                      until the user accepts the conversion prompt.
// - LEGACY_BACKUP_KEY: untouched copy of the JSON store, kept after converting.
export const CSV_KEY = "mood-tracker.entries.csv";
export const LEGACY_JSON_KEY = "mood-tracker.daily.entries";
export const LEGACY_BACKUP_KEY = "mood-tracker.daily.entries.pre-csv-backup";
const MIGRATION_DISMISSED_KEY = "mood-tracker.csv-migration.dismissed";
const CORRUPT_KEY_PREFIX = "mood-tracker.entries.unreadable.";

type TStorage = Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;

export type TLoadedStore = {
  entries: TEntriesMap;
  // The format this device is currently stored in, and must keep saving in.
  format: TDataFormat;
  // Entries that could not be read (unknown mood, bad date) and are not shown.
  skipped: number;
};

// Data we cannot parse is moved aside, never overwritten: the next save would
// otherwise replace it with an empty store.
const quarantine = (storage: NonNullable<TStorage>, key: string, raw: string): void => {
  try {
    storage.setItem(`${CORRUPT_KEY_PREFIX}${Date.now()}`, raw);
    storage.removeItem(key);
  } catch {
    // Storage full: leave the original in place rather than lose it.
  }
};

const readKey = (storage: NonNullable<TStorage>, key: string): { entries: TEntriesMap; skipped: number } | null => {
  const raw = storage.getItem(key);
  if (raw === null) return null;
  if (raw.trim() === "") return { entries: {}, skipped: 0 };
  try {
    const { entries, skipped } = decodeEntries(raw);
    return { entries, skipped };
  } catch {
    quarantine(storage, key, raw);
    return null;
  }
};

export const loadStore = (storage: TStorage): TLoadedStore => {
  const empty: TLoadedStore = { entries: {}, format: "csv", skipped: 0 };
  if (!storage) return empty;

  const csv = readKey(storage, CSV_KEY);
  if (csv) return { ...csv, format: "csv" };

  const legacy = readKey(storage, LEGACY_JSON_KEY);
  // An existing JSON store with real data stays JSON until the user converts.
  // An empty one (new or cleared device) simply starts on CSV.
  if (legacy && Object.keys(legacy.entries).length > 0) return { ...legacy, format: "json" };

  return empty;
};

// Returns false when the browser refused the write (storage full or blocked).
export const saveStore = (storage: TStorage, entries: TEntriesMap, format: TDataFormat): boolean => {
  if (!storage) return true;
  try {
    if (format === "csv") {
      storage.setItem(CSV_KEY, entriesToCsv(entries));
    } else {
      storage.setItem(LEGACY_JSON_KEY, entriesToLegacyJson(entries));
    }
    return true;
  } catch {
    return false;
  }
};

export type TFormatSizes = { jsonBytes: number; csvBytes: number; savedPercent: number };

// Size of the data in each format, for the conversion prompt.
export const compareFormatSizes = (storage: TStorage, entries: TEntriesMap): TFormatSizes => {
  const jsonBytes = (storage?.getItem(LEGACY_JSON_KEY) ?? entriesToLegacyJson(entries)).length;
  const csvBytes = entriesToCsv(entries).length;
  const savedPercent = jsonBytes > 0 ? Math.round((1 - csvBytes / jsonBytes) * 100) : 0;
  return { jsonBytes, csvBytes, savedPercent };
};

// Switches this device from the JSON store to the CSV store. The CSV is
// written and read back before anything else changes; the original JSON is
// then kept verbatim under LEGACY_BACKUP_KEY. Returns false, changing nothing,
// if the CSV could not be written or does not read back identically.
export const convertStoreToCsv = (storage: TStorage, entries: TEntriesMap): boolean => {
  if (!storage) return false;
  const csv = entriesToCsv(entries);
  try {
    storage.setItem(CSV_KEY, csv);
    const readBack = storage.getItem(CSV_KEY);
    if (readBack === null || entriesToCsv(decodeEntries(readBack).entries) !== csv) {
      storage.removeItem(CSV_KEY);
      return false;
    }
  } catch {
    storage.removeItem(CSV_KEY);
    return false;
  }

  const legacyRaw = storage.getItem(LEGACY_JSON_KEY);
  if (legacyRaw !== null) {
    try {
      storage.setItem(LEGACY_BACKUP_KEY, legacyRaw);
      storage.removeItem(LEGACY_JSON_KEY);
    } catch {
      // No room for the backup copy: leave the JSON where it is. CSV_KEY now
      // takes precedence on load, so the old key is simply an unused backup.
    }
  }
  return true;
};

// "Clear" means the user wants their data gone, including the kept JSON copy.
export const clearLegacyCopies = (storage: TStorage): void => {
  if (!storage) return;
  storage.removeItem(LEGACY_BACKUP_KEY);
  storage.removeItem(LEGACY_JSON_KEY);
};

export const isMigrationDismissed = (storage: TStorage): boolean =>
  storage?.getItem(MIGRATION_DISMISSED_KEY) === "true";

export const dismissMigration = (storage: TStorage): void => {
  try {
    storage?.setItem(MIGRATION_DISMISSED_KEY, "true");
  } catch {
    // Not being able to remember the dismissal only means the prompt repeats.
  }
};
