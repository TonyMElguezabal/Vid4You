## 0. Setup: Create Feature Branch (MANDATORY - FIRST STEP)

- [x] 0.1 Create and switch to `feature/short-closing-fragment` from `UAT`

## 1. Segmentation (TDD)

- [x] 1.1 Write failing tests: the 12.5 s + 3.4 s + 1.2 s ending divides with a closing fragment flagged `closing-below-lower-bound`; a script that already divided gives the same fragments; a short sentence in the middle never gets the flag; a lone short closing sentence after a fragment that can absorb it is grouped with it
- [x] 1.2 Count the exception first in the grouping order and allow it for the last fragment in `segmentation.ts` (design decisions 1, 2, 5)

## 2. Registration (TDD)

- [x] 2.1 Write failing tests: the flag on the last fragment registers; on any other fragment, or an unflagged short fragment, registration is refused; the chunk's requested duration is the smallest admitted one
- [x] 2.2 Add the flag type and the check in `sceneRegistration.ts` (design decision 3)

## 3. Review and Update Existing Unit Tests (MANDATORY)

- [x] 3.1 Update tests that list the exception names

## 4. Run Unit Tests and Verify Database State (MANDATORY)

- [x] 4.1 Run targeted tests, then `npm test`, `npm run typecheck` and `npm run lint` in `backend/`
- [x] 4.2 Run the segmentation on the stored timings of the failed script and write `specs/scene-registration/reports/YYYY-MM-DD-step-4-unit-test-and-script-verification.md`

## 5. Update Technical Documentation (MANDATORY)

- [x] 5.1 Update `docs/PRD.md` §6.1.1 and AC18, and `docs/backend-standards.md`; run `graphify update .`

No endpoint, database or frontend change: no curl or Playwright step.
