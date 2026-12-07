# Step 5 Report - Unit Tests and Database Verification

- Date: 2026-12-01
- Change: show-scene-version
- Agent: Claude Code

## Commands Executed
- `npx vitest run test/scene-version.test.ts` (in `backend/`, before the implementation: 3 failed, 2 passed. The two passing tests are the "no `version`" cases, which hold before the change too.)
- `npx vitest run test/scene-version.test.tsx` (in `frontend/`, before the implementation: 4 failed, 1 passed, the "no counter" case)
- The same two files after the implementation: 5 passed each.
- `npm run typecheck`, `npx eslint . --ignore-pattern coverage`, `npx vitest run --coverage` (in `backend/`)
- `npx tsc --noEmit -p .`, `npx eslint src test`, `npx vitest run --coverage` (in `frontend/`)

## Unit Test Results
- Backend, full suite: 3222 passed, 0 failed, 12 skipped (238 files passed, 6 skipped). Coverage 96.23% statements and lines (floor 94%).
- Frontend, full suite: 606 passed, 0 failed (28 files). Coverage 97.67% statements and lines.
- Typecheck: passed in backend and frontend. The first backend typecheck failed on the new test's import of `SessionSnapshot` from `orchestrator.ts`; it now imports it from `types.ts`.
- Lint: passed. The frontend's 7 existing `react-hooks/exhaustive-deps` warnings are unchanged.
- Existing tests (task 4.1): none needed a change. No existing test asserts the exact scene payload of a rebuilt scene, and the card's accessible name ("Scene N") is unchanged; the accessible-naming suite passes.

## Found while writing the tests (not changed)
A test first continued a session that has no decomposition provider. The session failed with `failure.attemptsInCycle` 0, and `GET /sessions/{id}` then answered 500 ("Response doesn't match the schema", which requires at least 1). Only that test setup reaches this state, so the test now keeps the session paused. It is outside this change.

## Database State Verification
The installed app (port 3100) was running during the tests, so stable read-only indicators were compared instead of the file's hash:

| Indicator | Before | After |
|---|---|---|
| Sessions | 11 | 11 |
| SHA-256 of the session ids (first 16) | `12ae8ca8f0621492` | `12ae8ca8f0621492` |
| Scenes | 317 | 317 |
| SHA-256 of each scene's `rebuild_count` | `b09e5f2f63c5d3e7` | `b09e5f2f63c5d3e7` |
| Sessions with a test title | 0 | 0 |
| Provider profiles (SHA-256 of id, label, updated_at) | `1d053205e2e3be2a` | `1d053205e2e3be2a` |

The tests use their own database, reset by the suite, never the app's.

- State restored: not needed
