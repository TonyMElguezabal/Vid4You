## Why

A scene can be rebuilt several times, but its card looks the same before and after. The User cannot tell at a glance which scenes they have already rebuilt, or how many times. The backend already counts each "Rebuild scene" (`scenes.rebuild_count`), but the page never receives that count.

## What Changes

- Each scene in the session read and in the live scene events carries `version`, the scene's version number: `rebuild_count + 1`. It is present only once the scene has been rebuilt at least once. A scene that was never rebuilt has no `version`.
- A scene card whose scene has a `version` shows it as a small counter, "(2)", just below "Scene N". A never-rebuilt card shows no counter.
- Both rebuild scopes count: "Image and clip" and "Clip only". Retry and Save correction do not, because they finish a failed scene rather than replace a generated one. This is how `rebuild_count` already counts, so nothing in the counting changes.
- The counter appears as soon as a rebuild is accepted, while the scene generates, and it stays if that rebuild fails. It is the version being made, and the files already carry that number.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `scene-rebuild`: a new requirement, "A rebuilt scene shows its version". It covers the `version` field and the card's counter.

## Impact

- **Backend:** `sceneToPayload` in `orchestrator.ts` adds `version`; `SceneEventPayload` in `types.ts` and the scene schema in `routes.ts` gain the optional field. There is no new route, no migration and no change to how rebuilds are counted.
- **Frontend:** `SceneEventPayload` in `types.ts` gains `version`; `SceneRow` shows the counter under the scene number; `app.css` styles it.
- **Docs:** `docs/api-spec.yml` (regenerated), `docs/frontend-standards.md` (the counter's accessible text) and `docs/backend-standards.md` where it lists the session read's scene fields.
- **Provider cost:** none.
