// Pure helpers shared by every drill — no DOM, no timers, no randomness source of its own.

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

export function formatPercent(value) {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

export function formatMs(value) {
  return value === null ? "—" : `${Math.round(value)}ms`;
}
