import {
  ORB_TYPES,
  DIFFICULTY_ORDER,
  getDifficultyPreset,
  computeSpeed,
  computeNoGoProbability,
  pickOrbType,
  judgeOutcome,
  scoreForOutcome,
  summarizeSession,
  updateStreak,
} from "/game-logic.js";

const ORB_RADIUS = 18;
const DEFAULT_DURATION_SECONDS = 90;
const DEFAULT_DIFFICULTY = "medium";

const menuEl = document.getElementById("menu");
const gameEl = document.getElementById("game");
const resultsEl = document.getElementById("results");
const streakLineEl = document.getElementById("streak-line");
const hudTimeEl = document.getElementById("hud-time");
const hudScoreEl = document.getElementById("hud-score");
const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const resultsConfigEl = document.getElementById("results-config");
const resultsScoreEl = document.getElementById("results-score");
const resultsBreakdownEl = document.getElementById("results-breakdown");
const resultsStreakEl = document.getElementById("results-streak");
const errorEl = document.getElementById("error");
const durationButtons = document.querySelectorAll("#duration-row .option-btn");
const difficultyButtons = document.querySelectorAll("#difficulty-row .option-btn");

// Falls back to an in-memory store if localStorage is unavailable (e.g. private browsing).
const memoryStore = {};
const safeStorage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return memoryStore[key] ?? null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      memoryStore[key] = value;
    }
  },
};

function todayDateString() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function renderMenu() {
  const streak = Number(safeStorage.get("focusDash.streak") || 0);
  const best = Number(safeStorage.get("focusDash.bestScore") || 0);
  streakLineEl.textContent =
    streak > 0 ? `\u{1F525} ${streak}-day streak · Best score: ${best}` : "Start your streak today.";
}

function selectOption(buttons, matchValue, datasetKey) {
  buttons.forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset[datasetKey] === String(matchValue));
  });
}

let selectedDurationSeconds = Number(safeStorage.get("focusDash.lastDuration") || DEFAULT_DURATION_SECONDS);
let selectedDifficulty = safeStorage.get("focusDash.lastDifficulty") || DEFAULT_DIFFICULTY;
if (!DIFFICULTY_ORDER.includes(selectedDifficulty)) selectedDifficulty = DEFAULT_DIFFICULTY;

selectOption(durationButtons, selectedDurationSeconds, "seconds");
selectOption(difficultyButtons, selectedDifficulty, "difficulty");

durationButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    selectedDurationSeconds = Number(btn.dataset.seconds);
    selectOption(durationButtons, selectedDurationSeconds, "seconds");
  });
});

difficultyButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    selectedDifficulty = btn.dataset.difficulty;
    selectOption(difficultyButtons, selectedDifficulty, "difficulty");
  });
});

let session = null;

function startSession(durationSeconds, difficultyKey) {
  const preset = getDifficultyPreset(difficultyKey);

  safeStorage.set("focusDash.lastDuration", String(durationSeconds));
  safeStorage.set("focusDash.lastDifficulty", difficultyKey);

  session = {
    durationMs: durationSeconds * 1000,
    difficultyKey,
    preset,
    startTime: performance.now(),
    lastFrameTime: performance.now(),
    currentOrb: null,
    nextSpawnDelay: 0,
    timeSinceResolved: Infinity,
    outcomes: [],
    score: 0,
    rafId: null,
  };

  menuEl.hidden = true;
  resultsEl.hidden = true;
  gameEl.hidden = false;
  errorEl.hidden = true;

  session.rafId = requestAnimationFrame(tick);
}

function resolveOrb(wasPressed) {
  const { preset } = session;
  const orb = session.currentOrb;
  const outcome = judgeOutcome(orb.type, wasPressed);
  session.outcomes.push(outcome);
  session.score += scoreForOutcome(outcome);
  session.currentOrb = null;
  session.timeSinceResolved = 0;
  session.nextSpawnDelay =
    preset.spawnGapMinMs + Math.random() * (preset.spawnGapMaxMs - preset.spawnGapMinMs);
}

function maybeSpawnOrb(elapsedMs, dtMs) {
  if (session.currentOrb) return;

  session.timeSinceResolved += dtMs;
  if (session.timeSinceResolved < session.nextSpawnDelay) return;

  const { preset } = session;
  const rampDurationMs = session.durationMs * 0.8;
  const noGoProbability = computeNoGoProbability(
    elapsedMs,
    preset.baseNoGoProbability,
    preset.maxNoGoProbability,
    rampDurationMs
  );
  const type = pickOrbType(noGoProbability, Math.random());
  session.currentOrb = { type, y: 20, resolved: false };
}

