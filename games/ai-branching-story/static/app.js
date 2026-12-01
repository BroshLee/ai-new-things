let conversationId = null;

const setupEl = document.getElementById("setup");
const storyEl = document.getElementById("story");
const narrativeEl = document.getElementById("narrative");
const choicesEl = document.getElementById("choices");
const endedEl = document.getElementById("ended");
const errorEl = document.getElementById("error");

async function requestTurn(url, body) {
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    showError("Could not reach the game server. Check your connection and try again.");
    return null;
  }

  if (!res.ok) {
    showError("The story server had a problem (it may be overloaded) — please try again.");
    return null;
  }

  errorEl.hidden = true;
  return res.json();
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function renderTurn(turn) {
  conversationId = turn.conversation_id;
  narrativeEl.textContent = turn.narrative;
  choicesEl.innerHTML = "";

  if (turn.game_over) {
    endedEl.hidden = false;
    return;
  }

  endedEl.hidden = true;
  turn.choices.forEach((choice) => {
    const btn = document.createElement("button");
    btn.textContent = choice;
    btn.onclick = () => makeChoice(choice);
    choicesEl.appendChild(btn);
  });
}

async function startGame() {
  const genre = document.getElementById("genre").value;
  const turn = await requestTurn("/game/start", { genre });
  if (!turn) return;
  setupEl.hidden = true;
  storyEl.hidden = false;
  renderTurn(turn);
}

async function makeChoice(choice) {
  const turn = await requestTurn("/game/choice", { conversation_id: conversationId, choice });
  if (!turn) return;
  renderTurn(turn);
}

document.getElementById("start-btn").onclick = startGame;
