## 0. Setup: Create Feature Branch (MANDATORY - FIRST STEP)

- [x] 0.1 Create and switch to `feature/anthropic-reasoning-provider` from `UAT`

## 1. Share the prompt pieces (TDD)

- [ ] 1.1 Review the tests that cover `visualInstructions.ts`; they must pass unchanged after the next step
- [ ] 1.2 Export the system messages, the reminder, the answer schema and the status classification from `visualInstructions.ts` (design decision 3), with no change in behaviour

## 2. The adapter type (TDD)

- [ ] 2.1 Write failing tests: `anthropic-reasoning` in the shapes (model identifier, never a URL), the vendor `Anthropic`, the stage `reasoning`, its form definition, and a profile of this type created through the profile routes
- [ ] 2.2 Implement the entries in `providerTypes.ts` (decision 1); the compiler lists any other table that needs one
- [ ] 2.3 Write failing tests for the connection check (200, 401, 403, 404, 500, unreachable; not charged; the key only to Anthropic's host), then implement it in `providerConnectionCheck.ts` (decision 8)

## 3. The adapter (TDD)

- [ ] 3.1 Load the claude-api skill and read the current documentation for the Messages API, streaming, structured outputs, effort and mid-conversation system messages on `claude-sonnet-5-5` and `claude-opus-5-5`; write the exact request and the stream events used into the design (decisions 4 and 5)
- [ ] 3.2 Write failing tests with a fake `fetch` returning a stream: the request (host, headers, model, system, user message, reminder only with a direction, schema, effort, none of the rejected parameters); the success with pairs and cast; the pair-count mismatch; unreadable JSON; `max_tokens`; `refusal`; HTTP 400/401/408/429/500/529; an unreachable provider; a broken stream; the time limit; no key; one request and no retry; no body and no key in any reason
- [ ] 3.3 Implement `anthropicVisualInstructions.ts` (decisions 3 to 6)

## 4. Wiring and the key (TDD)

- [ ] 4.1 Write failing tests: the registry builds the Anthropic generator for a profile of this type and the OpenAI one for the others; a bound session keeps its profile after another is activated; a profile without a stored key uses `ANTHROPIC_KEY` from the environment and from the secrets file and shows `environment`; no key names the credential
- [ ] 4.2 Implement the generator table in `decompositionDependencies.ts` and the environment fallback by adapter type in `keyStore.ts` (decisions 2 and 7)
- [ ] 4.3 Add the `anthropic-reasoning` fixture to `adapter-contract.test.ts` and make the shared table pass

## 5. Review and Update Existing Unit Tests (MANDATORY)

- [ ] 5.1 Update the tests that list adapter types, vendors, forms or key sources, and the `/admin` tests if they list the types

## 6. Run Unit Tests and Verify Database State (MANDATORY)

- [ ] 6.1 Capture the database baseline, run targeted tests, then `npm test`, `npm run typecheck` and `npm run lint` in `backend/` and in `frontend/`
- [ ] 6.2 Verify the database is unchanged by the tests and write `specs/anthropic-reasoning-provider/reports/YYYY-MM-DD-step-6-unit-test-and-db-verification.md`

## 7. Manual Endpoint Testing with curl (MANDATORY - AGENT MUST EXECUTE)

- [ ] 7.1 On an isolated `DB_PATH` and `PROJECTS_ROOT`, create a reasoning profile of type `anthropic-reasoning`, list the profiles, run its connection test with no key (key missing) and with a made-up model and a fake key against no real vendor if the test route allows a stub, refuse a URL as the model, activate it and activate the OpenAI profile again; confirm no real request left the machine
- [ ] 7.2 Remove the temporary data and write the report

## 8. E2E Testing with Playwright MCP (MANDATORY)

- [ ] 8.1 On `/admin` with the stubbed providers, add an Anthropic reasoning profile, see its key status, make it active and back; write the report

## 9. Update Technical Documentation (MANDATORY)

- [ ] 9.1 Update `docs/PRD.md` (§11), `docs/backend-standards.md` and `docs/api-spec.yml` if it lists adapter types; run `graphify update .`

## 10. Comparison with the real providers (needs the User's go-ahead)

- [ ] 10.1 Ask the User to confirm the spend and to add `ANTHROPIC_KEY`; then decompose the same real script with the OpenAI profile, Sonnet 5.5 and Opus 5.5 with a scratch script (no change to the User's data), recording time, tokens and the pairs
- [ ] 10.2 The User reads the scenes they judged mismatched in each result; write the report with the times, the costs and the verdict, and change the active provider only if the User decides to
