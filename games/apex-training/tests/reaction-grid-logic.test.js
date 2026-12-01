import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ROUND_TYPES,
  DIFFICULTY_ORDER,
  DIFFICULTY_PRESETS,
  getDifficultyPreset,
  pickCellIndex,
  pickRoundType,
  judgeReactionRound,
  scoreForReactionOutcome,
  summarizeReactionSession,
} from "../reaction-grid-logic.js";

test("each difficulty tier is strictly harder than the one before it", () => {
  for (let i = 1; i < DIFFICULTY_ORDER.length; i++) {
    const prev = DIFFICULTY_PRESETS[DIFFICULTY_ORDER[i - 1]];
    const curr = DIFFICULTY_PRESETS[DIFFICULTY_ORDER[i]];

    assert.ok(curr.timeLimitMs < prev.timeLimitMs, `${DIFFICULTY_ORDER[i]} time limit`);
    assert.ok(curr.decoyProbability > prev.decoyProbability, `${DIFFICULTY_ORDER[i]} decoy prob`);
    assert.ok(curr.roundGapMaxMs < prev.roundGapMaxMs, `${DIFFICULTY_ORDER[i]} round gap`);
  }
});

test("getDifficultyPreset returns the matching preset", () => {
  assert.equal(getDifficultyPreset("hard").label, "Hard");
});

test("getDifficultyPreset rejects an unknown difficulty key", () => {
  assert.throws(() => getDifficultyPreset("nightmare"), TypeError);
});

test("pickCellIndex maps [0, 1) evenly across the grid", () => {
  assert.equal(pickCellIndex(3, 0), 0);
  assert.equal(pickCellIndex(3, 0.999), 8);
  assert.equal(pickCellIndex(1, 0.5), 0);
});

test("pickCellIndex rejects an invalid grid size or random value", () => {
  assert.throws(() => pickCellIndex(0, 0.5), RangeError);
  assert.throws(() => pickCellIndex(3, 1), RangeError);
  assert.throws(() => pickCellIndex(3, -0.01), RangeError);
});

test("pickRoundType picks decoy below the threshold, target above it", () => {
  assert.equal(pickRoundType(0.2, 0), ROUND_TYPES.DECOY);
  assert.equal(pickRoundType(0.2, 0.19), ROUND_TYPES.DECOY);
  assert.equal(pickRoundType(0.2, 0.2), ROUND_TYPES.TARGET);
});

test("judgeReactionRound: target round hit within the time limit", () => {
  assert.equal(judgeReactionRound(ROUND_TYPES.TARGET, 4, 4, 300, 500), "hit");
});

test("judgeReactionRound: target round correct cell but too slow counts as a lapse", () => {
  assert.equal(judgeReactionRound(ROUND_TYPES.TARGET, 4, 4, 600, 500), "lapse");
});

test("judgeReactionRound: target round with no click is a lapse", () => {
  assert.equal(judgeReactionRound(ROUND_TYPES.TARGET, null, 4, null, 500), "lapse");
});

test("judgeReactionRound: target round clicking the wrong cell", () => {
  assert.equal(judgeReactionRound(ROUND_TYPES.TARGET, 2, 4, 300, 500), "wrong_cell");
});

test("judgeReactionRound: decoy round left alone is a correct withhold", () => {
  assert.equal(judgeReactionRound(ROUND_TYPES.DECOY, null, 4, null, 500), "correct_withhold");
});

test("judgeReactionRound: decoy round clicked at all is a false alarm", () => {
  assert.equal(judgeReactionRound(ROUND_TYPES.DECOY, 4, 4, 200, 500), "false_alarm");
  assert.equal(judgeReactionRound(ROUND_TYPES.DECOY, 1, 4, 200, 500), "false_alarm");
});

test("judgeReactionRound rejects an unknown round type", () => {
  assert.throws(() => judgeReactionRound("bogus", null, 4, null, 500), TypeError);
});

test("scoreForReactionOutcome rewards and penalizes each outcome distinctly", () => {
  assert.equal(scoreForReactionOutcome("hit"), 10);
  assert.equal(scoreForReactionOutcome("correct_withhold"), 5);
  assert.equal(scoreForReactionOutcome("lapse"), -5);
  assert.equal(scoreForReactionOutcome("wrong_cell"), -8);
  assert.equal(scoreForReactionOutcome("false_alarm"), -10);
});

test("scoreForReactionOutcome rejects an unknown outcome", () => {
  assert.throws(() => scoreForReactionOutcome("bogus"), TypeError);
});

test("summarizeReactionSession aggregates counts, score, and average reaction time", () => {
  const rounds = [
    { outcome: "hit", reactionMs: 300 },
    { outcome: "hit", reactionMs: 500 },
    { outcome: "lapse", reactionMs: null },
    { outcome: "wrong_cell", reactionMs: null },
    { outcome: "correct_withhold", reactionMs: null },
    { outcome: "false_alarm", reactionMs: null },
  ];
  const summary = summarizeReactionSession(rounds);

  assert.deepEqual(summary.counts, {
    hit: 2,
    lapse: 1,
    wrong_cell: 1,
    false_alarm: 1,
    correct_withhold: 1,
  });
  assert.equal(summary.score, 10 + 10 - 5 - 8 + 5 - 10);
  assert.equal(summary.averageReactionMs, 400);
  assert.equal(summary.targetAccuracy, 2 / 4);
  assert.equal(summary.inhibitionAccuracy, 1 / 2);
});

test("summarizeReactionSession handles an empty session without dividing by zero", () => {
  const summary = summarizeReactionSession([]);
  assert.equal(summary.score, 0);
  assert.equal(summary.averageReactionMs, null);
  assert.equal(summary.targetAccuracy, null);
  assert.equal(summary.inhibitionAccuracy, null);
});

test("summarizeReactionSession rejects an unrecognized outcome", () => {
  assert.throws(() => summarizeReactionSession([{ outcome: "nonsense", reactionMs: null }]), TypeError);
});
