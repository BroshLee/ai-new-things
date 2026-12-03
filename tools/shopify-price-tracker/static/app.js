const listEl = document.getElementById("competitor-list");
const emptyStateEl = document.getElementById("empty-state");
const formErrorEl = document.getElementById("form-error");
const toastEl = document.getElementById("toast");

function showFormError(message) {
  formErrorEl.textContent = message;
  formErrorEl.hidden = false;
}

let toastTimeoutId = null;

// Non-blocking, auto-dismissing — never use window.alert()/confirm(), they freeze
// the whole page (and anything automating it) until manually dismissed.
function showToast(message, variant = "info") {
  toastEl.textContent = message;
  toastEl.className = variant === "info" ? "" : `toast-${variant}`;
  toastEl.hidden = false;
  clearTimeout(toastTimeoutId);
  toastTimeoutId = setTimeout(() => {
    toastEl.hidden = true;
  }, 4000);
}

async function apiRequest(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    return { ok: false, status: 0, body: { detail: "Could not reach the server." } };
  }

  let body = null;
  try {
    body = response.status === 204 ? null : await response.json();
  } catch {
    body = null;
  }

  return { ok: response.ok, status: response.status, body };
}

function formatMoney(price, currency) {
  if (price === null || price === undefined) return "—";
  return currency ? `${price} ${currency}` : `${price}`;
}

function trendLabel(trend) {
  if (trend.direction === "insufficient_data") return "Not enough data yet";
  const arrow = trend.direction === "up" ? "↑" : trend.direction === "down" ? "↓" : "–";
  const pct = trend.pct_change === null ? "" : ` ${Math.abs(trend.pct_change)}%`;
  return `${arrow}${pct} vs previous check`;
}

function comparisonLabel(comparison) {
  if (!comparison.comparable) {
    const reasons = {
      missing_data: "No competitor price yet to compare against.",
      currency_mismatch: "Price shown in a different currency — not directly comparable.",
      zero_competitor_price: "Competitor price is 0 — comparison not meaningful.",
      invalid_input: "Set your own price to enable comparison.",
    };
    return reasons[comparison.reason] || "";
  }
  const diff = comparison.pct_diff;
  if (diff > 0) return `You're ${diff}% above this competitor.`;
  if (diff < 0) return `You're ${Math.abs(diff)}% below this competitor.`;
  return "You're matching this competitor's price.";
}

function renderCard(competitor) {
  const card = document.createElement("article");
  card.className = "competitor-card";

  const latest = competitor.latest_snapshot;
  const stockText =
    latest?.in_stock === true ? "in stock" : latest?.in_stock === false ? "out of stock" : "stock unknown";
  const lastChecked = latest ? new Date(latest.scraped_at).toLocaleString() : "Never checked";
  const priceLine = latest
    ? latest.price !== null
      ? `${formatMoney(latest.price, latest.currency)} (${stockText})`
      : `No price captured (${latest.status})`
    : "No data yet";

  card.innerHTML = `
    <div class="card-header">
      <strong>${escapeHtml(competitor.label)}</strong>
      <a href="${escapeHtml(competitor.url)}" target="_blank" rel="noopener noreferrer">product page</a>
    </div>
    <p class="price-line">${escapeHtml(priceLine)}</p>
    <p class="trend-line">${escapeHtml(trendLabel(competitor.trend))}</p>
    <p class="comparison-line">${escapeHtml(comparisonLabel(competitor.comparison))}</p>
    <p class="last-checked">Last checked: ${escapeHtml(lastChecked)}</p>
    <div class="card-actions">
      <button class="check-now-btn">Check now</button>
      <button class="insight-btn">Get insight</button>
      <button class="edit-btn">Edit</button>
      <button class="delete-btn">Delete</button>
    </div>
    <div class="edit-panel" hidden>
      <label>Your price <input class="edit-your-price" type="number" step="0.01" min="0" value="${competitor.your_price ?? ""}" /></label>
      <label>Currency <input class="edit-your-currency" type="text" maxlength="3" value="${competitor.your_currency ?? ""}" /></label>
      <button class="save-edit-btn">Save</button>
    </div>
    <div class="insight-panel" hidden></div>
  `;

  card.querySelector(".check-now-btn").addEventListener("click", () => checkNow(competitor.id, card));
  card.querySelector(".insight-btn").addEventListener("click", () => getInsight(competitor.id, card));
  wireDeleteButton(card, competitor.id);
  card.querySelector(".edit-btn").addEventListener("click", () => {
    card.querySelector(".edit-panel").hidden = false;
  });
  card.querySelector(".save-edit-btn").addEventListener("click", () => saveEdit(competitor.id, card));

  return card;
}

