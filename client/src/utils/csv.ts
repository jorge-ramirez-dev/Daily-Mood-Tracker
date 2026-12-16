// Minimal RFC 4180 CSV reader/writer. Notes are free text and can contain
// commas, quotes and line breaks, so naive split(",") is not an option.

const BOM = "﻿";

export const stripBom = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);

// Parses CSV text into rows of fields. Handles quoted fields, doubled quotes
// ("") inside them, line breaks inside quotes, and LF / CRLF / CR row endings.
// Blank lines are dropped.
export const parseCsv = (input: string): string[][] => {
  const text = stripBom(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldWasQuoted = false;

  const endField = () => {
    row.push(field);
    field = "";
    fieldWasQuoted = false;
  };
  const endRow = () => {
    const hadContent = row.length > 0 || field !== "" || fieldWasQuoted;
    endField();
    if (hadContent) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field === "") {
      inQuotes = true;
      fieldWasQuoted = true;
    } else if (char === ",") {
      endField();
    } else if (char === "\n") {
      endRow();
    } else if (char === "\r") {
      if (text[i + 1] === "\n") i += 1;
      endRow();
    } else {
      field += char;
    }
  }

  // Final row when the text does not end with a line break.
  if (row.length > 0 || field !== "" || fieldWasQuoted) endRow();

  return rows;
};

const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

export const formatCsvField = (value: string): string =>
  NEEDS_QUOTES.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

export const formatCsvRow = (fields: readonly string[]): string => fields.map(formatCsvField).join(",");
