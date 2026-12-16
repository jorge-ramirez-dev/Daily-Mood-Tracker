import test from "node:test";
import assert from "node:assert/strict";
import {
  csvToEntries,
  decodeEntries,
  detectFormat,
  entriesToCsv,
  entriesToLegacyJson,
  legacyToEntries,
} from "../entriesCodec";
import type { TEntriesMap } from "../types";

const SAMPLE: TEntriesMap = {
  "2025-01-03": { first: "Good", second: "Okay", note: null },
  "2025-01-01": { first: "Great", second: null, note: null },
  "2025-01-02": { first: "Bad", second: null, note: 'slept badly, "long" day\nsecond line' },
  "2025-01-04": { first: null, second: null, note: "note only, no mood" },
};

test("entriesToCsv writes a header and one sorted row per day", () => {
  assert.equal(
    entriesToCsv(SAMPLE),
    [
      "date,mood,mood2,note",
      "2025-01-01,Great,,",
      '2025-01-02,Bad,,"slept badly, ""long"" day\nsecond line"',
      "2025-01-03,Good,Okay,",
      '2025-01-04,,,"note only, no mood"',
      "",
    ].join("\n")
  );
});

test("entriesToCsv omits days with no mood and no note", () => {
  assert.equal(entriesToCsv({ "2025-01-01": { first: null, second: null, note: null } }), "date,mood,mood2,note\n");
});

test("CSV round-trips every kind of entry losslessly", () => {
  const { entries, skipped } = csvToEntries(entriesToCsv(SAMPLE));
  assert.equal(skipped, 0);
  assert.deepEqual(entries, SAMPLE);
});

test("csvToEntries finds columns by name, ignores extras, and is case-insensitive", () => {
  const text = "Note,extra,Date,MOOD\nhello,zzz,2025-02-01,good\n";
  assert.deepEqual(csvToEntries(text).entries, {
    "2025-02-01": { first: "Good", second: null, note: "hello" },
  });
});

test("csvToEntries skips and counts rows it cannot trust", () => {
  const text = [
    "date,mood,mood2,note",
    "2025-01-01,Good,,ok",
    "1/2/2025,Good,,spreadsheet mangled the date",
    "2025-02-30,Good,,not a real date",
    "2025-01-03,Ecstatic,,unknown mood",
    "2025-01-04,Good,Meh,unknown second mood",
    "2025-01-05,,,",
  ].join("\n");
  const { entries, skipped } = csvToEntries(text);
  assert.deepEqual(Object.keys(entries), ["2025-01-01"]);
  assert.equal(skipped, 5);
});

test("csvToEntries normalizes unpadded dates and promotes a lone second mood", () => {
  assert.deepEqual(csvToEntries("date,mood,mood2\n2025-1-5,,Bad\n").entries, {
    "2025-01-05": { first: "Bad", second: null, note: null },
  });
});

test("csvToEntries rejects a CSV that is not a mood export", () => {
  assert.throws(() => csvToEntries("name,amount\nrent,900\n"), /missing the "date" and "mood" columns/);
});

test("legacyToEntries reads every shape the old JSON format stored", () => {
  const { entries, skipped } = legacyToEntries({
    "2024-01-01": "Great",
    "2024-01-02": { first: "Good", second: "Bad" },
    "2024-01-03": { primary: "Okay", secondary: "Good", note: "aliases" },
    "2024-01-04": { mood: "Awful" },
    "2024-01-05": { note: "note only" },
    "2024-01-06": null,
    "2024-01-07": "Ecstatic",
    "not-a-date": "Good",
  });
  assert.deepEqual(entries, {
    "2024-01-01": { first: "Great", second: null, note: null },
    "2024-01-02": { first: "Good", second: "Bad", note: null },
    "2024-01-03": { first: "Okay", second: "Good", note: "aliases" },
    "2024-01-04": { first: "Awful", second: null, note: null },
    "2024-01-05": { first: null, second: null, note: "note only" },
  });
  // The unknown mood and the bad key are reported; the explicit null day is not.
  assert.equal(skipped, 2);
});

test("legacyToEntries unwraps the old backup file envelope", () => {
  const { entries } = legacyToEntries({ version: "1.0", exportDate: "2024-05-01T00:00:00Z", entries: { "2024-01-01": "Good" } });
  assert.deepEqual(entries, { "2024-01-01": { first: "Good", second: null, note: null } });
});

test("legacyToEntries rejects JSON that is not an object", () => {
  assert.throws(() => legacyToEntries([1, 2]), /does not contain mood tracker data/);
  assert.throws(() => legacyToEntries(null), /does not contain mood tracker data/);
});

test("entriesToLegacyJson writes the compact shape old versions read, and it reads back", () => {
  const json = entriesToLegacyJson(SAMPLE);
  assert.deepEqual(JSON.parse(json), {
    "2025-01-01": "Great",
    "2025-01-02": { first: "Bad", note: 'slept badly, "long" day\nsecond line' },
    "2025-01-03": { first: "Good", second: "Okay" },
    "2025-01-04": { note: "note only, no mood" },
  });
  assert.deepEqual(legacyToEntries(JSON.parse(json)).entries, SAMPLE);
});

test("JSON -> CSV conversion keeps every entry", () => {
  const legacyJson = entriesToLegacyJson(SAMPLE);
  const fromJson = decodeEntries(legacyJson);
  const fromCsv = decodeEntries(entriesToCsv(fromJson.entries));
  assert.equal(fromJson.format, "json");
  assert.equal(fromCsv.format, "csv");
  assert.deepEqual(fromCsv.entries, SAMPLE);
});

test("detectFormat tells the formats apart by content", () => {
  assert.equal(detectFormat("date,mood,mood2,note\n"), "csv");
  assert.equal(detectFormat('﻿"date","mood"\r\n'), "csv");
  assert.equal(detectFormat('  {"2024-01-01":"Good"}'), "json");
  assert.equal(detectFormat("hello"), null);
  assert.equal(detectFormat(""), null);
});

test("decodeEntries reports damaged or foreign files clearly", () => {
  assert.throws(() => decodeEntries('{"2024-01-01":'), /damaged/);
  assert.throws(() => decodeEntries("just some text"), /not a mood tracker CSV or JSON file/);
});

test("CSV is smaller than the JSON it replaces", () => {
  const many: TEntriesMap = {};
  for (let day = 1; day <= 28; day += 1) {
    const key = `2025-02-${String(day).padStart(2, "0")}`;
    many[key] = { first: "Good", second: day % 5 === 0 ? "Bad" : null, note: day % 3 === 0 ? "a short note" : null };
  }
  assert.ok(entriesToCsv(many).length < entriesToLegacyJson(many).length);
});
