// A small Markdown reader for AI replies. It turns text into a tree that
// components/Markdown.tsx draws with React elements, so nothing in a reply is
// ever inserted as HTML. Covers what chat models write: headings, bold,
// italic, strikethrough, code, links, lists (nested), quotes, rules, tables.
// Anything it does not recognise, such as a half-written "**bold" while the
// reply is still streaming, stays as plain text.

export type TInline =
  | { type: "text"; text: string }
  | { type: "strong" | "em" | "del"; children: TInline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: TInline[] }
  | { type: "br" };

export type TAlign = "left" | "center" | "right" | null;

export type TBlock =
  | { type: "heading"; level: number; children: TInline[] }
  | { type: "paragraph"; children: TInline[] }
  | { type: "list"; ordered: boolean; start: number; items: TBlock[][] }
  | { type: "code"; text: string; lang: string }
  | { type: "quote"; blocks: TBlock[] }
  | { type: "table"; align: TAlign[]; head: TInline[][]; rows: TInline[][][] }
  | { type: "hr" };

// ── Inline ─────────────────────────────────────────────────────────────────

const SAFE_HREF = /^(https?:\/\/|mailto:)/i;
const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|~>]/;
const isWordChar = (char: string | undefined): boolean => !!char && /[\p{L}\p{N}]/u.test(char);
const isSpace = (char: string | undefined): boolean => !char || /\s/.test(char);

const pushText = (out: TInline[], text: string): void => {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === "text") last.text += text;
  else out.push({ type: "text", text });
};

// Index of the closing `marker` for an opener whose content starts at `from`,
// or -1. The content must not be empty or end in a space.
const findCloser = (source: string, marker: string, from: number): number => {
  let index = from;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === "`") {
      const end = source.indexOf("`", index + 1);
      index = end === -1 ? index + 1 : end + 1;
      continue;
    }
    if (source.startsWith(marker, index)) {
      const single = marker.length === 1;
      // A lone "*" is not closed by the "**" of bold inside it: skip that pair.
      if (single && source[index + 1] === marker) {
        const inner = source.indexOf(marker + marker, index + 2);
        index = inner === -1 ? index + 2 : inner + 2;
        continue;
      }
      // "***both***": bold closes on the last two of the three.
      let at = index;
      if (!single && marker !== "~~" && source[index + 2] === marker[0]) at += 1;
      if (at > from && !isSpace(source[at - 1])) {
        if (marker[0] !== "_" || !isWordChar(source[at + marker.length])) return at;
      }
      index = at + marker.length;
      continue;
    }
    index += 1;
  }
  return -1;
};

const EMPHASIS: { marker: string; type: "strong" | "em" | "del" }[] = [
  { marker: "**", type: "strong" },
  { marker: "__", type: "strong" },
  { marker: "~~", type: "del" },
  { marker: "*", type: "em" },
  { marker: "_", type: "em" },
];

