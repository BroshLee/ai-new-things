# Running these projects — install, run, check, stop

Everything here is local-only (no deployment). Each project is self-contained
under its own folder with its own `venv`/dependencies — nothing is shared except
the **gateway**, which several projects call for LLM features.

Quick reference:

| Project | Port | Needs gateway? |
|---|---|---|
| Gateway (`llm_api_check`) | 8000 | — |
| `games/ai-branching-story` | 8010 | Yes, always |
| `games/focus-dash` | 8020 (any free port) | No |
| `games/apex-training` | 8030 (any free port) | No |
| `tools/shopify-price-tracker` | 8040 | Only for "Get insight" |

---

## 0. One-time prerequisites (do this before any project below)

These must be running first for anything that talks to the gateway.

**Postgres** and **Ollama** — both run as system services on this machine already;
nothing to install. Check they're up:
```bash
ss -ltnp | grep -E ':5432|:11434'   # Postgres on 5432, Ollama on 11434
```
If either is missing, that's outside these projects — check the system's own
Postgres/Ollama setup.

### Gateway — `llm_api_check`
Install (first time only):
```bash
cd /home/ankitsaklani/www/llm/llm_api_check
python3 -m venv venv
venv/bin/pip install -r requirements.txt
```
Run:
```bash
cd /home/ankitsaklani/www/llm/llm_api_check
venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
(Run in the background with `nohup ... & disown` if you want your terminal back,
or just leave it in its own terminal tab.)

Check it's running:
```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/docs   # expect 200
```
Stop:
```bash
pkill -f "uvicorn app.main:app --host 127.0.0.1 --port 8000"
```

---

## 1. `games/ai-branching-story` — AI branching story game

Needs the gateway running (always — every move calls the LLM).

**Install** (first time only):
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/games/ai-branching-story
python3 -m venv venv
venv/bin/pip install -r requirements.txt
```
`.env` must already have `GATEWAY_API_KEY` matching the gateway's own `APP_API_KEY`
(already set up).

**Run:**
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/games/ai-branching-story
venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```
Open **http://127.0.0.1:8010**.

**Check it's running:**
```bash
curl -s http://127.0.0.1:8010/health   # expect {"status":"ok"}
```

**Stop:**
```bash
pkill -f "uvicorn app.main:app --host 127.0.0.1 --port 8010"
```

---

## 2. `games/focus-dash` — go/no-go reaction game

No backend, no gateway, no dependencies to install — pure static HTML/CSS/JS.
It must be *served*, not opened as a `file://` path (it uses root-relative
paths like `/app.js`).

**Install:** nothing.

**Run:**
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/games/focus-dash
python3 -m http.server 8020
```
Open **http://127.0.0.1:8020**.

**Check it's running:**
```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8020/index.html   # expect 200
```

**Stop:**
```bash
pkill -f "http.server 8020"
```

**Run its tests** (optional, not needed to play):
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/games/focus-dash
npm test
```

---

## 3. `games/apex-training` — Reaction Grid + Tracker drills

Same deal as Focus Dash: no backend, no dependencies, just needs serving.

**Install:** nothing.

**Run:**
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/games/apex-training
python3 -m http.server 8030
```
Open **http://127.0.0.1:8030**.

**Check it's running:**
```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8030/index.html   # expect 200
```

**Stop:**
```bash
pkill -f "http.server 8030"
```

**Run its tests** (optional):
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/games/apex-training
npm test
```

---

## 4. `tools/shopify-price-tracker` — competitor price tracker

Works without the gateway (tracking, scraping, price history) — only the
"Get insight" button needs it.

**Install** (first time only):
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/tools/shopify-price-tracker
python3 -m venv venv
venv/bin/pip install -r requirements.txt
```
`.env` must have `GATEWAY_API_KEY` set the same way as the story game's.

**Run:**
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/tools/shopify-price-tracker
venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8040
```
Open **http://127.0.0.1:8040**.

**Check it's running:**
```bash
curl -s http://127.0.0.1:8040/health         # expect {"status":"ok"}
curl -s http://127.0.0.1:8040/competitors    # expect a JSON list (empty [] at first)
```

**Stop:**
```bash
pkill -f "uvicorn app.main:app --host 127.0.0.1 --port 8040"
```

**Run its tests** (optional):
```bash
cd /home/ankitsaklani/www/llm/ai-new-things/tools/shopify-price-tracker
venv/bin/python -m pytest -q
```

---

## Checking everything at once

```bash
ss -ltnp | grep -E ':8000|:8010|:8020|:8030|:8040'
```
Any port not listed there isn't running.

## Stopping everything at once

```bash
pkill -f "uvicorn app.main:app --host 127.0.0.1 --port 8000"
pkill -f "uvicorn app.main:app --host 127.0.0.1 --port 8010"
pkill -f "http.server 8020"
pkill -f "http.server 8030"
pkill -f "uvicorn app.main:app --host 127.0.0.1 --port 8040"
```
This does **not** stop Postgres or Ollama — those are separate system services,
not managed by any of these projects.
