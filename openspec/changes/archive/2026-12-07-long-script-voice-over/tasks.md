## 0. Setup: Create Feature Branch (MANDATORY - FIRST STEP)

- [x] 0.1 Create and switch to `feature/long-script-voice-over` from `main`

## 1. Refusal reason (TDD)

- [x] 1.1 Write failing tests in `backend/test/voice-provider.test.ts`: each recognised code, an unknown code, a non-JSON body, `providerCode` returned, message never in the reason, classification unchanged
- [x] 1.2 Read `detail.status` / `detail.code` in the adapter and add `providerCode` to the failed result (design decision 8)
- [x] 1.3 Log `providerCode` in the voice-over attempt log and the narration-take log, with tests

## 2. Cutting the script (TDD)

- [x] 2.1 Write failing tests: 10,000 characters is one part; 11,352 is two similar parts cut at a paragraph; sentence, whitespace and hard-cut fallbacks; parts joined equal the text; every part within the limit
- [x] 2.2 Implement the cutting function and move `contextBefore` / `contextAfter` to the same module (`narrationTake.ts` imports them)

## 3. Parts and joining in the adapter (TDD)

- [x] 3.1 Write failing adapter tests: sequential requests with context; one request at or under the limit; second part fails; a part without timestamps; caller context on the outer edges
- [x] 3.2 Write failing tests with real ffmpeg: joined MP3 duration equals the parts' total and timestamps are shifted accordingly; join failure is not retryable
- [x] 3.3 Implement joining and the loop in `createElevenLabsVoiceProvider`
- [x] 3.4 Session-level test: a long script reaches `voice-over-complete` with one attempt and usable native timestamps

## 4. Review and Update Existing Unit Tests (MANDATORY)

- [x] 4.1 Update tests that expect a single request or the old reason text

## 5. Run Unit Tests and Verify Database State (MANDATORY)

- [x] 5.1 Capture the database baseline, run targeted tests, then `npm test`, `npm run typecheck` and `npm run lint` in `backend/`
- [x] 5.2 Verify the database is unchanged and write `specs/long-script-voice-over/reports/YYYY-MM-DD-step-5-unit-test-and-db-verification.md`

## 6. Manual Endpoint Testing with curl (MANDATORY - AGENT MUST EXECUTE)

- [x] 6.1 On an isolated `DB_PATH` and `PROJECTS_ROOT`, create a session over 10,000 characters against a local fake ElevenLabs answer and check it with curl
- [x] 6.2 Same for a recognised refusal: check the cause and the log
- [x] 6.3 Remove the temporary data and write the report

## 7. Listening check with the real provider

- [x] 7.1 Ask the User before spending credits (about 11,400 characters), then narrate the original 11,352-character script
- [x] 7.2 Check timestamps and duration, and give the User the times of the joins to listen to; the User judges the sound

No Playwright step: no frontend change.

## 8. Update Technical Documentation (MANDATORY)

- [x] 8.1 Update `docs/PRD.md` (§4.2 and the voice generation rules) and any backend documentation that says one request
- [x] 8.2 Run `graphify update .`
