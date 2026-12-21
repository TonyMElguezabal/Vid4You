## 0. Setup: Create Feature Branch (MANDATORY - FIRST STEP)

- [x] 0.1 Create and switch to `feature/script-brief-draft` from `UAT`

## 1. Settings and the rules the writer gets (TDD)

- [x] 1.1 Move the narration rate (150 words per minute) to one place the backend and frontend share or both import, and add the recorded settings: writer name and model `claude-sonnet-5-5`, tones, duration bounds 2 to 20, time limit 5 minutes
- [x] 1.2 Write failing tests for `scriptDraftPrompt.ts`: each rule of the spec in the system message; the hook present or absent; the target words for several durations; the labels of one, two and three tones, the blend instruction and the note; no markdown asked for
- [x] 1.3 Implement `scriptDraftPrompt.ts` (design decision 7)

## 2. The Anthropic adapter (TDD)

- [x] 2.1 Load the claude-api skill and read the current Messages API and model documentation for `claude-sonnet-5-5`; write down the request shape in the design
- [x] 2.2 Write failing tests with a fake `fetch`: the request (host, headers, model, system, user message, token limit), the key from `ANTHROPIC_KEY` and never in an error, the text of the answer, no text, an unreachable provider, a time limit, HTTP 4xx and 5xx, a missing key
- [x] 2.3 Implement `scriptWriter.ts` with the port, `setScriptWriter` and `getScriptWriter` (design decisions 1 to 4)

## 3. The endpoints (TDD)

- [x] 3.1 Write failing tests: every refusal of the spec names its field and never calls the writer; 200 with the word count and estimated seconds; 503 for the missing key; 502 for each writer failure; no session or file created; no brief or draft text in the logs; `GET /script-drafts/options`
- [x] 3.2 Implement both routes in `routes.ts` with Fastify schemas, and `USE_STUB_SCRIPT_WRITER=success` in `server.ts`

## 4. The form (TDD)

- [x] 4.1 Write failing component tests: the brief section, the options from the backend, "Write draft" enabled and disabled, the draft in the script box with the estimate, the two-click replacement, a failure that keeps the text, the cost notice, and pasting without a brief unchanged
- [x] 4.2 Implement it in `StartProjectForm.tsx`, the API client and the types

## 5. Review and Update Existing Unit Tests (MANDATORY)

- [x] 5.1 Update tests that list the routes, the settings or the start form

## 6. Run Unit Tests and Verify Database State (MANDATORY)

- [x] 6.1 Capture the database baseline, run targeted tests, then `npm test`, `npm run typecheck` and `npm run lint` in `backend/` and in `frontend/`
- [x] 6.2 Verify the database is unchanged and write `specs/script-draft/reports/YYYY-MM-DD-step-6-unit-test-and-db-verification.md`

## 7. Manual Endpoint Testing with curl (MANDATORY - AGENT MUST EXECUTE)

- [x] 7.1 On an isolated `DB_PATH` and `PROJECTS_ROOT` with `USE_STUB_SCRIPT_WRITER=success`, call `GET /script-drafts/options`, `POST /script-drafts` with a valid brief and with each invalid field, and check that no session is created
- [x] 7.2 Without the stub and without `ANTHROPIC_KEY`, check the 503, remove the temporary data and write the report

## 8. E2E Testing with Playwright MCP (MANDATORY)

- [x] 8.1 With the stub, fill the brief in the browser, write a draft, edit it, replace it with the confirmation, start a project from it, and start a project from a pasted script with no brief; write the report

## 9. Update Technical Documentation (MANDATORY)

- [x] 9.1 Update `docs/api-spec.yml`, `docs/PRD.md` (the start step), `docs/backend-standards.md` and `docs/frontend-standards.md`; run `graphify update .`

## 10. Check with the real provider

- [x] 10.1 Ask the User to add `ANTHROPIC_KEY`, and before spending ask again; then write drafts for three briefs (8 minutes with a hook, 8 minutes without, 3 minutes humorous) under $1 and give the User the drafts to judge
- [x] 10.2 Measure each draft's length against the target, check the hook, the absence of markdown and stage directions and of invented figures, and write the report