export const parseInline = (source: string): TInline[] => {
  const out: TInline[] = [];
  let index = 0;

  while (index < source.length) {
    const char = source[index];

    if (char === "\\" && ESCAPABLE.test(source[index + 1] ?? "")) {
      pushText(out, source[index + 1]);
      index += 2;
      continue;
    }

    if (char === "\n") {
      out.push({ type: "br" });
      index += 1;
      continue;
    }

    if (char === "`") {
      const run = /^`+/.exec(source.slice(index))![0];
      const end = source.indexOf(run, index + run.length);
      if (end !== -1) {
        out.push({ type: "code", text: source.slice(index + run.length, end).trim() });
        index = end + run.length;
        continue;
      }
    }

    if (char === "[") {
      const link = /^\[((?:[^\]\\]|\\.)+)\]\(\s*<?((?:[^()\s<>]|\([^()\s]*\))+)>?(?:\s+"[^"]*")?\s*\)/.exec(source.slice(index));
      if (link) {
        const children = parseInline(link[1]);
        if (SAFE_HREF.test(link[2])) out.push({ type: "link", href: link[2], children });
        else out.push(...children);
        index += link[0].length;
        continue;
      }
    }

    if (char === "h" && !isWordChar(source[index - 1])) {
      const url = /^https?:\/\/[^\s<>]+/.exec(source.slice(index));
      if (url) {
        const href = url[0].replace(/[.,;:!?)\]'"*_]+$/, "");
        out.push({ type: "link", href, children: [{ type: "text", text: href }] });
        index += href.length;
        continue;
      }
    }

    const emphasis = EMPHASIS.find(({ marker }) => source.startsWith(marker, index));
    if (emphasis) {
      const { marker, type } = emphasis;
      const from = index + marker.length;
      const opens = !isSpace(source[from]) && (marker[0] !== "_" || !isWordChar(source[index - 1]));
      const end = opens ? findCloser(source, marker, from) : -1;
      if (end !== -1) {
        out.push({ type, children: parseInline(source.slice(from, end)) });
        index = end + marker.length;
        continue;
      }
      pushText(out, marker);
      index += marker.length;
      continue;
    }

    pushText(out, char);
    index += 1;
  }

  return out;
};

// ── Blocks ─────────────────────────────────────────────────────────────────

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?/;
const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(.*)$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const indentOf = (line: string): number => /^\s*/.exec(line)![0].length;
const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === "";

const splitRow = (line: string): string[] => {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
};

const isTableStart = (lines: string[], index: number): boolean =>
  lines[index].includes("|") &&
  lines[index + 1] !== undefined &&
  lines[index + 1].includes("-") &&
  (lines[index + 1].includes("|") || lines[index].trim().startsWith("|")) &&
  TABLE_DIVIDER.test(lines[index + 1]) &&
  splitRow(lines[index]).length === splitRow(lines[index + 1]).length;

const startsBlock = (lines: string[], index: number): boolean => {
  const line = lines[index];
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    QUOTE.test(line) ||
    LIST_ITEM.test(line) ||
    isTableStart(lines, index)
  );
};

const parseLines = (lines: string[]): TBlock[] => {
  const blocks: TBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (isBlank(line)) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      index += 1;
      // An unclosed fence (still streaming) runs to the end.
      while (index < lines.length && !new RegExp(`^\\s{0,3}${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[index])) {
        body.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ type: "code", text: body.join("\n"), lang: fence[2] });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, children: parseInline(heading[2]) });
      index += 1;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ type: "hr" });
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        body.push(lines[index].replace(QUOTE, ""));
        index += 1;
      }
      blocks.push({ type: "quote", blocks: parseLines(body) });
      continue;
    }

    const first = LIST_ITEM.exec(line);
    if (first) {
      const ordered = /\d/.test(first[2]);
      const markerIndent = first[1].length;
      const items: TBlock[][] = [];

      while (index < lines.length) {
        const item = LIST_ITEM.exec(lines[index]);
        if (!item || item[1].length !== markerIndent || /\d/.test(item[2]) !== ordered || RULE.test(lines[index])) break;

        const contentIndent = markerIndent + item[2].length + item[3].length;
        const body = [item[4]];
        index += 1;
        while (index < lines.length) {
          const next = lines[index];
          if (isBlank(next)) {
            // A blank line stays in the item only if indented text follows.
            let after = index + 1;
            while (after < lines.length && isBlank(lines[after])) after += 1;
            if (after >= lines.length || indentOf(lines[after]) <= markerIndent) break;
            body.push("");
            index += 1;
            continue;
          }
          if (indentOf(next) <= markerIndent) break;
          body.push(next.slice(Math.min(indentOf(next), contentIndent)));
          index += 1;
        }
        items.push(parseLines(body));

        // Blank lines between items of the same list do not end it.
        let after = index;
        while (after < lines.length && isBlank(lines[after])) after += 1;
        const nextItem = after < lines.length ? LIST_ITEM.exec(lines[after]) : null;
        if (after > index && nextItem && nextItem[1].length === markerIndent && /\d/.test(nextItem[2]) === ordered) {
          index = after;
        }
      }

      blocks.push({ type: "list", ordered, start: ordered ? parseInt(first[2], 10) : 1, items });
      continue;
    }

    if (isTableStart(lines, index)) {
      const head = splitRow(line).map(parseInline);
      const align = splitRow(lines[index + 1]).map((cell): TAlign => {
        const left = cell.startsWith(":");
        const right = cell.endsWith(":");
        return left && right ? "center" : right ? "right" : left ? "left" : null;
      });
      index += 2;
      const rows: TInline[][][] = [];
      while (index < lines.length && !isBlank(lines[index]) && lines[index].includes("|")) {
        const cells = splitRow(lines[index]);
        rows.push(head.map((_, column) => parseInline(cells[column] ?? "")));
        index += 1;
      }
      blocks.push({ type: "table", align, head, rows });
      continue;
    }

    const body = [line.trim()];
    index += 1;
    while (index < lines.length && !isBlank(lines[index]) && !startsBlock(lines, index)) {
      body.push(lines[index].trim());
      index += 1;
    }
    blocks.push({ type: "paragraph", children: parseInline(body.join("\n")) });
  }

  return blocks;
};

export const parseMarkdown = (source: string): TBlock[] =>
  parseLines(source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"));
