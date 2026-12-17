# Step 6: unit tests and database verification

## New tests

- `backend/test/script-draft-prompt.test.ts` (21): each rule of the spec in the system message, the hook present or absent, 2/8/20 minutes asking for 300/1,200/3,000 words, one, two and three tone labels with the blend instruction only for more than one, the tone note only when given, and the narration rate equal to the frontend's.
- `backend/test/script-writer.test.ts` (15): host, headers, model, rules and brief in the request; none of the parameters this model rejects; the text blocks joined; no text, a refusal and an unreadable body as failures; HTTP 400/401/429/500/529 and an unreachable provider as failures with no provider body and no key; the time limit named; no retry; a missing key reported by name with no request.
- `backend/test/script-draft-routes.test.ts` (22): 200 with words and estimated seconds and no session; 14 invalid briefs each answered 422 naming the field and never calling the writer; the 2/20-minute and three-tone bounds accepted; 503 for the missing key; 502 for a failure with no run and no project folder; no text of the brief or the draft in the output or the log file; `GET /script-drafts/options`; the stub variable and its warning.
- `frontend/test/start-project-form-brief.test.tsx` (10): options from the backend, the cost notice, up to three tones, the button disabled until the fields are filled, the brief sent, the draft in the script box with the existing estimate, disabled while writing, the two-click replacement, a refusal that keeps the text, pasting without a brief unchanged.
- Updated: `frontend/test/telemetry-ui.test.tsx` (its backend stubs answer the new options request) and `docs/api-spec.yml` (the contract test lists the two routes).

## Results

- Backend `npm test`: 3,358 passed, 11 skipped. One earlier full run showed 1 failure in one test file that did not repeat on the next two runs; its name was not captured, so it is not explained.
- Frontend `npm test`: 616 passed.
- `tsc --noEmit` and `eslint` in `backend/`: no problems. `tsc` in `frontend/`: no problems; `eslint` shows 7 warnings in files this change does not touch.

## Database

The feature has no table and writes nothing. The route tests assert that `runs` has zero rows after a draft and after each refusal, and that the projects folder keeps the same entries. The test database is recreated by `resetAll` at the start of each test file, as before this change. The projects folder holds one folder, `Clause split test <timestamp>`, left by an existing clause-splitting test (it was empty before the run and is renamed on each run); this change does not create it.