function tick(now) {
  if (!session) return;

  const elapsedMs = now - session.startTime;
  const dtMs = now - session.lastFrameTime;
  session.lastFrameTime = now;

  const remainingMs = session.durationMs - elapsedMs;
  if (remainingMs <= 0) {
    endSession();
    return;
  }

  const { preset } = session;
  const rampDurationMs = session.durationMs * 0.8;
  const speed = computeSpeed(elapsedMs, preset.baseSpeedPxPerSec, preset.maxSpeedPxPerSec, rampDurationMs);

  if (session.currentOrb) {
    session.currentOrb.y += speed * (dtMs / 1000);
    if (session.currentOrb.y - ORB_RADIUS > canvas.height) {
      resolveOrb(false);
    }
  } else {
    maybeSpawnOrb(elapsedMs, dtMs);
  }

  draw(remainingMs);
  hudTimeEl.textContent = `${Math.ceil(remainingMs / 1000)}s`;
  hudScoreEl.textContent = `Score: ${session.score}`;

  session.rafId = requestAnimationFrame(tick);
}

function draw(remainingMs) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#3a3f4b";
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(0, 360);
  ctx.lineTo(canvas.width, 360);
  ctx.stroke();
  ctx.setLineDash([]);

  const orb = session.currentOrb;
  if (!orb) return;

  const x = canvas.width / 2;
  if (orb.type === ORB_TYPES.GO) {
    ctx.fillStyle = "#4ade80";
    ctx.beginPath();
    ctx.arc(x, orb.y, ORB_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "#f87171";
    ctx.fillRect(x - ORB_RADIUS, orb.y - ORB_RADIUS, ORB_RADIUS * 2, ORB_RADIUS * 2);
  }
}

function handlePress() {
  if (!session || !session.currentOrb) return;
  resolveOrb(true);
}

function endSession() {
  cancelAnimationFrame(session.rafId);
  const summary = summarizeSession(session.outcomes);
  const { preset, durationMs } = session;

  const previousDate = safeStorage.get("focusDash.lastPlayedDate");
  const previousStreak = Number(safeStorage.get("focusDash.streak") || 0);
  const today = todayDateString();
  const newStreak = updateStreak(previousDate, today, previousStreak);
  safeStorage.set("focusDash.lastPlayedDate", today);
  safeStorage.set("focusDash.streak", String(newStreak));

  const bestScore = Number(safeStorage.get("focusDash.bestScore") || 0);
  if (summary.score > bestScore) {
    safeStorage.set("focusDash.bestScore", String(summary.score));
  }

  gameEl.hidden = true;
  resultsEl.hidden = false;

  const formatPct = (value) => (value === null ? "—" : `${Math.round(value * 100)}%`);
  resultsConfigEl.textContent = `${preset.label} · ${durationMs / 1000}s`;
  resultsScoreEl.textContent = `Score: ${summary.score}`;
  resultsBreakdownEl.innerHTML = "";
  [
    `Caught in time: ${summary.counts.hit}`,
    `Missed (lapses): ${summary.counts.lapse}`,
    `Let pass correctly: ${summary.counts.correct_withhold}`,
    `Pressed by mistake: ${summary.counts.false_alarm}`,
    `Go accuracy: ${formatPct(summary.goAccuracy)}`,
    `Hold-back accuracy: ${formatPct(summary.inhibitionAccuracy)}`,
  ].forEach((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    resultsBreakdownEl.appendChild(li);
  });
  resultsStreakEl.textContent = `\u{1F525} ${newStreak}-day streak`;

  session = null;
}

document.getElementById("start-btn").addEventListener("click", () => {
  startSession(selectedDurationSeconds, selectedDifficulty);
});

document.getElementById("again-btn").addEventListener("click", returnToMenu);

function returnToMenu() {
  resultsEl.hidden = true;
  menuEl.hidden = false;
  renderMenu();
}

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat) return;
  event.preventDefault();
  handlePress();
});

canvas.addEventListener("pointerdown", handlePress);

try {
  renderMenu();
} catch (err) {
  showError("Something went wrong loading your saved progress — streak tracking may be unavailable this session.");
  console.error(err);
}
