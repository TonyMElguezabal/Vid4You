## Why

Generated images and clips show text nobody asked for, some of it misspelled or with wrong values (JOS-284). Tested on 2026-12-08: today's prompts gave extra text in 4 of 4 images and a misspelling in one. A headline plus a few quoted labels, with "no other lettering", gave large correct headlines and correctly spelled labels. Two other image models still added text. For clips, no wording tested on the User's provider (Viggle H3) stopped it, so video is left as it is: the User wants characters to keep talking, gesturing and moving, and rebuilds a bad clip. Cleaner pictures still give each clip a correct first frame.

## What Changes

- The decomposition contract asks for one large headline and up to three short, quoted, flat labels per image, with figures from the script, both sides of a comparison, and everyone involved in it.
- Each image request of a session decomposed under that rule ends with a sentence that allows only the quoted text.
- Images become paler and less busy; the User prefers this look.
- No model change. Stored instructions, which the User sees and corrects, are not changed.
- Out of scope: the app drawing text itself; guaranteeing spelling; any change to video instructions or video requests.

## Capabilities

### New Capabilities

- `on-screen-text`: what text an image asks for, and what is added to image requests.

### Modified Capabilities

- `character-consistency`: an image prompt may end with the text sentence, also for an empty cast.
- `reference-image-generation`: the same, for requests without a reference.

## Impact

- `backend/src/promptComposition.ts`, `visualInstructions.ts`, `db.ts` (migration 30), `orchestrator.ts` (image submission).
- Docs: `docs/PRD.md` §11.5, `docs/data-model.md`, `docs/backend-standards.md`.
- No new endpoint, frontend change, dependency or extra provider call.
