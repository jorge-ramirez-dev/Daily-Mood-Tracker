import test from "node:test";
import assert from "node:assert/strict";
import { moonElongation, moonLitPath, moonPhaseForDay } from "../moonPhase";

// Distance between two angles, in degrees.
const apart = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

// Published moments of exact phases (UTC). 12° is about one day of motion, so
// 1.5° is roughly three hours.
const KNOWN: [string, number][] = [
  ["2000-01-06T18:14:00Z", 0], // new moon
  ["2000-01-21T04:40:00Z", 180], // full moon (total lunar eclipse)
  ["2017-08-21T18:30:00Z", 0], // new moon (total solar eclipse)
  ["2024-04-08T18:21:00Z", 0], // new moon (total solar eclipse)
  ["2024-09-18T02:34:00Z", 180], // full moon (partial lunar eclipse)
  ["2025-03-14T06:55:00Z", 180], // full moon (total lunar eclipse)
];

test("moonElongation matches published new and full moons", () => {
  for (const [moment, angle] of KNOWN) {
    const elongation = moonElongation(new Date(moment));
    assert.ok(apart(elongation, angle) < 1.5, `${moment}: ${elongation.toFixed(2)} vs ${angle}`);
  }
});

test("a lunar month runs through the eight phases in order, each main phase on one day", () => {
  const names: string[] = [];
  for (let day = 0; day < 29; day += 1) names.push(moonPhaseForDay(new Date(2026, 11, 1 + day)).name);
  const order = names.filter((name, index) => name !== names[index - 1]);
  const cycle = [
    "New moon",
    "Waxing crescent",
    "First quarter",
    "Waxing gibbous",
    "Full moon",
    "Waning gibbous",
    "Last quarter",
    "Waning crescent",
  ];
  const startAt = cycle.indexOf(order[0]);
  order.forEach((name, index) => assert.equal(name, cycle[(startAt + index) % 8], order.join(" > ")));
  for (const main of ["New moon", "First quarter", "Full moon", "Last quarter"]) {
    assert.equal(names.filter((name) => name === main).length, 1, `${main}: ${names.join(", ")}`);
  }
});

test("illumination and waxing follow the phase", () => {
  const days = Array.from({ length: 60 }, (_, index) => moonPhaseForDay(new Date(2026, 0, 1 + index)));
  for (const phase of days) {
    assert.ok(phase.illumination >= 0 && phase.illumination <= 1);
    if (phase.name === "Full moon") assert.ok(phase.illumination > 0.97, String(phase.illumination));
    if (phase.name === "New moon") assert.ok(phase.illumination < 0.03, String(phase.illumination));
    if (phase.name.startsWith("Waxing")) assert.equal(phase.waxing, true);
    if (phase.name.startsWith("Waning")) assert.equal(phase.waxing, false);
    if (phase.name.endsWith("crescent")) assert.ok(phase.illumination < 0.5);
    if (phase.name.endsWith("gibbous")) assert.ok(phase.illumination > 0.5);
    if (phase.name.endsWith("quarter")) assert.ok(Math.abs(phase.illumination - 0.5) < 0.12, String(phase.illumination));
  }
});

test("the time of day passed in does not change the day's phase", () => {
  assert.deepEqual(moonPhaseForDay(new Date(2026, 11, 16, 0, 1)), moonPhaseForDay(new Date(2026, 11, 16, 23, 59)));
});

test("moonLitPath: nothing for a new moon, a full disc for a full moon", () => {
  assert.equal(moonLitPath(0, true, 8, 6), "");
  assert.equal(moonLitPath(0.01, false, 8, 6), "");
  assert.equal(moonLitPath(1, true, 8, 6), "M8,2A6,6 0 1 1 8,14A6,6 0 1 1 8,2Z");
});

test("moonLitPath: lit side and bulge of the shadow edge", () => {
  // Waxing: lit limb on the right (sweep 1). Waning: on the left (sweep 0).
  assert.equal(moonLitPath(0.25, true, 8, 6), "M8,2A6,6 0 0 1 8,14A3.000,6 0 0 0 8,2Z");
  assert.equal(moonLitPath(0.75, true, 8, 6), "M8,2A6,6 0 0 1 8,14A3.000,6 0 0 1 8,2Z");
  assert.equal(moonLitPath(0.25, false, 8, 6), "M8,2A6,6 0 0 0 8,14A3.000,6 0 0 1 8,2Z");
  assert.equal(moonLitPath(0.75, false, 8, 6), "M8,2A6,6 0 0 0 8,14A3.000,6 0 0 0 8,2Z");
  // A quarter is a straight edge.
  assert.match(moonLitPath(0.5, true, 8, 6), /A0\.000,6 /);
});