const DELETE_CONFIRM_TIMEOUT_MS = 4000;

// Click once to arm ("Confirm delete?"), click again within the window to actually
// delete. Auto-reverts if not confirmed — no blocking window.confirm() dialog.
function wireDeleteButton(card, id) {
  const btn = card.querySelector(".delete-btn");
  let confirming = false;
  let revertTimeoutId = null;

  function reset() {
    confirming = false;
    btn.textContent = "Delete";
    btn.classList.remove("confirming");
  }

  btn.addEventListener("click", async () => {
    if (!confirming) {
      confirming = true;
      btn.textContent = "Confirm delete?";
      btn.classList.add("confirming");
      revertTimeoutId = setTimeout(reset, DELETE_CONFIRM_TIMEOUT_MS);
      return;
    }

    clearTimeout(revertTimeoutId);
    const result = await apiRequest(`/competitors/${id}`, { method: "DELETE" });
    if (!result.ok) {
      reset();
      showToast(result.body?.detail || "Delete failed.", "error");
      return;
    }
    showToast("Competitor removed.", "success");
    await loadCompetitors();
  });
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = value ?? "";
  return div.innerHTML;
}

async function checkNow(id, card) {
  const btn = card.querySelector(".check-now-btn");
  btn.disabled = true;
  btn.textContent = "Checking...";

  const result = await apiRequest(`/competitors/${id}/check-now`, { method: "POST" });

  btn.disabled = false;
  btn.textContent = "Check now";

  if (!result.ok) {
    showToast(result.body?.detail || "Check failed.", "error");
    return;
  }
  await loadCompetitors();
}

async function getInsight(id, card) {
  const panel = card.querySelector(".insight-panel");
  panel.hidden = false;
  panel.textContent = "Generating insight...";

  const result = await apiRequest(`/competitors/${id}/insight`);

  if (!result.ok) {
    panel.textContent = result.body?.detail || "Could not generate an insight right now.";
    return;
  }

  panel.innerHTML = "";
  const text = document.createElement("p");
  text.textContent = result.body.insight;
  const disclaimer = document.createElement("p");
  disclaimer.className = "disclaimer";
  disclaimer.textContent = result.body.disclaimer;
  panel.appendChild(text);
  panel.appendChild(disclaimer);
}

async function saveEdit(id, card) {
  const yourPrice = card.querySelector(".edit-your-price").value;
  const yourCurrency = card.querySelector(".edit-your-currency").value;

  const payload = {};
  payload.your_price = yourPrice === "" ? null : Number(yourPrice);
  payload.your_currency = yourCurrency === "" ? null : yourCurrency;

  const result = await apiRequest(`/competitors/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!result.ok) {
    showToast(result.body?.detail || "Update failed.", "error");
    return;
  }
  showToast("Saved.", "success");
  await loadCompetitors();
}

async function loadCompetitors() {
  const result = await apiRequest("/competitors");
  if (!result.ok) {
    listEl.innerHTML = "";
    emptyStateEl.hidden = false;
    emptyStateEl.textContent = "Could not load competitors — is the server running?";
    return;
  }

  const competitors = result.body;
  listEl.innerHTML = "";

  if (competitors.length === 0) {
    emptyStateEl.hidden = false;
    emptyStateEl.textContent = "No competitors tracked yet — add one above.";
    return;
  }

  emptyStateEl.hidden = true;
  competitors.forEach((competitor) => listEl.appendChild(renderCard(competitor)));
}

document.getElementById("add-competitor-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  formErrorEl.hidden = true;

  const label = document.getElementById("field-label").value;
  const url = document.getElementById("field-url").value;
  const yourPriceRaw = document.getElementById("field-your-price").value;
  const yourCurrencyRaw = document.getElementById("field-your-currency").value;

  const payload = {
    label,
    url,
    your_price: yourPriceRaw === "" ? null : Number(yourPriceRaw),
    your_currency: yourCurrencyRaw === "" ? null : yourCurrencyRaw,
  };

  const result = await apiRequest("/competitors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!result.ok) {
    showFormError(result.body?.detail || "Could not add competitor.");
    return;
  }

  event.target.reset();
  await loadCompetitors();
});

loadCompetitors();
