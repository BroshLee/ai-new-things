// Pure rules for the Tracker drill — modeled on NeuroTracker, the 3D multiple-object-tracking
// tool actually used by F1/NASCAR/MotoGP drivers: a subset of identical dots are briefly
// highlighted as targets, then all dots move identically and the player must keep tracking
// the targets mentally (no input during motion) and identify them once motion stops.
// The real tool scales difficulty with an adaptive staircase (speed up on success, down on
// failure) rather than fixed tiers — reproduced here in adjustSpeed.

export const DIFFICULTY_ORDER = Object.freeze(["easy", "medium", "hard", "expert"]);

export const DIFFICULTY_PRESETS = Object.freeze({
  easy: Object.freeze({
    label: "Easy",
    totalDots: 6,
    targetCount: 2,
    initialSpeedPxPerSec: 40,
    minSpeedPxPerSec: 20,
    maxSpeedPxPerSec: 160,
    speedStepFraction: 0.12,
    highlightMs: 3000,
    trackDurationMs: 5000,
    roundsPerSession: 8,
  }),
  medium: Object.freeze({
    label: "Medium",
    totalDots: 8,
    targetCount: 3,
    initialSpeedPxPerSec: 60,
    minSpeedPxPerSec: 30,
    maxSpeedPxPerSec: 240,
    speedStepFraction: 0.12,
    highlightMs: 2500,
    trackDurationMs: 6000,
    roundsPerSession: 8,
  }),
  hard: Object.freeze({
    label: "Hard",
    totalDots: 10,
    targetCount: 4,
    initialSpeedPxPerSec: 80,
    minSpeedPxPerSec: 40,
    maxSpeedPxPerSec: 320,
    speedStepFraction: 0.14,
    highlightMs: 2000,
    trackDurationMs: 7000,
    roundsPerSession: 8,
  }),
  expert: Object.freeze({
    label: "Expert",
    totalDots: 12,
    targetCount: 5,
    initialSpeedPxPerSec: 100,
    minSpeedPxPerSec: 50,
    maxSpeedPxPerSec: 400,
    speedStepFraction: 0.16,
    highlightMs: 1500,
    trackDurationMs: 8000,
    roundsPerSession: 8,
  }),
});

export function getDifficultyPreset(key) {
  const preset = DIFFICULTY_PRESETS[key];
  if (!preset) {
    throw new TypeError(`Unknown difficulty: ${key}`);
  }
  return preset;
}

// Fisher-Yates-style pick without replacement, driven by caller-supplied random values so
// the selection is deterministic and testable (one randomValue consumed per draw).
export function pickTargetIndices(totalDots, targetCount, randomValues) {
  if (!Number.isInteger(totalDots) || totalDots <= 0) {
    throw new RangeError("totalDots must be a positive integer");
  }
  if (!Number.isInteger(targetCount) || targetCount < 0 || targetCount > totalDots) {
    throw new RangeError("targetCount must be between 0 and totalDots");
  }
  if (randomValues.length < targetCount) {
    throw new RangeError("not enough randomValues for the requested targetCount");
  }

  const pool = Array.from({ length: totalDots }, (_, i) => i);
  const picked = [];
  for (let i = 0; i < targetCount; i++) {
    const r = randomValues[i];
    if (r < 0 || r >= 1) {
      throw new RangeError("randomValues must each be in [0, 1)");
    }
    const index = Math.floor(r * pool.length);
    picked.push(pool.splice(index, 1)[0]);
  }
  return picked.sort((a, b) => a - b);
}

export function stepPosition(position, velocity, dtSeconds, bounds) {
  if (dtSeconds < 0) {
    throw new RangeError("dtSeconds must not be negative");
  }

  let x = position.x + velocity.vx * dtSeconds;
  let y = position.y + velocity.vy * dtSeconds;
  let vx = velocity.vx;
  let vy = velocity.vy;

  if (x < bounds.minX) {
    x = bounds.minX + (bounds.minX - x);
    vx = -vx;
  } else if (x > bounds.maxX) {
    x = bounds.maxX - (x - bounds.maxX);
    vx = -vx;
  }

  if (y < bounds.minY) {
    y = bounds.minY + (bounds.minY - y);
    vy = -vy;
  } else if (y > bounds.maxY) {
    y = bounds.maxY - (y - bounds.maxY);
    vy = -vy;
  }

  return { position: { x, y }, velocity: { vx, vy } };
}

// Scores a player's final guess against the true target set — partial credit, not all-or-nothing,
// matching how multi-object tracking is actually assessed (you can get some targets right and
// miss others in the same round).
export function scoreSelection(targetIndices, selectedIndices) {
  const targets = new Set(targetIndices);
  const selected = new Set(selectedIndices);
  if (selected.size !== selectedIndices.length) {
    throw new RangeError("selectedIndices must not contain duplicates");
  }

  let correctCount = 0;
  let falsePositiveCount = 0;
  for (const index of selected) {
    if (targets.has(index)) correctCount += 1;
    else falsePositiveCount += 1;
  }
  const missedCount = targets.size - correctCount;

  return {
    correctCount,
    missedCount,
    falsePositiveCount,
    accuracy: targets.size === 0 ? null : correctCount / targets.size,
    perfect: correctCount === targets.size && falsePositiveCount === 0,
  };
}

export function scoreForRound(roundResult) {
  return roundResult.correctCount * 10 - roundResult.missedCount * 5 - roundResult.falsePositiveCount * 8;
}

// The adaptive staircase NeuroTracker itself uses: speed up after a clean round, back off
// after a flawed one, clamped to the preset's bounds.
export function adjustSpeed(currentSpeedPxPerSec, wasPerfectRound, config) {
  const next = wasPerfectRound
    ? currentSpeedPxPerSec * (1 + config.speedStepFraction)
    : currentSpeedPxPerSec * (1 - config.speedStepFraction);
  return Math.min(config.maxSpeedPxPerSec, Math.max(config.minSpeedPxPerSec, next));
}

export function summarizeTrackerSession(rounds) {
  if (rounds.length === 0) {
    return { score: 0, averageAccuracy: null, finalSpeedPxPerSec: null, perfectRounds: 0 };
  }

  const score = rounds.reduce((total, round) => total + scoreForRound(round.result), 0);
  const accuracies = rounds.map((round) => round.result.accuracy).filter((a) => a !== null);
  const averageAccuracy =
    accuracies.length === 0 ? null : accuracies.reduce((sum, a) => sum + a, 0) / accuracies.length;
  const perfectRounds = rounds.filter((round) => round.result.perfect).length;

  return {
    score,
    averageAccuracy,
    finalSpeedPxPerSec: rounds[rounds.length - 1].speedPxPerSec,
    perfectRounds,
  };
}
