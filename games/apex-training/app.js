import { updateStreak, formatPercent, formatMs } from "/shared-logic.js";
import * as ReactionGrid from "/reaction-grid-logic.js";
import * as Tracker from "/tracker-logic.js";

const SECTION_IDS = [
  "hub",
  "reaction-grid-menu",
  "reaction-grid-game",
  "reaction-grid-results",
  "tracker-menu",
  "tracker-game",
  "tracker-results",
];

function showSection(id) {
  SECTION_IDS.forEach((sid) => {
    document.getElementById(sid).hidden = sid !== id;
  });
}

const errorEl = document.getElementById("error");
function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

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

// One shared streak across both drills — training either one counts as "trained today".
function recordPlayedToday() {
  const previousDate = safeStorage.get("apexTraining.lastPlayedDate");
  const previousStreak = Number(safeStorage.get("apexTraining.streak") || 0);
  const today = todayDateString();
  const newStreak = updateStreak(previousDate, today, previousStreak);
  safeStorage.set("apexTraining.lastPlayedDate", today);
  safeStorage.set("apexTraining.streak", String(newStreak));
  return newStreak;
}

function renderHub() {
  const streak = Number(safeStorage.get("apexTraining.streak") || 0);
  document.getElementById("streak-line").textContent =
    streak > 0 ? `\u{1F525} ${streak}-day streak` : "Start your streak today.";
}

// Cleans up whichever drill is currently in progress when the player navigates away mid-session.
let activeCleanup = null;

document.querySelectorAll("[data-back-to]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    const target = btn.dataset.backTo;
    if (target === "hub") renderHub();
    showSection(target);
  });
});

document.querySelectorAll(".drill-card").forEach((btn) => {
  btn.addEventListener("click", () => showSection(`${btn.dataset.drill}-menu`));
});

document.querySelectorAll(".again-btn").forEach((btn) => {
  btn.addEventListener("click", () => showSection(`${btn.dataset.drill}-menu`));
});

function wireOptionRow(rowEl, datasetKey, onSelect, defaultValue) {
  const buttons = rowEl.querySelectorAll(".option-btn");
  function select(value) {
    buttons.forEach((b) => b.classList.toggle("selected", b.dataset[datasetKey] === String(value)));
    onSelect(value);
  }
  buttons.forEach((b) => b.addEventListener("click", () => select(b.dataset[datasetKey])));
  select(defaultValue);
}

// ---------------------------------------------------------------------------
// Reaction Grid
// ---------------------------------------------------------------------------

let rgSelectedRounds = Number(safeStorage.get("apexTraining.rg.lastRounds") || 25);
let rgSelectedDifficulty = safeStorage.get("apexTraining.rg.lastDifficulty") || "medium";
if (!ReactionGrid.DIFFICULTY_ORDER.includes(rgSelectedDifficulty)) rgSelectedDifficulty = "medium";

wireOptionRow(document.getElementById("rg-rounds-row"), "rounds", (v) => {
  rgSelectedRounds = Number(v);
}, rgSelectedRounds);
wireOptionRow(document.getElementById("rg-difficulty-row"), "difficulty", (v) => {
  rgSelectedDifficulty = v;
}, rgSelectedDifficulty);

let rgSession = null;

document.getElementById("rg-start-btn").addEventListener("click", () => {
  safeStorage.set("apexTraining.rg.lastRounds", String(rgSelectedRounds));
  safeStorage.set("apexTraining.rg.lastDifficulty", rgSelectedDifficulty);
  activeCleanup = () => {
    if (rgSession?.pendingTimeoutId) clearTimeout(rgSession.pendingTimeoutId);
    rgSession = null;
  };
  startReactionGrid(rgSelectedRounds, rgSelectedDifficulty);
});

function startReactionGrid(roundsTotal, difficultyKey) {
  const preset = ReactionGrid.getDifficultyPreset(difficultyKey);
  rgSession = {
    preset,
    roundsTotal,
    roundIndex: 0,
    outcomes: [],
    score: 0,
    currentRound: null,
    pendingTimeoutId: null,
  };
  buildRgGrid(preset.gridSize);
  showSection("reaction-grid-game");
  errorEl.hidden = true;
  updateRgHud();
  scheduleNextRgRound();
}

function buildRgGrid(gridSize) {
  const gridEl = document.getElementById("rg-grid");
  gridEl.innerHTML = "";
  gridEl.style.gridTemplateColumns = `repeat(${gridSize}, 1fr)`;
  for (let i = 0; i < gridSize * gridSize; i++) {
    const cell = document.createElement("button");
    cell.className = "rg-cell";
    cell.addEventListener("click", () => handleRgCellClick(i));
    gridEl.appendChild(cell);
  }
}

