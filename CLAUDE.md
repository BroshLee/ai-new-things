# Definition of Done — applies to every project under new-things/

Before any task in this repo (or its subprojects) is reported as complete:

## 1. Unit tests
- Core logic (parsing, validation, business rules) must have unit tests covering
  the happy path, at least one edge case, and at least one malformed-input case.
- API endpoints must have tests for the happy path, validation failures (4xx),
  and upstream-dependency failures (5xx) — mock external services, don't require
  them to be running.
- Run the full suite and confirm it's green before calling the task done.

## 2. Security review
- Validate and bound all user input (length limits, type/range constraints,
  strip+reject blank strings) — never trust request bodies as-is.
- Never commit secrets: `.env` stays gitignored, only `.env.example` with
  placeholders is committed.
- Don't leak internal error details (stack traces, upstream status bodies) to
  API responses — log them server-side, return a generic message.
- Pin dependency versions in requirements files (no bare `package` with no
  version) and run `pip-audit` against them before considering the task done.
- Note any accepted risk explicitly (e.g. "prompt injection is possible but
  contained to the player's own session") instead of silently ignoring it.

## 3. Gap check
- Before marking a feature done, list what's NOT covered (rate limiting, auth,
  multi-user isolation, etc.) and say whether that's in-scope or an accepted
  gap for now — don't let scope silently shrink without saying so.

This file governs all future tasks in this repo unless the user says otherwise.
