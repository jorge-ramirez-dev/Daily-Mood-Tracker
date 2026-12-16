import test from "node:test";
import assert from "node:assert/strict";
import { parseInline, parseMarkdown, type TBlock, type TInline } from "../markdown";

const text = (value: string): TInline => ({ type: "text", text: value });

// Flattens inline nodes back to their visible text.
const plain = (nodes: TInline[]): string =>
  nodes.map((node) => ("children" in node ? plain(node.children) : node.type === "br" ? "\n" : node.text)).join("");

test("inline: bold, italic, strikethrough and code", () => {
  assert.deepEqual(parseInline("a **b** c"), [text("a "), { type: "strong", children: [text("b")] }, text(" c")]);
  assert.deepEqual(parseInline("*i* and _j_"), [
    { type: "em", children: [text("i")] },
    text(" and "),
    { type: "em", children: [text("j")] },
  ]);
  assert.deepEqual(parseInline("~~gone~~"), [{ type: "del", children: [text("gone")] }]);
  assert.deepEqual(parseInline("use `a*b*c` here"), [text("use "), { type: "code", text: "a*b*c" }, text(" here")]);
});

test("inline: nesting", () => {
  assert.deepEqual(parseInline("***both***"), [
    { type: "strong", children: [{ type: "em", children: [text("both")] }] },
  ]);
  assert.deepEqual(parseInline("*a **b** c*"), [
    { type: "em", children: [text("a "), { type: "strong", children: [text("b")] }, text(" c")] },
  ]);
  assert.deepEqual(parseInline("**Average Mood Score:** **0.85** (31 days)"), [
    { type: "strong", children: [text("Average Mood Score:")] },
    text(" "),
    { type: "strong", children: [text("0.85")] },
    text(" (31 days)"),
  ]);
});

test("inline: things that are not formatting stay as typed", () => {
  for (const source of ["2 * 3 * 4", "snake_case_name", "a ** b", "**unfinished", "price is 5*", "`open code"]) {
    assert.equal(plain(parseInline(source)), source);
    assert.ok(parseInline(source).every((node) => node.type === "text"), source);
  }
  assert.deepEqual(parseInline("\\*not italic\\*"), [text("*not italic*")]);
});

test("inline: links are kept only for safe addresses", () => {
  assert.deepEqual(parseInline("[site](https://example.com/a)"), [
    { type: "link", href: "https://example.com/a", children: [text("site")] },
  ]);
  assert.deepEqual(parseInline("see https://example.com/x."), [
    text("see "),
    { type: "link", href: "https://example.com/x", children: [text("https://example.com/x")] },
    text("."),
  ]);
  for (const href of ["javascript:alert(1)", "data:text/html,x", "JaVaScRiPt:alert(1)", "//evil.example", "vbscript:x"]) {
    const nodes = parseInline(`[click](${href})`);
    assert.ok(!JSON.stringify(nodes).includes('"link"'), href);
    assert.equal(plain(nodes), "click");
  }
});

test("inline: HTML in a reply is plain text", () => {
  const source = '<img src=x onerror="alert(1)"> <script>alert(2)</script>';
  assert.deepEqual(parseInline(source), [text(source)]);
});

test("blocks: headings, paragraphs and rules", () => {
  const blocks = parseMarkdown("# One\n\nFirst line\nsecond line\n\n---\n\n### 1. Mood & Vibe");
  assert.deepEqual(
    blocks.map((block) => block.type),
    ["heading", "paragraph", "hr", "heading"]
  );
  assert.deepEqual(blocks[0], { type: "heading", level: 1, children: [text("One")] });
  assert.deepEqual(blocks[1], { type: "paragraph", children: [text("First line"), { type: "br" }, text("second line")] });
  assert.equal((blocks[3] as Extract<TBlock, { type: "heading" }>).level, 3);
  assert.deepEqual(parseMarkdown("#hashtag"), [{ type: "paragraph", children: [text("#hashtag")] }]);
});

