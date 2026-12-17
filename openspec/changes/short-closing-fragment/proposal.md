## Why

A script whose last sentences are short and follow a long sentence cannot be divided into scenes: the closing sentences together last 4.6 s (under the 5 s lower bound) and joining them to the 12.5 s sentence before them makes 17.1 s (over the 15 s upper bound). The decomposition fails with "no grouping of the script's units satisfies the duration bounds", although only that ending is the problem.

## What Changes

- Segmentation accepts one more exception (§6.1.1): the last fragment may fall below the lower bound when no grouping without it exists. The clip is requested at the shortest admitted duration and sped up to fit, as for a whole script below the lower bound.
- A grouping without the exception always wins, so scripts that already divide keep their scenes.
- Scene registration accepts the new flag `closing-below-lower-bound` on the last fragment only.

## Impact

- Docs: `docs/PRD.md` §6.1.1 and AC18; spec `scene-registration`.
- Code: `backend/src/segmentation.ts`, `backend/src/sceneRegistration.ts`.
- No database, endpoint or frontend change.
