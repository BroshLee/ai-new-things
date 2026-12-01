// Pure, deterministic game rules — no DOM, no timers, no randomness source of its own.
// Kept separate from app.js so the actual scoring/difficulty/streak rules are unit-testable.

export const ORB_TYPES = Object.freeze({ GO: "go", NO_GO: "no-go" });

// Each tier must be strictly harder than the one before it (see the ordering test) —
// faster fall speed, more frequent squares, less time resting between orbs.
export const DIFFICULTY_ORDER = Object.freeze(["easy", "medium", "hard", "expert"]);

export const DIFFICULTY_PRESETS = Object.freeze({
  easy: Object.freeze({
    label: "Easy",
    baseSpeedPxPerSec: 60,
    maxSpeedPxPerSec: 160,
    baseNoGoProbability: 0.1,
    maxNoGoProbability: 0.25,
    spawnGapMinMs: 500,
    spawnGapMaxMs: 800,
  }),
  medium: Object.freeze({
    label: "Medium",
    baseSpeedPxPerSec: 90,
    maxSpeedPxPerSec: 260,
    baseNoGoProbability: 0.15,
    maxNoGoProbability: 0.4,
    spawnGapMinMs: 350,
    spawnGapMaxMs: 650,
  }),
  hard: Object.freeze({
    label: "Hard",
    baseSpeedPxPerSec: 130,
    maxSpeedPxPerSec: 340,
    baseNoGoProbability: 0.25,
    maxNoGoProbability: 0.5,
    spawnGapMinMs: 250,
    spawnGapMaxMs: 450,
  }),
  expert: Object.freeze({
    label: "Expert",
    baseSpeedPxPerSec: 170,
    maxSpeedPxPerSec: 430,
    baseNoGoProbability: 0.35,
    maxNoGoProbability: 0.6,
    spawnGapMinMs: 150,
    spawnGapMaxMs: 300,
  }),
});

export function getDifficultyPreset(key) {
  const preset = DIFFICULTY_PRESETS[key];
  if (!preset) {
    throw new TypeError(`Unknown difficulty: ${key}`);
  }
  return preset;
}

export function computeSpeed(elapsedMs, baseSpeedPxPerSec, maxSpeedPxPerSec, rampDurationMs) {
  if (rampDurationMs <= 0) return maxSpeedPxPerSec;
  const progress = Math.min(1, Math.max(0, elapsedMs / rampDurationMs));
  return baseSpeedPxPerSec + (maxSpeedPxPerSec - baseSpeedPxPerSec) * progress;
}

export function computeNoGoProbability(elapsedMs, baseProbability, maxProbability, rampDurationMs) {
  if (rampDurationMs <= 0) return maxProbability;
  const progress = Math.min(1, Math.max(0, elapsedMs / rampDurationMs));
  return baseProbability + (maxProbability - baseProbability) * progress;
}

export function pickOrbType(noGoProbability, randomValue) {
  if (randomValue < 0 || randomValue >= 1) {
    throw new RangeError("randomValue must be in [0, 1)");
  }
  return randomValue < noGoProbability ? ORB_TYPES.NO_GO : ORB_TYPES.GO;
}

// "lapse" = missed a target you should have caught; "false_alarm" = caught one you should have let pass.
// Those two names map directly to the attention/inhibition research this game is built around.
export function judgeOutcome(orbType, wasPressed) {
  if (orbType !== ORB_TYPES.GO && orbType !== ORB_TYPES.NO_GO) {
    throw new TypeError(`Unknown orb type: ${orbType}`);
  }
  if (orbType === ORB_TYPES.GO) {
    return wasPressed ? "hit" : "lapse";
  }
  return wasPressed ? "false_alarm" : "correct_withhold";
}

export function scoreForOutcome(outcome) {
  switch (outcome) {
    case "hit":
      return 10;
    case "correct_withhold":
      return 5;
    case "lapse":
      return -5;
    case "false_alarm":
      return -10;
    default:
      throw new TypeError(`Unknown outcome: ${outcome}`);
  }
}

export function summarizeSession(outcomes) {
  const counts = { hit: 0, lapse: 0, false_alarm: 0, correct_withhold: 0 };
  for (const outcome of outcomes) {
    if (!(outcome in counts)) {
      throw new TypeError(`Unknown outcome: ${outcome}`);
    }
    counts[outcome] += 1;
  }

  const goTotal = counts.hit + counts.lapse;
  const noGoTotal = counts.false_alarm + counts.correct_withhold;
  const score = outcomes.reduce((total, outcome) => total + scoreForOutcome(outcome), 0);

  return {
    score,
    counts,
    goAccuracy: goTotal === 0 ? null : counts.hit / goTotal,
    inhibitionAccuracy: noGoTotal === 0 ? null : counts.correct_withhold / noGoTotal,
  };
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

// Dates are "YYYY-MM-DD" local-calendar-day strings — the caller owns timezone handling.
export function updateStreak(previousPlayDateStr, currentPlayDateStr, previousStreak) {
  if (!previousPlayDateStr) return 1;

  const previous = new Date(`${previousPlayDateStr}T00:00:00Z`);
  const current = new Date(`${currentPlayDateStr}T00:00:00Z`);

  if (Number.isNaN(previous.getTime()) || Number.isNaN(current.getTime())) {
    throw new RangeError("Dates must be valid YYYY-MM-DD strings");
  }

  const diffDays = Math.round((current.getTime() - previous.getTime()) / ONE_DAY_MS);

  if (diffDays < 0) {
    throw new RangeError("currentPlayDateStr must not be before previousPlayDateStr");
  }
  if (diffDays === 0) return previousStreak;
  if (diffDays === 1) return previousStreak + 1;
  return 1;
}
