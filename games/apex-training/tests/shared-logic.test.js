import { test } from "node:test";
import assert from "node:assert/strict";

import { updateStreak, formatPercent, formatMs } from "../shared-logic.js";

test("updateStreak starts a new streak at 1 on first-ever play", () => {
  assert.equal(updateStreak(null, "2026-12-01", 0), 1);
});

test("updateStreak holds steady on a same-day replay", () => {
  assert.equal(updateStreak("2026-12-01", "2026-12-01", 4), 4);
});

test("updateStreak increments on the very next calendar day", () => {
  assert.equal(updateStreak("2026-12-01", "2026-12-02", 4), 5);
});

test("updateStreak resets to 1 after a missed day", () => {
  assert.equal(updateStreak("2026-12-01", "2026-12-05", 9), 1);
});

test("updateStreak rejects malformed date strings", () => {
  assert.throws(() => updateStreak("not-a-date", "2026-12-02", 1), RangeError);
});

test("updateStreak rejects a current date earlier than the previous one", () => {
  assert.throws(() => updateStreak("2026-12-05", "2026-12-01", 3), RangeError);
});

test("formatPercent renders a fraction as a rounded percentage, or a dash for null", () => {
  assert.equal(formatPercent(0.754), "75%");
  assert.equal(formatPercent(null), "—");
});

test("formatMs renders a rounded millisecond value, or a dash for null", () => {
  assert.equal(formatMs(312.6), "313ms");
  assert.equal(formatMs(null), "—");
});
