## Why

A new session built after `main-character-always-drawn` still had no Warry: the script told the story of a named person ("Meet Daniel"), and the reasoning model treated that person as the lead and left the main character the creative direction names out of the cast. With no main character in the cast, no image asks for him.

## What Changes

- The main-character rule in the decomposition system message is rewritten stronger: it has priority over how the script presents its people, finds the main character anywhere in the creative direction (channel name, character rules, scene format), puts them first in `characters`, and treats a person the script is about as a secondary character the main one accompanies.
- When there is a creative direction, one more system message after the scenes repeats the rule just before the model answers.
- No code check, no change to images, video or storage.

## Impact

- Specs: `character-consistency` (the requirement added by `main-character-always-drawn`).
- Code: `backend/src/visualInstructions.ts`.
- Only sessions decomposed after the change; images already generated are left as they are.