test("blocks: nested bullet list, as chat models write it", () => {
  const source = [
    "* **October 2025:** ",
    "  * **Average Mood Score:** **0.85** (31 days).",
    "  * **Vibe:** Settled.",
    "* **October 2026:** ",
    "  * Identical average!",
  ].join("\n");
  const [list, ...others] = parseMarkdown(source);
  assert.equal(others.length, 0);
  assert.ok(list.type === "list" && !list.ordered);
  assert.equal(list.items.length, 2);
  const [title, nested] = list.items[0];
  assert.ok(title.type === "paragraph" && plain(title.children) === "October 2025:");
  assert.ok(nested.type === "list" && nested.items.length === 2);
  assert.ok(list.items[1][1].type === "list" && list.items[1][1].items.length === 1);
});

test("blocks: ordered lists keep their start, and blank lines between items", () => {
  const [list, after] = parseMarkdown("3. three\n4. four\n\n5. five\n\nDone.");
  assert.ok(list.type === "list" && list.ordered && list.start === 3 && list.items.length === 3);
  assert.equal(after.type, "paragraph");

  const mixed = parseMarkdown("- a\n- b\n1. one");
  assert.deepEqual(
    mixed.map((block) => block.type === "list" && block.ordered),
    [false, true]
  );
});

test("blocks: a list item can hold several paragraphs", () => {
  const [list] = parseMarkdown("1. first\n\n   more about first\n2. second");
  assert.ok(list.type === "list" && list.items.length === 2);
  assert.deepEqual(
    list.items[0].map((block) => block.type),
    ["paragraph", "paragraph"]
  );
});

test("blocks: code fences keep their text untouched, closed or not", () => {
  assert.deepEqual(parseMarkdown("```js\nconst a = **1**;\n# not heading\n```\nafter"), [
    { type: "code", lang: "js", text: "const a = **1**;\n# not heading" },
    { type: "paragraph", children: [text("after")] },
  ]);
  assert.deepEqual(parseMarkdown("```\nstill streaming"), [{ type: "code", lang: "", text: "still streaming" }]);
});

test("blocks: quotes and tables", () => {
  const [quote] = parseMarkdown("> **Note**\n> second");
  assert.ok(quote.type === "quote" && quote.blocks[0].type === "paragraph");

  const [table, after] = parseMarkdown("| Month | Avg |\n|:--|--:|\n| Oct 2025 | **0.85** |\n| Oct 2026 | 0.85 |\n\nend");
  assert.ok(table.type === "table");
  assert.deepEqual(table.align, ["left", "right"]);
  assert.deepEqual(table.head.map(plain), ["Month", "Avg"]);
  assert.deepEqual(
    table.rows.map((row) => row.map(plain)),
    [
      ["Oct 2025", "0.85"],
      ["Oct 2026", "0.85"],
    ]
  );
  assert.equal(after.type, "paragraph");
  // A sentence with a pipe is not a table.
  assert.equal(parseMarkdown("a | b\nnext")[0].type, "paragraph");
});

test("blocks: bold at the start of a line is not a bullet, and rules are not lists", () => {
  assert.equal(parseMarkdown("**Summary** of things")[0].type, "paragraph");
  assert.deepEqual(
    parseMarkdown("* * *\n- - -\n___").map((block) => block.type),
    ["hr", "hr", "hr"]
  );
});

test("blocks: every prefix of a reply parses (streaming) and loses no words", () => {
  const reply =
    "Comparing **October 2025** to **October 2026**.\n\n---\n\n### 1. Mood\n* **2025:** \n  * **Score:** **0.85** (`n=31`)\n  * [link](https://example.com)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ncode\n```\n> quote";
  for (let length = 0; length <= reply.length; length += 1) {
    assert.doesNotThrow(() => parseMarkdown(reply.slice(0, length)), `prefix ${length}`);
  }
  const words = JSON.stringify(parseMarkdown(reply));
  for (const word of ["Comparing", "October 2025", "Mood", "Score:", "0.85", "n=31", "link", "code", "quote"]) {
    assert.ok(words.includes(word), word);
  }
});
