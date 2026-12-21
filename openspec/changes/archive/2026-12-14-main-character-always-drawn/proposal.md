## Why

A new session's images show the secondary characters alone: Wealthy Warry, the channel's main character, is missing from most of them. The creative direction names Warry but never describes him (the reference image does), so the reasoning model left him out of the cast. With no main character in the cast, nothing asks for him in the images and no reference sentence is added.

## What Changes

- The decomposition rules ask the reasoning model to list the main character the creative direction names in `characters`, as main, even when the direction gives no description (the reference image describes him).
- The rules ask for the main character in every `image` instruction, guiding or helping the other characters, never leaving them alone.
- No change to video instructions, storage or image submission.

## Impact

- Specs: `character-consistency`.
- Code: `backend/src/visualInstructions.ts` (system message).
- Only sessions decomposed after the change; images of earlier sessions are rebuilt by decomposing again.
