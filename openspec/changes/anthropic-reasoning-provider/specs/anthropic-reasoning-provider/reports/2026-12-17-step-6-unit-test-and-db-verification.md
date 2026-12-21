# Step 6: unit tests and database verification

## New and changed tests

- `backend/test/anthropic-reasoning-type.test.ts` (9): the adapter type sits next to OpenAI in the reasoning stage, reports the vendor `Anthropic`, describes its model field and the optional price, accepts a model identifier, refuses a URL, an empty model and a host-like field; a profile is created through `/admin`, listed with the type's form, made the active reasoning provider, and a URL as model is refused with nothing stored.
- `backend/test/provider-connection-check.test.ts`: the Anthropic case joins the shared table (one request, to `api.anthropic.com`, key in `x-api-key`, 200 connected, 401 and 403 key rejected, 404 not found, others unexpected, network error and timeout unreachable) plus a test for the version header and the model lookup.
- `backend/test/anthropic-visual-instructions.test.ts` (23): the request (host, headers, model, stream, schema, effort `high`, none of the rejected parameters, rules in `system`, numbered scenes in the user message, the creative direction first and the closing reminder last only with a direction); the answer whatever the chunk size; pair-count mismatch with both counts; not JSON, no scenes and an empty instruction as invalid output; a cut-off answer; a refusal; HTTP 400/401/404/408/429/500/529 with the status and no body or key; an unreachable provider; the time limit; an in-stream error naming only its type; a stream that ends early; no key without a request.
- `backend/test/anthropic-reasoning-wiring.test.ts` (8): the registry builds the Anthropic generator for a profile of this type and the OpenAI one for the others; the key is the stored one, else `ANTHROPIC_KEY` from the environment or the secrets file (shown as `environment`), else missing naming `ANTHROPIC_KEY`; the OpenAI profile keeps `OPENAI_KEY`.
- `backend/test/adapter-contract.test.ts`: the `anthropic-reasoning` fixture; the shared table passes (222 tests).
- Updated: `admin-provider-profiles-route.test.ts` (the type list) and `telemetry-provider-name.test.ts` (the vendor table, and an attempt of an Anthropic profile is labelled `Anthropic`).
- The bound-session scenario of the spec is the existing binding mechanism (`active-provider-binding-decomposition.test.ts`, AC3), which keeps a session's provider id whatever the adapter type.

## Results

- Backend `npm test`: 3,368 passed, 11 skipped. `tsc --noEmit` and `eslint .` in `backend/`: no problems. Frontend `tsc --noEmit`: no problems; the frontend has no change on this branch (606 tests passed in the earlier run).

## Database

The feature adds no table and no column: a profile of the new type is a row of `provider_profiles` like any other. The tests start from `resetAll` and create profiles only in the test store. The projects folder keeps the one `Clause split test <timestamp>` folder an existing test leaves, the same before and after the run. No real provider was called: every request in these tests goes to a fake `fetch`.
