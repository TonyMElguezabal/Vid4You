## 0. Setup: Create Feature Branch (MANDATORY - FIRST STEP)

- [x] 0.1 Create and switch to `feature/on-screen-text-control` from `UAT`

## 1. Contract and composition (TDD)

- [x] 1.1 Write failing tests: the text rules in the system message with and without a style; `composeImagePrompt` with the text flag on and off, with an empty cast, and in order after the reference sentence
- [x] 1.2 Implement both in `visualInstructions.ts` and `promptComposition.ts` (design decisions 2 and 3)

## 2. Storage and submission (TDD)

- [x] 2.1 Write failing tests: migration 30 on an existing database; the flag set at registration; the image sentence on first launch, retry, correction, rebuild and restart; an earlier session without it; stored instructions unchanged
- [x] 2.2 Add `runs.quoted_text` and add the image sentence at submission in `orchestrator.ts`

## 3. Review and Update Existing Unit Tests (MANDATORY)

- [x] 3.1 Update tests that expect the exact image prompt

## 4. Run Unit Tests and Verify Database State (MANDATORY)

- [x] 4.1 Capture the database baseline, run targeted tests, then `npm test`, `npm run typecheck` and `npm run lint` in `backend/`
- [x] 4.2 Verify the database and write `specs/on-screen-text/reports/YYYY-MM-DD-step-4-unit-test-and-db-verification.md`

## 5. Manual Endpoint Testing with curl (MANDATORY - AGENT MUST EXECUTE)

- [x] 5.1 On an isolated `DB_PATH` and `PROJECTS_ROOT` with local fake providers, create a session and check the sent image prompt and the scene read
- [x] 5.2 Correct a failed scene, check the new prompt, remove the temporary data and write the report

## 6. Update Technical Documentation (MANDATORY)

- [x] 6.1 Update `docs/PRD.md` §11.5 (including quoting text in a correction), `docs/data-model.md` and `docs/backend-standards.md`
- [x] 6.2 Run `graphify update .`

## 7. Check with the real providers

- [x] 7.1 Ask the User before spending, then decompose one real script and generate about 8 images (comparison and number-heavy scenes) with the shipped code (under $1)
- [x] 7.2 Check every figure against the script, name tags, both sides of comparisons, and label size; give the User the images to judge and write the report

No Playwright step: no frontend change.
