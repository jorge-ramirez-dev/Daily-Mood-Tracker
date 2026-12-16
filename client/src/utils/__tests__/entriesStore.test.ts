import test from "node:test";
import assert from "node:assert/strict";
import {
  CSV_KEY,
  LEGACY_BACKUP_KEY,
  LEGACY_JSON_KEY,
  clearLegacyCopies,
  compareFormatSizes,
  convertStoreToCsv,
  dismissMigration,
  isMigrationDismissed,
  loadStore,
  saveStore,
} from "../entriesStore";
import type { TEntriesMap } from "../types";

const createMockStorage = (initial: Record<string, string> = {}, options: { failWrites?: boolean } = {}) => {
  const store: Record<string, string> = { ...initial };
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      if (options.failWrites) throw new Error("QuotaExceededError");
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    dump: () => ({ ...store }),
  };
};

const LEGACY_RAW = JSON.stringify({
  "2024-01-01": "Good",
  "2024-01-02": { primary: "Okay", secondary: "Bad", note: "old alias keys" },
});

const LEGACY_ENTRIES: TEntriesMap = {
  "2024-01-01": { first: "Good", second: null, note: null },
  "2024-01-02": { first: "Okay", second: "Bad", note: "old alias keys" },
};

test("a brand-new device starts on CSV", () => {
  assert.deepEqual(loadStore(createMockStorage()), { entries: {}, format: "csv", skipped: 0 });
  assert.deepEqual(loadStore(null), { entries: {}, format: "csv", skipped: 0 });
});

test("a device with old JSON data is detected and stays on JSON", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: LEGACY_RAW });
  const loaded = loadStore(storage);
  assert.equal(loaded.format, "json");
  assert.deepEqual(loaded.entries, LEGACY_ENTRIES);
  // Loading alone must not rewrite or move anything.
  assert.deepEqual(storage.dump(), { [LEGACY_JSON_KEY]: LEGACY_RAW });
});

test("an empty JSON store is not worth a conversion prompt", () => {
  assert.equal(loadStore(createMockStorage({ [LEGACY_JSON_KEY]: "{}" })).format, "csv");
});

test("an unconverted device keeps saving JSON that older versions can read", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: LEGACY_RAW });
  const next: TEntriesMap = { ...LEGACY_ENTRIES, "2024-01-03": { first: "Great", second: null, note: null } };

  assert.equal(saveStore(storage, next, "json"), true);

  assert.equal(storage.getItem(CSV_KEY), null);
  assert.deepEqual(JSON.parse(storage.getItem(LEGACY_JSON_KEY) ?? ""), {
    "2024-01-01": "Good",
    "2024-01-02": { first: "Okay", second: "Bad", note: "old alias keys" },
    "2024-01-03": "Great",
  });
  assert.deepEqual(loadStore(storage).entries, next);
});

test("saving on CSV writes the CSV key and reads back", () => {
  const storage = createMockStorage();
  saveStore(storage, LEGACY_ENTRIES, "csv");
  assert.equal(
    storage.getItem(CSV_KEY),
    'date,mood,mood2,note\n2024-01-01,Good,,\n2024-01-02,Okay,Bad,old alias keys\n'
  );
  assert.deepEqual(loadStore(storage), { entries: LEGACY_ENTRIES, format: "csv", skipped: 0 });
});

test("convertStoreToCsv switches format, keeps every entry, and preserves the original JSON", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: LEGACY_RAW });
  const before = loadStore(storage);

  assert.equal(convertStoreToCsv(storage, before.entries), true);

  const after = loadStore(storage);
  assert.equal(after.format, "csv");
  assert.deepEqual(after.entries, before.entries);
  assert.equal(storage.getItem(LEGACY_JSON_KEY), null);
  assert.equal(storage.getItem(LEGACY_BACKUP_KEY), LEGACY_RAW, "the original JSON is kept byte-for-byte");
});

test("convertStoreToCsv changes nothing when storage refuses the write", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: LEGACY_RAW }, { failWrites: true });
  assert.equal(convertStoreToCsv(storage, LEGACY_ENTRIES), false);
  assert.deepEqual(storage.dump(), { [LEGACY_JSON_KEY]: LEGACY_RAW });
  assert.equal(loadStore(storage).format, "json");
});

test("saveStore reports a refused write instead of throwing", () => {
  assert.equal(saveStore(createMockStorage({}, { failWrites: true }), LEGACY_ENTRIES, "csv"), false);
});

test("CSV wins once it exists, even if an old JSON key is still around", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: LEGACY_RAW });
  saveStore(storage, { "2025-05-05": { first: "Great", second: null, note: null } }, "csv");
  const loaded = loadStore(storage);
  assert.equal(loaded.format, "csv");
  assert.deepEqual(Object.keys(loaded.entries), ["2025-05-05"]);
});

test("unreadable stored data is moved aside, not overwritten", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: '{"2024-01-01": "Goo' });
  assert.deepEqual(loadStore(storage), { entries: {}, format: "csv", skipped: 0 });

  const dump = storage.dump();
  const quarantined = Object.keys(dump).filter((key) => key.startsWith("mood-tracker.entries.unreadable."));
  assert.equal(quarantined.length, 1);
  assert.equal(dump[quarantined[0]], '{"2024-01-01": "Goo');
  assert.equal(storage.getItem(LEGACY_JSON_KEY), null);
});

test("entries this version cannot read are counted, not silently lost", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: JSON.stringify({ "2024-01-01": "Good", "2024-01-02": "Ecstatic" }) });
  const loaded = loadStore(storage);
  assert.equal(loaded.skipped, 1);
  assert.deepEqual(Object.keys(loaded.entries), ["2024-01-01"]);
});

test("compareFormatSizes measures the real stored JSON against its CSV", () => {
  const pretty = JSON.stringify(JSON.parse(LEGACY_RAW), null, 2);
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: pretty });
  const sizes = compareFormatSizes(storage, LEGACY_ENTRIES);
  assert.equal(sizes.jsonBytes, pretty.length);
  assert.ok(sizes.csvBytes < sizes.jsonBytes);
  assert.ok(sizes.savedPercent > 0 && sizes.savedPercent < 100);
});

test("Clear also removes the kept JSON copy", () => {
  const storage = createMockStorage({ [LEGACY_JSON_KEY]: LEGACY_RAW });
  convertStoreToCsv(storage, LEGACY_ENTRIES);
  clearLegacyCopies(storage);
  assert.equal(storage.getItem(LEGACY_BACKUP_KEY), null);
  assert.equal(storage.getItem(LEGACY_JSON_KEY), null);
});

test("a declined conversion prompt is remembered", () => {
  const storage = createMockStorage();
  assert.equal(isMigrationDismissed(storage), false);
  dismissMigration(storage);
  assert.equal(isMigrationDismissed(storage), true);
});
