// Pure rules for the Reaction Grid drill — modeled on BlazePod/FitLight reaction-light
// training: a target lights up at a random grid position and must be tapped fast;
// occasional decoys must be left alone (the "correct choice under pressure" element
// F1 driver training research calls out, not just raw reflex).

export const ROUND_TYPES = Object.freeze({ TARGET: "target", DECOY: "decoy" });

export const DIFFICULTY_ORDER = Object.freeze(["easy", "medium", "hard", "expert"]);

export const DIFFICULTY_PRESETS = Object.freeze({
  easy: Object.freeze({
    label: "Easy",
    gridSize: 3,
    timeLimitMs: 900,
    decoyProbability: 0.15,
    roundGapMinMs: 600,
    roundGapMaxMs: 900,
  }),
  medium: Object.freeze({
    label: "Medium",
    gridSize: 3,
    timeLimitMs: 650,
    decoyProbability: 0.25,
    roundGapMinMs: 450,
    roundGapMaxMs: 700,
  }),
  hard: Object.freeze({
    label: "Hard",
    gridSize: 3,
    timeLimitMs: 480,
    decoyProbability: 0.35,
    roundGapMinMs: 350,
    roundGapMaxMs: 550,
  }),
  expert: Object.freeze({
    label: "Expert",
    gridSize: 4,
    timeLimitMs: 350,
    decoyProbability: 0.45,
    roundGapMinMs: 250,
    roundGapMaxMs: 400,
  }),
});

export function getDifficultyPreset(key) {
  const preset = DIFFICULTY_PRESETS[key];
  if (!preset) {
    throw new TypeError(`Unknown difficulty: ${key}`);
  }
  return preset;
}

export function pickCellIndex(gridSize, randomValue) {
  if (!Number.isInteger(gridSize) || gridSize <= 0) {
    throw new RangeError("gridSize must be a positive integer");
  }
  if (randomValue < 0 || randomValue >= 1) {
    throw new RangeError("randomValue must be in [0, 1)");
  }
  return Math.floor(randomValue * gridSize * gridSize);
}

export function pickRoundType(decoyProbability, randomValue) {
  if (randomValue < 0 || randomValue >= 1) {
    throw new RangeError("randomValue must be in [0, 1)");
  }
  return randomValue < decoyProbability ? ROUND_TYPES.DECOY : ROUND_TYPES.TARGET;
}

// clickedIndex is null when no click happened before the round's grace period ended.
export function judgeReactionRound(roundType, clickedIndex, targetIndex, reactionMs, timeLimitMs) {
  if (roundType === ROUND_TYPES.DECOY) {
    return clickedIndex === null ? "correct_withhold" : "false_alarm";
  }
  if (roundType === ROUND_TYPES.TARGET) {
    if (clickedIndex === null) return "lapse";
    if (clickedIndex !== targetIndex) return "wrong_cell";
    return reactionMs !== null && reactionMs <= timeLimitMs ? "hit" : "lapse";
  }
  throw new TypeError(`Unknown round type: ${roundType}`);
}

export function scoreForReactionOutcome(outcome) {
  switch (outcome) {
    case "hit":
      return 10;
    case "correct_withhold":
      return 5;
    case "lapse":
      return -5;
    case "wrong_cell":
      return -8;
    case "false_alarm":
      return -10;
    default:
      throw new TypeError(`Unknown outcome: ${outcome}`);
  }
}

// rounds: [{ outcome, reactionMs }], reactionMs only meaningful (non-null) on "hit" rounds.
export function summarizeReactionSession(rounds) {
  const counts = { hit: 0, lapse: 0, wrong_cell: 0, false_alarm: 0, correct_withhold: 0 };
  const hitReactionTimes = [];

  for (const round of rounds) {
    if (!(round.outcome in counts)) {
      throw new TypeError(`Unknown outcome: ${round.outcome}`);
    }
    counts[round.outcome] += 1;
    if (round.outcome === "hit") {
      hitReactionTimes.push(round.reactionMs);
    }
  }

  const targetTotal = counts.hit + counts.lapse + counts.wrong_cell;
  const decoyTotal = counts.false_alarm + counts.correct_withhold;
  const score = rounds.reduce((total, round) => total + scoreForReactionOutcome(round.outcome), 0);
  const averageReactionMs =
    hitReactionTimes.length === 0
      ? null
      : hitReactionTimes.reduce((sum, ms) => sum + ms, 0) / hitReactionTimes.length;

  return {
    score,
    counts,
    averageReactionMs,
    targetAccuracy: targetTotal === 0 ? null : counts.hit / targetTotal,
    inhibitionAccuracy: decoyTotal === 0 ? null : counts.correct_withhold / decoyTotal,
  };
}
