## 0. Setup: Create Feature Branch (MANDATORY - FIRST STEP)

- [x] 0.1 Create and switch to `feature/main-character-always-drawn` from `UAT`

## 1. Contract (TDD)

- [x] 1.1 Write failing tests: the main-character rules in the system message with and without a style
- [x] 1.2 Add the rules to `visualInstructions.ts` (design decisions 1-3)

## 2. Review and Update Existing Unit Tests (MANDATORY)

- [x] 2.1 Update tests that expect the exact system message

## 3. Run Unit Tests (MANDATORY)

- [x] 3.1 Run targeted tests, then `npm test`, `npm run typecheck` and `npm run lint` in `backend/`; write `specs/character-consistency/reports/YYYY-MM-DD-step-3-unit-tests.md`

## 4. Update Technical Documentation (MANDATORY)

- [x] 4.1 Update `docs/PRD.md` §11.5 and `docs/backend-standards.md` if they list the rules; run `graphify update .`

## 5. Check with the real provider

- [ ] 5.1 Ask the User before spending, then decompose the current script with the shipped rules and read the cast and the image instructions (under $0.50, no images)

No database, endpoint or frontend change: no curl or Playwright step.
