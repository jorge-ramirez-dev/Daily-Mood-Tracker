import test from "node:test";
import assert from "node:assert/strict";
import { formatCsvField, formatCsvRow, parseCsv } from "../csv";

test("parseCsv splits plain rows and tolerates a missing final newline", () => {
  assert.deepEqual(parseCsv("a,b,c\n1,2,3"), [
    ["a", "b", "c"],
    ["1", "2", "3"],
  ]);
  assert.deepEqual(parseCsv("a,b\n1,2\n"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("parseCsv keeps empty fields, including trailing ones", () => {
  assert.deepEqual(parseCsv("2025-01-01,Good,,\n"), [["2025-01-01", "Good", "", ""]]);
});

test("parseCsv handles quotes, escaped quotes, commas and line breaks inside a field", () => {
  const text = 'date,note\n2025-01-01,"said ""hi"", then left"\n2025-01-02,"line one\nline two"\n';
  assert.deepEqual(parseCsv(text), [
    ["date", "note"],
    ["2025-01-01", 'said "hi", then left'],
    ["2025-01-02", "line one\nline two"],
  ]);
});

test("parseCsv accepts CRLF and CR line endings, a BOM, and skips blank lines", () => {
  assert.deepEqual(parseCsv("﻿a,b\r\n1,2\r\n\r\n3,4\r5,6"), [
    ["a", "b"],
    ["1", "2"],
    ["3", "4"],
    ["5", "6"],
  ]);
});

test("parseCsv keeps a row whose only field is an explicitly quoted empty string", () => {
  assert.deepEqual(parseCsv('a\n""\nb'), [["a"], [""], ["b"]]);
});

test("formatCsvField quotes only when needed", () => {
  assert.equal(formatCsvField("plain"), "plain");
  assert.equal(formatCsvField("a,b"), '"a,b"');
  assert.equal(formatCsvField('say "hi"'), '"say ""hi"""');
  assert.equal(formatCsvField("two\nlines"), '"two\nlines"');
  assert.equal(formatCsvField(" padded "), '" padded "');
  assert.equal(formatCsvField(""), "");
});

test("formatCsvRow and parseCsv round-trip awkward text", () => {
  const fields = ["2025-01-01", 'quote " comma , newline \n tab \t', "", " lead", "ünïcödé 🙂"];
  assert.deepEqual(parseCsv(formatCsvRow(fields)), [fields]);
});