function scheduleNextRgRound() {
  const { preset } = rgSession;
  const gap = preset.roundGapMinMs + Math.random() * (preset.roundGapMaxMs - preset.roundGapMinMs);
  rgSession.pendingTimeoutId = setTimeout(lightNextRgRound, gap);
}

function lightNextRgRound() {
  const { preset } = rgSession;
  const targetIndex = ReactionGrid.pickCellIndex(preset.gridSize, Math.random());
  const roundType = ReactionGrid.pickRoundType(preset.decoyProbability, Math.random());
  const cells = document.querySelectorAll("#rg-grid .rg-cell");
  cells[targetIndex].classList.add(roundType === ReactionGrid.ROUND_TYPES.TARGET ? "lit-target" : "lit-decoy");

  rgSession.currentRound = { targetIndex, roundType, startTime: performance.now(), resolved: false };
  rgSession.pendingTimeoutId = setTimeout(() => resolveRgRound(null, null), preset.timeLimitMs);
}

function handleRgCellClick(index) {
  if (!rgSession || !rgSession.currentRound || rgSession.currentRound.resolved) return;
  const reactionMs = performance.now() - rgSession.currentRound.startTime;
  resolveRgRound(index, reactionMs);
}

function resolveRgRound(clickedIndex, reactionMs) {
  const round = rgSession.currentRound;
  if (!round || round.resolved) return;
  round.resolved = true;
  clearTimeout(rgSession.pendingTimeoutId);

  const outcome = ReactionGrid.judgeReactionRound(
    round.roundType,
    clickedIndex,
    round.targetIndex,
    reactionMs,
    rgSession.preset.timeLimitMs
  );
  rgSession.outcomes.push({ outcome, reactionMs: outcome === "hit" ? reactionMs : null });
  rgSession.score += ReactionGrid.scoreForReactionOutcome(outcome);

  document.querySelectorAll("#rg-grid .rg-cell").forEach((c) => c.classList.remove("lit-target", "lit-decoy"));
  rgSession.currentRound = null;
  rgSession.roundIndex += 1;
  updateRgHud();

  if (rgSession.roundIndex >= rgSession.roundsTotal) {
    endReactionGrid();
  } else {
    scheduleNextRgRound();
  }
}

function updateRgHud() {
  const shown = Math.min(rgSession.roundIndex + 1, rgSession.roundsTotal);
  document.getElementById("rg-hud-round").textContent = `Round ${shown}/${rgSession.roundsTotal}`;
  document.getElementById("rg-hud-score").textContent = `Score: ${rgSession.score}`;
}

function endReactionGrid() {
  const { preset, roundsTotal, outcomes } = rgSession;
  const summary = ReactionGrid.summarizeReactionSession(outcomes);
  const newStreak = recordPlayedToday();

  const bestAvg = Number(safeStorage.get("apexTraining.rg.bestAvgMs") || 0);
  if (summary.averageReactionMs !== null && (bestAvg === 0 || summary.averageReactionMs < bestAvg)) {
    safeStorage.set("apexTraining.rg.bestAvgMs", String(summary.averageReactionMs));
  }

  showSection("reaction-grid-results");
  document.getElementById("rg-results-config").textContent = `${preset.label} · ${roundsTotal} rounds`;
  document.getElementById("rg-results-score").textContent = `Score: ${summary.score}`;
  document.getElementById("rg-results-avg-ms").textContent =
    summary.averageReactionMs === null
      ? "No hits recorded"
      : `Avg reaction: ${formatMs(summary.averageReactionMs)} (F1 start average: ~195ms)`;

  const breakdownEl = document.getElementById("rg-results-breakdown");
  breakdownEl.innerHTML = "";
  [
    `Hits: ${summary.counts.hit}`,
    `Lapses (too slow/missed): ${summary.counts.lapse}`,
    `Wrong cell: ${summary.counts.wrong_cell}`,
    `Correct holds: ${summary.counts.correct_withhold}`,
    `False alarms: ${summary.counts.false_alarm}`,
    `Target accuracy: ${formatPercent(summary.targetAccuracy)}`,
    `Hold-back accuracy: ${formatPercent(summary.inhibitionAccuracy)}`,
  ].forEach((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    breakdownEl.appendChild(li);
  });
  document.getElementById("rg-results-streak").textContent = `\u{1F525} ${newStreak}-day streak`;

  rgSession = null;
  activeCleanup = null;
}

