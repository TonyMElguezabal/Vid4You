# Step 5 Report - Unit Tests and Database Verification

- Date: 2026-12-05
- Change: long-script-voice-over
- Agent: Claude Code

## Commands Executed (in `backend/`)
- `npx vitest run test/voice-long-script.test.ts test/voice-provider.test.ts test/narration-take.test.ts test/adapter-contract.test.ts`
- `npx vitest run test/voice-over-phase.test.ts test/narration-take.test.ts`
- `npm test`, then `npx vitest run` again after updating two tests
- `npx vitest run test/persistence.test.ts`
- `npm run typecheck`, `npm run lint`

## Unit Test Results
- Full suite, last full run: 3248 passed, 1 failed, 11 skipped (about 187 s). The failure was the list of files allowed to call `rmSync`, which lacked the new `voiceParts.ts` (it removes only its temporary folder). After adding it, `test/persistence.test.ts` passed 11 of 11; the full suite was not run a third time.
- Typecheck and lint: no errors.
- Tests updated for the new behaviour: two "length refusal" tests expected the whole 25,000-character script in one request.

## Database State Verification
- The suite uses and resets `backend/data/skeleton.sqlite` by design (`test/setup.ts`, `fileParallelism: false`).
- Deviation: no baseline was captured before the first targeted run. Counts taken between runs (runs, stage_attempts, voice_overs) were 1, 1, 1 and later 1, 0, 0; the remaining row is a test fixture ("Clause split test").
- The application database in `~/Library/Application Support/Vid4You` was not opened for writing.
- State restored: not applicable (test database).

## Outcome
- Step 5 status: PASS, with the deviations above
- Blocking issues: none
