import { TMonthLabel, TMoodKey } from "../constants/moods";

// The one in-memory shape of a logged day. Every entry the app holds or writes
// has exactly these three fields.
export type TEntry = { first: TMoodKey | null; second: TMoodKey | null; note: string | null };

export type TNormalizedEntry = TEntry | null;

export type TEntriesMap = Record<string, TEntry>;

// LEGACY: the shapes the old JSON format stored, kept only so old data can
// still be read. A day was a bare mood string, or an object using any of
// several historical key names. Never write this shape except through
// entriesToLegacyJson. TEntry is assignable to it, so read-only helpers typed
// with the legacy map accept both.
export type TStoredEntry =
  | null
  | TMoodKey
  | {
      first?: TMoodKey | null;
      second?: TMoodKey | null;
      primary?: TMoodKey | null;
      secondary?: TMoodKey | null;
      mood?: TMoodKey | null;
      note?: string | null;
    };

export type TLegacyEntriesMap = Record<string, TStoredEntry>;

export type TAggregatedRow = {
  month: TMonthLabel;
  monthIndex: number;
} & Record<TMoodKey, number>;