// ---------------------------------------------------------------------------
// Tracker
// ---------------------------------------------------------------------------

const TR_DOT_RADIUS = 14;
const trCanvas = document.getElementById("tr-board");
const trCtx = trCanvas.getContext("2d");

let trSelectedRounds = Number(safeStorage.get("apexTraining.tr.lastRounds") || 8);
let trSelectedDifficulty = safeStorage.get("apexTraining.tr.lastDifficulty") || "medium";
if (!Tracker.DIFFICULTY_ORDER.includes(trSelectedDifficulty)) trSelectedDifficulty = "medium";

wireOptionRow(document.getElementById("tr-rounds-row"), "rounds", (v) => {
  trSelectedRounds = Number(v);
}, trSelectedRounds);
wireOptionRow(document.getElementById("tr-difficulty-row"), "difficulty", (v) => {
  trSelectedDifficulty = v;
}, trSelectedDifficulty);

let trSession = null;

document.getElementById("tr-start-btn").addEventListener("click", () => {
  safeStorage.set("apexTraining.tr.lastRounds", String(trSelectedRounds));
  safeStorage.set("apexTraining.tr.lastDifficulty", trSelectedDifficulty);
  activeCleanup = () => {
    if (trSession?.rafId) cancelAnimationFrame(trSession.rafId);
    trSession = null;
  };
  startTracker(trSelectedRounds, trSelectedDifficulty);
});

function startTracker(roundsTotal, difficultyKey) {
  const preset = Tracker.getDifficultyPreset(difficultyKey);
  trSession = {
    preset,
    roundsTotal,
    roundIndex: 0,
    rounds: [],
    score: 0,
    speedPxPerSec: preset.initialSpeedPxPerSec,
    dots: [],
    targetIndices: [],
    selected: new Set(),
    phase: null,
    phaseStartTime: 0,
    lastFrameTime: 0,
    rafId: null,
  };
  showSection("tracker-game");
  errorEl.hidden = true;
  startTrRound();
}

function trCanvasBounds() {
  return {
    minX: TR_DOT_RADIUS,
    maxX: trCanvas.width - TR_DOT_RADIUS,
    minY: TR_DOT_RADIUS,
    maxY: trCanvas.height - TR_DOT_RADIUS,
  };
}

function generateDots(count, speed) {
  const bounds = trCanvasBounds();
  return Array.from({ length: count }, () => {
    const x = bounds.minX + Math.random() * (bounds.maxX - bounds.minX);
    const y = bounds.minY + Math.random() * (bounds.maxY - bounds.minY);
    const angle = Math.random() * Math.PI * 2;
    return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
  });
}

function startTrRound() {
  const { preset } = trSession;
  trSession.dots = generateDots(preset.totalDots, trSession.speedPxPerSec);
  trSession.targetIndices = Tracker.pickTargetIndices(
    preset.totalDots,
    preset.targetCount,
    Array.from({ length: preset.targetCount }, () => Math.random())
  );
  trSession.selected = new Set();
  trSession.phase = "highlight";
  trSession.phaseStartTime = performance.now();
  trSession.lastFrameTime = trSession.phaseStartTime;
  document.getElementById("tr-submit-btn").hidden = true;
  updateTrHud();
  drawTracker();
  trSession.rafId = requestAnimationFrame(trTick);
}

function trTick(now) {
  if (!trSession) return;
  const elapsed = now - trSession.phaseStartTime;

  if (trSession.phase === "highlight") {
    if (elapsed >= trSession.preset.highlightMs) {
      trSession.phase = "moving";
      trSession.phaseStartTime = now;
      trSession.lastFrameTime = now;
      updateTrHud();
    }
  } else if (trSession.phase === "moving") {
    const dt = (now - trSession.lastFrameTime) / 1000;
    trSession.lastFrameTime = now;
    const bounds = trCanvasBounds();
    trSession.dots = trSession.dots.map((dot) => {
      const stepped = Tracker.stepPosition(
        { x: dot.x, y: dot.y },
        { vx: dot.vx, vy: dot.vy },
        dt,
        bounds
      );
      return { x: stepped.position.x, y: stepped.position.y, vx: stepped.velocity.vx, vy: stepped.velocity.vy };
    });
    if (elapsed >= trSession.preset.trackDurationMs) {
      trSession.phase = "selecting";
      document.getElementById("tr-submit-btn").hidden = false;
      updateTrHud();
    }
  }

  drawTracker();

  if (trSession.phase !== "selecting") {
    trSession.rafId = requestAnimationFrame(trTick);
  }
}

