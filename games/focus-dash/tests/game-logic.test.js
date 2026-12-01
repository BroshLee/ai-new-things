import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ORB_TYPES,
  DIFFICULTY_ORDER,
  DIFFICULTY_PRESETS,
  getDifficultyPreset,
  computeSpeed,
  computeNoGoProbability,
  pickOrbType,
  judgeOutcome,
  scoreForOutcome,
  summarizeSession,
  updateStreak,
} from "../game-logic.js";

test("each difficulty tier is strictly harder than the one before it", () => {
  for (let i = 1; i < DIFFICULTY_ORDER.length; i++) {
    const prev = DIFFICULTY_PRESETS[DIFFICULTY_ORDER[i - 1]];
    const curr = DIFFICULTY_PRESETS[DIFFICULTY_ORDER[i]];

    assert.ok(curr.baseSpeedPxPerSec > prev.baseSpeedPxPerSec, `${DIFFICULTY_ORDER[i]} base speed`);
    assert.ok(curr.maxSpeedPxPerSec > prev.maxSpeedPxPerSec, `${DIFFICULTY_ORDER[i]} max speed`);
    assert.ok(curr.baseNoGoProbability > prev.baseNoGoProbability, `${DIFFICULTY_ORDER[i]} base no-go prob`);
    assert.ok(curr.maxNoGoProbability > prev.maxNoGoProbability, `${DIFFICULTY_ORDER[i]} max no-go prob`);
    assert.ok(curr.spawnGapMaxMs < prev.spawnGapMaxMs, `${DIFFICULTY_ORDER[i]} spawn gap`);
  }
});

test("getDifficultyPreset returns the matching preset", () => {
  assert.equal(getDifficultyPreset("hard").label, "Hard");
});

test("getDifficultyPreset rejects an unknown difficulty key", () => {
  assert.throws(() => getDifficultyPreset("nightmare"), TypeError);
});

test("computeSpeed ramps linearly from base to max over the ramp duration", () => {
  assert.equal(computeSpeed(0, 100, 300, 10_000), 100);
  assert.equal(computeSpeed(5_000, 100, 300, 10_000), 200);
  assert.equal(computeSpeed(10_000, 100, 300, 10_000), 300);
});

test("computeSpeed clamps past the ramp duration instead of overshooting", () => {
  assert.equal(computeSpeed(999_999, 100, 300, 10_000), 300);
});

test("computeSpeed treats a zero/negative ramp duration as already at max", () => {
  assert.equal(computeSpeed(0, 100, 300, 0), 300);
  assert.equal(computeSpeed(0, 100, 300, -5), 300);
});

test("computeNoGoProbability ramps the same way as computeSpeed", () => {
  const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9);
  closeTo(computeNoGoProbability(0, 0.1, 0.5, 10_000), 0.1);
  closeTo(computeNoGoProbability(5_000, 0.1, 0.5, 10_000), 0.3);
  closeTo(computeNoGoProbability(10_000, 0.1, 0.5, 10_000), 0.5);
});

test("pickOrbType picks no-go below the threshold and go above it", () => {
  assert.equal(pickOrbType(0.3, 0), ORB_TYPES.NO_GO);
  assert.equal(pickOrbType(0.3, 0.29), ORB_TYPES.NO_GO);
  assert.equal(pickOrbType(0.3, 0.3), ORB_TYPES.GO);
  assert.equal(pickOrbType(0.3, 0.999), ORB_TYPES.GO);
});

test("pickOrbType rejects a random value outside [0, 1)", () => {
  assert.throws(() => pickOrbType(0.3, 1), RangeError);
  assert.throws(() => pickOrbType(0.3, -0.01), RangeError);
});

test("judgeOutcome covers all four go/no-go x pressed/not-pressed combinations", () => {
  assert.equal(judgeOutcome(ORB_TYPES.GO, true), "hit");
  assert.equal(judgeOutcome(ORB_TYPES.GO, false), "lapse");
  assert.equal(judgeOutcome(ORB_TYPES.NO_GO, true), "false_alarm");
  assert.equal(judgeOutcome(ORB_TYPES.NO_GO, false), "correct_withhold");
});

test("judgeOutcome rejects an unknown orb type", () => {
  assert.throws(() => judgeOutcome("maybe", true), TypeError);
});

test("scoreForOutcome rewards correct responses and penalizes errors", () => {
  assert.equal(scoreForOutcome("hit"), 10);
  assert.equal(scoreForOutcome("correct_withhold"), 5);
  assert.equal(scoreForOutcome("lapse"), -5);
  assert.equal(scoreForOutcome("false_alarm"), -10);
});

test("scoreForOutcome rejects an unknown outcome", () => {
  assert.throws(() => scoreForOutcome("bogus"), TypeError);
});

test("summarizeSession aggregates counts, score, and both accuracy rates", () => {
  const outcomes = ["hit", "hit", "lapse", "correct_withhold", "false_alarm"];
  const summary = summarizeSession(outcomes);

  assert.deepEqual(summary.counts, {
    hit: 2,
    lapse: 1,
    false_alarm: 1,
    correct_withhold: 1,
  });
  assert.equal(summary.score, 10 + 10 - 5 + 5 - 10);
  assert.equal(summary.goAccuracy, 2 / 3);
  assert.equal(summary.inhibitionAccuracy, 1 / 2);
});

test("summarizeSession reports null accuracy for a category with no attempts", () => {
  const summary = summarizeSession(["hit", "hit"]);
  assert.equal(summary.goAccuracy, 1);
  assert.equal(summary.inhibitionAccuracy, null);
});

test("summarizeSession handles an empty session without dividing by zero", () => {
  const summary = summarizeSession([]);
  assert.equal(summary.score, 0);
  assert.equal(summary.goAccuracy, null);
  assert.equal(summary.inhibitionAccuracy, null);
});

test("summarizeSession rejects an unrecognized outcome", () => {
  assert.throws(() => summarizeSession(["hit", "nonsense"]), TypeError);
});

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
  assert.throws(() => updateStreak("2026-12-01", "also-not-a-date", 1), RangeError);
});

test("updateStreak rejects a current date earlier than the previous one", () => {
  assert.throws(() => updateStreak("2026-12-05", "2026-12-01", 3), RangeError);
});
