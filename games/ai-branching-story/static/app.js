let conversationId = null;

const setupEl = document.getElementById("setup");
const storyEl = document.getElementById("story");
const narrativeEl = document.getElementById("narrative");
const choicesEl = document.getElementById("choices");
const endedEl = document.getElementById("ended");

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
  const res = await fetch("/game/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ genre }),
  });
  const turn = await res.json();
  setupEl.hidden = true;
  storyEl.hidden = false;
  renderTurn(turn);
}

async function makeChoice(choice) {
  const res = await fetch("/game/choice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversation_id: conversationId, choice }),
  });
  const turn = await res.json();
  renderTurn(turn);
}

document.getElementById("start-btn").onclick = startGame;
