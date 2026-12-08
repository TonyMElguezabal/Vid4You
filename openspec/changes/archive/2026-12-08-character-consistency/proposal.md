## Why

Generated images do not keep characters consistent: secondary characters are drawn as copies of the main one, and the same name looks different from scene to scene. Measured on 2026-12-08 (JOS-283): named characters were drawn as intended in 0 of 11 images with today's prompts, and in 20 of 20 when each prompt carried the characters' descriptions and said who the reference image shows.

## What Changes

- The decomposition request returns a **cast**: each recurring character once, with a fixed visual description, and which one is the main character.
- Image instructions refer to characters by name; the code, not the reasoning model, adds their descriptions to each image request.
- With a reference image, each image request says that it shows the main character, and whether that character is in the picture; the image then replaces that character's text description.
- The cast is stored with the session and written to `generated-texts.json`. The stored `IMAGE` instruction stays what the User sees and corrects.
- The decomposition request changes even when no visual style is saved.
- Sessions created before this change send the same image requests as before.
- Out of scope: on-image text, wrong numbers and the video request (JOS-284).

## Capabilities

### New Capabilities

- `character-consistency`: the session's cast, and what is added to each image request from it.

### Modified Capabilities

- `visual-style-in-decomposition`: the contract asks for a cast and for names instead of repeated descriptions; an empty style is no longer a byte-identical request.
- `reference-image-generation`: a request without a reference keeps its model and shape, but its prompt may carry character descriptions.

## Impact

- `backend/src/promptComposition.ts` (new), `visualInstructions.ts`, `sceneRegistration.ts`, `db.ts` (migration 29), `orchestrator.ts` (image submission), `decompositionStubs.ts`.
- Docs: `docs/PRD.md` §11.5, `docs/data-model.md`, `docs/backend-standards.md`.
- No new endpoint, no frontend change, no new dependency, no extra provider call.
