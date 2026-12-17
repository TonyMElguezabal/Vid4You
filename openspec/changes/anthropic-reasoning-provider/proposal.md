## Why

JOS-286. Decomposition turns the script into the IMAGE and VIDEO instructions and the cast that the image and video services receive. It runs on one provider, OpenAI (`gpt-6-astra`). The User sees prompt errors reaching those services (about 20% of scenes whose pictures do not match the narration) and suspects the model. The earlier errors were mostly missing prompt rules, which are fixed, so it is not certain the model is the cause. The change therefore adds a second provider and a way to compare, instead of switching the default blindly.

## What Changes

- New adapter type `anthropic-reasoning` for the reasoning stage: Claude Sonnet 5.5 or Opus 5.5 (or any Claude model id the User enters), one request per decomposition, no retry, structured JSON output.
- It can be created, tested and made the active provider on `/admin` like any profile. Its parameter is the model id.
- Its key is the profile's stored key, else `ANTHROPIC_KEY` from the environment or secrets file (the same variable the script writer uses).
- The decomposition prompt, with its main-character rules and closing reminder, is reused as it is. The answer has the same shape, so segmentation, registration, and the image and video prompts do not change.
- A connection check for the new adapter type (a free model lookup), the vendor name `Anthropic` in telemetry, and the adapter-contract suite fixture.
- A comparison run (needs the User's go-ahead for the spend): the same real script decomposed with OpenAI, Sonnet 5.5 and Opus 5.5, the mismatched scenes read side by side, and a written report. The active provider is changed only if the result is better.

## Non-goals

- Changing the shipped default provider or the settings files. The default stays OpenAI until the User decides after the comparison.
- Any change to the decomposition prompt, the segmentation, the scene registration, or the image and video prompts.
- Other reasoning vendors, or a model picker beyond the profile's model id.
- Re-decomposing existing projects. A project keeps the provider it was bound to.

## Impact

- Backend: new `anthropicVisualInstructions.ts`; `providerTypes.ts` (the shapes, vendor, stage and form tables), `providerConnectionCheck.ts`, `decompositionDependencies.ts` (build the generator by adapter type), `keyStore.ts` (the environment fallback by adapter type), `visualInstructions.ts` (export the shared prompt pieces).
- Frontend: none expected, since `/admin` describes adapter types from the backend; tests that list adapter types are updated.
- Docs: `docs/PRD.md` (§11), `docs/backend-standards.md`, `docs/api-spec.yml` if the adapter-type list is documented.
- Specs: new capability `anthropic-reasoning-provider`.
- A real decomposition call costs money; the comparison is run only after the User confirms.