function drawTracker() {
  trCtx.clearRect(0, 0, trCanvas.width, trCanvas.height);
  trSession.dots.forEach((dot, index) => {
    const isHighlightedTarget = trSession.phase === "highlight" && trSession.targetIndices.includes(index);
    const isSelected = trSession.phase === "selecting" && trSession.selected.has(index);

    trCtx.beginPath();
    trCtx.arc(dot.x, dot.y, TR_DOT_RADIUS, 0, Math.PI * 2);
    trCtx.fillStyle = isHighlightedTarget ? "#4ade80" : "#9ca3af";
    trCtx.fill();

    if (isSelected) {
      trCtx.lineWidth = 3;
      trCtx.strokeStyle = "#facc15";
      trCtx.stroke();
    }
  });
}

function updateTrHud() {
  document.getElementById("tr-hud-round").textContent = `Round ${trSession.roundIndex + 1}/${trSession.roundsTotal}`;
  const phaseLabels = {
    highlight: "Memorize the targets...",
    moving: "Track them...",
    selecting: "Click the targets, then submit",
  };
  document.getElementById("tr-hud-phase").textContent = phaseLabels[trSession.phase] || "";
}

function getCanvasPoint(event) {
  const rect = trCanvas.getBoundingClientRect();
  const scaleX = trCanvas.width / rect.width;
  const scaleY = trCanvas.height / rect.height;
  return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY };
}

trCanvas.addEventListener("pointerdown", (event) => {
  if (!trSession || trSession.phase !== "selecting") return;
  const point = getCanvasPoint(event);

  let nearestIndex = -1;
  let nearestDist = Infinity;
  trSession.dots.forEach((dot, index) => {
    const dist = Math.hypot(dot.x - point.x, dot.y - point.y);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearestIndex = index;
    }
  });

  if (nearestIndex !== -1 && nearestDist <= TR_DOT_RADIUS * 1.8) {
    if (trSession.selected.has(nearestIndex)) trSession.selected.delete(nearestIndex);
    else trSession.selected.add(nearestIndex);
    drawTracker();
  }
});

document.getElementById("tr-submit-btn").addEventListener("click", () => {
  if (!trSession || trSession.phase !== "selecting") return;

  const result = Tracker.scoreSelection(trSession.targetIndices, Array.from(trSession.selected));
  trSession.rounds.push({ result, speedPxPerSec: trSession.speedPxPerSec });
  trSession.score += Tracker.scoreForRound(result);
  trSession.speedPxPerSec = Tracker.adjustSpeed(trSession.speedPxPerSec, result.perfect, trSession.preset);
  trSession.roundIndex += 1;

  if (trSession.roundIndex >= trSession.roundsTotal) {
    endTracker();
  } else {
    startTrRound();
  }
});

function endTracker() {
  const { preset, roundsTotal, rounds } = trSession;
  const summary = Tracker.summarizeTrackerSession(rounds);
  const newStreak = recordPlayedToday();

  const bestSpeed = Number(safeStorage.get("apexTraining.tracker.bestSpeed") || 0);
  if (summary.finalSpeedPxPerSec !== null && summary.finalSpeedPxPerSec > bestSpeed) {
    safeStorage.set("apexTraining.tracker.bestSpeed", String(summary.finalSpeedPxPerSec));
  }

  showSection("tracker-results");
  document.getElementById("tr-results-config").textContent = `${preset.label} · ${roundsTotal} rounds`;
  document.getElementById("tr-results-score").textContent = `Score: ${summary.score}`;
  document.getElementById("tr-results-speed").textContent =
    summary.finalSpeedPxPerSec === null
      ? ""
      : `Reached tracking speed: ${Math.round(summary.finalSpeedPxPerSec)} px/s`;

  const breakdownEl = document.getElementById("tr-results-breakdown");
  breakdownEl.innerHTML = "";
  [
    `Perfect rounds: ${summary.perfectRounds}/${roundsTotal}`,
    `Average accuracy: ${formatPercent(summary.averageAccuracy)}`,
  ].forEach((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    breakdownEl.appendChild(li);
  });
  document.getElementById("tr-results-streak").textContent = `\u{1F525} ${newStreak}-day streak`;

  trSession = null;
  activeCleanup = null;
}

try {
  renderHub();
} catch (err) {
  showError("Something went wrong loading your saved progress — streak tracking may be unavailable this session.");
  console.error(err);
}
