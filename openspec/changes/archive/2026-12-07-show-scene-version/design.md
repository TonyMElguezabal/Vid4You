## Context

rebuild-scene (JOS-235) added `scenes.rebuild_count` (migration of JOS-235, default 0). Both store writes for a rebuild increment it in their conditional `UPDATE`: `markSceneForRebuild` ("Image and clip") and `markSceneForClipRebuild` ("Clip only"). Retry and correction do not touch it. It already names the files (`sceneFileStem`: `scene-N-rK`) and versions the media URLs (`?r=K`), but it is not part of the scene payload.

`sceneToPayload` in `orchestrator.ts` builds each scene for both the session read and the live scene events. A rebuild changes the scene's state at acceptance, so a live scene event with the new count goes out then.

On the card, `SceneRow` shows `<span className="scene-index" aria-hidden="true">Scene N</span>` first in the `scene-line`, followed by the status pill and badges. The list item is named "Scene N" for assistive technology.

## Goals / Non-Goals

**Goals:**
- show how many versions a rebuilt scene has had, on its card, live;
- reuse the existing count, with no new storage and no change to what counts.

**Non-Goals:**
- Counting retries or corrections.
- A history of the earlier versions, or a way to go back to one.
- Showing the version in the Administrator reports or the final video.

## Decisions

1. **The backend sends the version, not the raw count: `version = rebuildCount + 1`, only when `rebuildCount > 0`.** In `sceneToPayload`: `version: scene.rebuildCount > 0 ? scene.rebuildCount + 1 : undefined`.
   - The page renders what it receives and does no arithmetic. The spec's wording ("version") is the field's name.
   - An absent field for a never-rebuilt scene follows `narrationRedone`, so existing payload tests and snapshots are unchanged.
   - Alternative: send `rebuildCount` always and let the page compute and hide. Rejected because the meaning "version, hidden at 1" would live in the frontend, away from the counter that defines it.
2. **No change to counting.** `rebuild_count` already counts exactly the User's rebuilds in both scopes, at acceptance. That is what the User asked for, and it keeps the file names and the counter in step: version K+1 is the scene's `-rK` files.
3. **The counter sits under the scene number in a small column.** `scene-index` and the counter are wrapped in `<span className="scene-number">`, laid out as a column, so the status pill keeps its place on the line. The counter is `<span className="scene-version">`, with "({version})" hidden from assistive technology and "Version {version}" in the existing `.visually-hidden` class. Its text is smaller and muted, from existing tokens.
   - Alternative: `aria-label` on the span. Rejected because a label on a plain `span` is not read reliably.

## Risks / Trade-offs

- [A rebuild that fails still counts] → This is intended: the scene's files already carry that number, and the User did ask for a new version. The spec has a scenario for it.
- [A scene rebuilt before this change shows its version at once] → Correct, the count is already stored. No migration is needed.

## Migration Plan

None. The field is optional and additive. Rollback is removing it.

## Open Questions

None.
