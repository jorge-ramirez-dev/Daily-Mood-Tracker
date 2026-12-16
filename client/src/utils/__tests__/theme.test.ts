import test from "node:test";
import assert from "node:assert/strict";
import { oppositeTheme, parseStoredTheme, resolveTheme } from "../theme";

test("parseStoredTheme accepts only the two known themes", () => {
  assert.equal(parseStoredTheme("dark"), "dark");
  assert.equal(parseStoredTheme("light"), "light");
  assert.equal(parseStoredTheme(null), null);
  assert.equal(parseStoredTheme(""), null);
  assert.equal(parseStoredTheme("system"), null);
});

test("resolveTheme follows the system until the user has chosen", () => {
  assert.equal(resolveTheme(null, true), "dark");
  assert.equal(resolveTheme(null, false), "light");
});

test("resolveTheme lets an explicit choice beat the system setting", () => {
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("oppositeTheme flips between the two themes", () => {
  assert.equal(oppositeTheme("dark"), "light");
  assert.equal(oppositeTheme("light"), "dark");
});
