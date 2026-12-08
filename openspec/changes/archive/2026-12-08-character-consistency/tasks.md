## 0. Setup: Create Feature Branch (MANDATORY - FIRST STEP)

- [x] 0.1 Create and switch to `feature/character-consistency` from `main`

## 1. Prompt composition (TDD)

- [x] 1.1 Write failing tests for `composeImagePrompt`: no cast; whole-word and possessive names; names only inside straight or curly quotes; cast order; reference with main present alone, with others, absent; no main; no reference
- [x] 1.2 Implement `backend/src/promptComposition.ts` (design decisions 2 and 4)

## 2. Cast from decomposition (TDD)

- [x] 2.1 Write failing tests for the adapter: the contract with and without a style; parsing the cast; every invalid cast of design decision 7
- [x] 2.2 Change the contract and the answer schema in `visualInstructions.ts`, and the stubs

## 3. Storage and submission (TDD)

- [x] 3.1 Write failing tests: migration 29 on an existing database; cast stored with the scenes and in `generated-texts.json`; image request composed on first launch, retry, correction, rebuild and restart; an earlier session unchanged; no description in logs
- [x] 3.2 Add `runs.character_cast`, store it in `insertRegisteredScenes`, and compose in the image launch of `orchestrator.ts`

## 4. Review and Update Existing Unit Tests (MANDATORY)

- [x] 4.1 Update tests that expect the old contract, the old answer shape or a byte-identical empty-style request

## 5. Run Unit Tests and Verify Database State (MANDATORY)

- [x] 5.1 Capture the database baseline, run targeted tests, then `npm test`, `npm run typecheck` and `npm run lint` in `backend/`
- [x] 5.2 Verify the database and write `specs/character-consistency/reports/YYYY-MM-DD-step-5-unit-test-and-db-verification.md`

## 6. Manual Endpoint Testing with curl (MANDATORY - AGENT MUST EXECUTE)

- [x] 6.1 On an isolated `DB_PATH` and `PROJECTS_ROOT` with local fake providers, create a session with a reference image and a three-character cast, and check the sent image prompts and the scene read
- [x] 6.2 Correct one scene's instruction and check the new prompt; remove the temporary data and write the report

## 7. Check with the real providers

- [x] 7.1 Ask the User before spending, then decompose one real script and generate about 8 images with the shipped composition (about $1)
- [x] 7.2 Give the User the images to judge character consistency and write the report

No Playwright step: no frontend change.

## 8. Update Technical Documentation (MANDATORY)

- [x] 8.1 Update `docs/PRD.md` §11.5, `docs/data-model.md` and `docs/backend-standards.md`
- [x] 8.2 Run `graphify update .`
