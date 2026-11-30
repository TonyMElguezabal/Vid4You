# Step 8 Report - Unit Tests and Database Verification

- Date: 2026-11-27
- Change: polish-scene-and-admin-ui
- Agent: Claude Code (Opus 5.5)

## Commands Executed

- Frontend, targeted: `npx vitest run test/scene-clip-player.test.tsx test/voice-over-player.test.tsx test/components.test.tsx test/provider-profiles-section.test.tsx test/provider-connection-test-section.test.tsx test/failed-stages-section.test.tsx test/active-providers-section.test.tsx`
- Full suites: `npx vitest run` in `frontend/` and in `backend/`.
- Checks: `npx tsc --noEmit -p .` and `npx eslint .` in both `frontend/` and `backend/`.

## Unit Test Results

- **Frontend, targeted:** 335 passed, in 7 files.
- **Frontend, full:** 596 passed, in 27 files.
- **Frontend checks:**
  - Typecheck clean.
  - Lint: 0 errors, and 7 `react-hooks/exhaustive-deps` warnings.
  - The same 7 warnings are on `UAT`, on lines this change does not touch (the sections' load effects).
- **Backend, full:** 3217 passed, 12 skipped, 0 failed, in 243 files. This change does not touch the backend; the run confirms that.
- **Backend checks:** typecheck clean, lint clean.

### New or rewritten tests

- **Player** (`scene-clip-player.test.tsx`, `voice-over-player.test.tsx`):
  - one Play/Pause button with a tooltip;
  - no Stop at the start;
  - Stop shown while playing, and while paused or ended away from the start;
  - Stop calls `load()`, hides itself and focuses Play;
  - a new clip, or a new voice-over version, comes back not playing and with no Stop.
  - Also: Stop leaves the playing state even when the browser drops the `pause` event. That bug was found in Chrome and the test was written for it.
- **One open scene** (`components.test.tsx`):
  - opening scene 5 closes scene 2, and Hide details opens none;
  - a live update leaves the open scene alone;
  - `scrollIntoView({ block: "nearest" })` is called on the opened card;
  - the toggle shows "Details" / "Hide details" and keeps its names.
- **Opened scene** (`components.test.tsx`):
  - one picture: the clip with the image as its poster, or else the image;
  - `15 s` and `×1.16`;
  - Rebuild, its Clip only choice and Redo narration in one `.action-bar`, and Retry in it on a failed scene;
  - quiet downloads showing "Image" and "Video" with their full names;
  - a quiet Cancel.
- **Administrator page:**
  - "Edit", "Add", "Test connection", "Delete" and "Move" as visible labels, with the full accessible names;
  - "Active" right after the profile's name;
  - the charged test as a callout with "Send charged test" and "Cancel";
  - failed stages as `.row` items;
  - the active provider's source as text, not a badge.

### Existing tests changed (task 7.1)

- **Player:** a disabled Pause or Stop became an absent one. The accessible-naming test now presses Play to find Pause and Stop.
- **Values:** "Speed-adjustment factor in scene details" now expects `15 s` and `×1.16`.
- **Pictures:** "keeps exactly one player for the scene when its details are expanded" no longer expects a separate image.
- **Active providers:** the source is no longer a badge.
- **Names:** no accessible-name query changed, except the player's.

## Database State Verification

The tests use their own temporary databases. I checked the User's application database (`~/Library/Application Support/Vid4You/vid4you.sqlite`, used by the running app on port 3100) read-only, before and after the runs.

| Table | Before | After |
|---|---|---|
| runs | 9 | 9 |
| scenes | 208 | 208 |
| voice_overs | 9 | 9 |
| narration_takes | 7 | 7 |
| stage_attempts | 57 | 57 |
| scenes with `rebuild_count > 0` | 21 | 21 |

- **Checksum:** compared by row counts rather than by file checksum. The database runs in WAL mode, so the running app's checkpoints change the file's bytes without changing any row.
- **State restored:** not needed; nothing changed. The change is frontend only and sends no new request.

## Outcome

- **Step 8 status:** PASS
- **Blocking issues:** none
