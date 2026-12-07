## 0. Setup (MANDATORY - FIRST STEP)

- [x] 0.1 Create branch `feature/show-scene-version` from `origin/main` (v1.1.0), in the worktree `.worktrees/scene-version`.
- [x] 0.2 Install the backend, frontend and e2e dependencies in the worktree.

## 1. Backend: tests first

- [x] 1.1 Write failing tests for the scene payload (session read and live scene event). They cover:
  - a scene that was never rebuilt has no `version`;
  - after one "Image and clip" rebuild, `version` is 2, already in the event sent when the rebuild is accepted;
  - after an "Image and clip" rebuild and then a "Clip only" rebuild, `version` is 3;
  - a rebuild whose clip fails keeps `version` 2;
  - a retry of a scene that failed in its first generation leaves it with no `version`, and so does a saved correction.

## 2. Backend: implementation

- [x] 2.1 Add `version` to `sceneToPayload` in `orchestrator.ts` (design Decision 1), and the optional field to `SceneEventPayload` in `types.ts`.
- [x] 2.2 Add `version` to the scene schema in `routes.ts`, with a description for the API docs. Regenerate `docs/api-spec.yml`.

## 3. Frontend: tests first, then implementation

- [x] 3.1 Write failing component tests for the scene card. They cover:
  - a scene with no `version` shows no counter;
  - a scene with `version: 2` shows "(2)" in the same block as "Scene N", after it;
  - the counter shows on a closed card and on an open one, and in a failed state;
  - its spoken text is "Version 2", and "(2)" is hidden from assistive technology;
  - a live update that adds `version` shows the counter without a reload.
- [x] 3.2 Add `version` to `SceneEventPayload` in `frontend/src/types.ts`. Wrap the scene number and the counter in `SceneRow` (design Decision 3).
- [x] 3.3 Style `.scene-number` and `.scene-version` in `app.css` with existing tokens. Check both themes and a 375px width.

## 4. Review and update existing unit tests (MANDATORY)

- [x] 4.1 Update existing tests that assert the exact scene payload or the card's scene-number markup. Keep the accessible-naming suite passing.

## 5. Run unit tests and verify database state (MANDATORY)

- [x] 5.1 Record the application database before the tests. Then run:
  - the targeted tests;
  - the full backend and frontend suites;
  - typecheck and lint.

  Compare the database afterwards, and restore it if anything changed.
- [x] 5.2 Write `reports/YYYY-MM-DD-step-5-unit-test-and-db-verification.md`.

## 6. Manual endpoint testing with curl and E2E (MANDATORY - AGENT MUST EXECUTE)

- [x] 6.1 Run a backend with a throwaway data directory and the stub providers. Then:
  - create a session and let it reach `final-video`;
  - curl `GET /sessions/{sessionId}` and check that no scene has `version`;
  - curl a full rebuild of scene 1, then the session read: `version` is 2;
  - curl a clip-only rebuild of scene 1, then the session read: `version` is 3;
  - curl an unknown scene's rebuild and check that the 404 changes no `version`;
  - delete the directory.

  Write `reports/YYYY-MM-DD-step-6-curl.md`.
- [x] 6.2 Browser E2E: extend `e2e/tests/scene-rebuild-clip-only.spec.ts` so it checks:
  - scene 1's card shows no counter before the rebuild;
  - it shows "(2)" under "Scene 1" once "Rebuild clip" is confirmed, without a reload.

  Take screenshots of the card with its counter in light and dark at 375 and 1440px. Write `reports/YYYY-MM-DD-step-6-e2e.md`.

## 7. Update technical documentation (MANDATORY)

- [x] 7.1 Add the counter's spoken text to `docs/frontend-standards.md`. Add `version` where `docs/backend-standards.md` lists the session read's scene fields. Check `docs/PRD.md` for the scene card and the Rebuild scene description, and mention the counter there. Run `graphify update .`.
