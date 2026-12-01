import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DIFFICULTY_ORDER,
  DIFFICULTY_PRESETS,
  getDifficultyPreset,
  pickTargetIndices,
  stepPosition,
  scoreSelection,
  scoreForRound,
  adjustSpeed,
  summarizeTrackerSession,
} from "../tracker-logic.js";

test("each difficulty tier is strictly harder than the one before it", () => {
  for (let i = 1; i < DIFFICULTY_ORDER.length; i++) {
    const prev = DIFFICULTY_PRESETS[DIFFICULTY_ORDER[i - 1]];
    const curr = DIFFICULTY_PRESETS[DIFFICULTY_ORDER[i]];

    assert.ok(curr.totalDots > prev.totalDots, `${DIFFICULTY_ORDER[i]} totalDots`);
    assert.ok(curr.targetCount > prev.targetCount, `${DIFFICULTY_ORDER[i]} targetCount`);
    assert.ok(curr.initialSpeedPxPerSec > prev.initialSpeedPxPerSec, `${DIFFICULTY_ORDER[i]} initial speed`);
    assert.ok(curr.highlightMs < prev.highlightMs, `${DIFFICULTY_ORDER[i]} highlight time`);
  }
});

test("getDifficultyPreset rejects an unknown difficulty key", () => {
  assert.throws(() => getDifficultyPreset("nightmare"), TypeError);
});

test("pickTargetIndices draws the requested count without duplicates", () => {
  const indices = pickTargetIndices(6, 3, [0, 0, 0]);
  assert.equal(indices.length, 3);
  assert.equal(new Set(indices).size, 3);
});

test("pickTargetIndices can select every dot when targetCount equals totalDots", () => {
  const indices = pickTargetIndices(3, 3, [0, 0, 0]);
  assert.deepEqual(indices, [0, 1, 2]);
});

test("pickTargetIndices rejects a targetCount larger than totalDots", () => {
  assert.throws(() => pickTargetIndices(3, 4, [0, 0, 0, 0]), RangeError);
});

test("pickTargetIndices rejects too few random values for the requested count", () => {
  assert.throws(() => pickTargetIndices(6, 3, [0, 0]), RangeError);
});

test("pickTargetIndices rejects an out-of-range random value", () => {
  assert.throws(() => pickTargetIndices(6, 1, [1]), RangeError);
});

test("stepPosition moves a dot in a straight line within bounds", () => {
  const result = stepPosition({ x: 10, y: 10 }, { vx: 5, vy: 0 }, 2, {
    minX: 0,
    maxX: 100,
    minY: 0,
    maxY: 100,
  });
  assert.deepEqual(result, { position: { x: 20, y: 10 }, velocity: { vx: 5, vy: 0 } });
});

test("stepPosition bounces off the right and bottom walls", () => {
  const result = stepPosition({ x: 95, y: 95 }, { vx: 10, vy: 10 }, 1, {
    minX: 0,
    maxX: 100,
    minY: 0,
    maxY: 100,
  });
  assert.equal(result.position.x, 95);
  assert.equal(result.velocity.vx, -10);
  assert.equal(result.position.y, 95);
  assert.equal(result.velocity.vy, -10);
});

test("stepPosition rejects a negative time step", () => {
  assert.throws(
    () => stepPosition({ x: 0, y: 0 }, { vx: 1, vy: 1 }, -1, { minX: 0, maxX: 10, minY: 0, maxY: 10 }),
    RangeError
  );
});

test("scoreSelection gives full credit for an exact match", () => {
  const result = scoreSelection([1, 3, 5], [1, 3, 5]);
  assert.equal(result.correctCount, 3);
  assert.equal(result.missedCount, 0);
  assert.equal(result.falsePositiveCount, 0);
  assert.equal(result.accuracy, 1);
  assert.equal(result.perfect, true);
});

test("scoreSelection gives partial credit for a partially-right guess", () => {
  const result = scoreSelection([1, 3, 5], [1, 2]);
  assert.equal(result.correctCount, 1);
  assert.equal(result.missedCount, 2);
  assert.equal(result.falsePositiveCount, 1);
  assert.equal(result.accuracy, 1 / 3);
  assert.equal(result.perfect, false);
});

test("scoreSelection handles an empty target set without dividing by zero", () => {
  const result = scoreSelection([], []);
  assert.equal(result.accuracy, null);
  assert.equal(result.perfect, true);
});

test("scoreSelection rejects a selection containing duplicates", () => {
  assert.throws(() => scoreSelection([1, 2], [1, 1]), RangeError);
});

test("scoreForRound rewards correct picks and penalizes misses/false positives differently", () => {
  assert.equal(scoreForRound({ correctCount: 3, missedCount: 0, falsePositiveCount: 0 }), 30);
  assert.equal(scoreForRound({ correctCount: 1, missedCount: 2, falsePositiveCount: 1 }), 10 - 10 - 8);
});

test("adjustSpeed increases speed after a perfect round, clamped to the max", () => {
  const config = { speedStepFraction: 0.1, minSpeedPxPerSec: 10, maxSpeedPxPerSec: 100 };
  assert.ok(Math.abs(adjustSpeed(50, true, config) - 55) < 1e-9);
  assert.equal(adjustSpeed(98, true, config), 100);
});

test("adjustSpeed decreases speed after an imperfect round, clamped to the min", () => {
  const config = { speedStepFraction: 0.1, minSpeedPxPerSec: 10, maxSpeedPxPerSec: 100 };
  assert.ok(Math.abs(adjustSpeed(50, false, config) - 45) < 1e-9);
  assert.equal(adjustSpeed(10.5, false, config), 10);
});

test("summarizeTrackerSession aggregates score, accuracy, and the reached speed", () => {
  const rounds = [
    { result: { correctCount: 3, missedCount: 0, falsePositiveCount: 0, accuracy: 1, perfect: true }, speedPxPerSec: 66 },
    { result: { correctCount: 1, missedCount: 2, falsePositiveCount: 1, accuracy: 1 / 3, perfect: false }, speedPxPerSec: 60 },
  ];
  const summary = summarizeTrackerSession(rounds);

  assert.equal(summary.score, 30 + (10 - 10 - 8));
  assert.equal(summary.averageAccuracy, (1 + 1 / 3) / 2);
  assert.equal(summary.finalSpeedPxPerSec, 60);
  assert.equal(summary.perfectRounds, 1);
});

test("summarizeTrackerSession handles an empty session without dividing by zero", () => {
  const summary = summarizeTrackerSession([]);
  assert.equal(summary.score, 0);
  assert.equal(summary.averageAccuracy, null);
  assert.equal(summary.finalSpeedPxPerSec, null);
  assert.equal(summary.perfectRounds, 0);
});
