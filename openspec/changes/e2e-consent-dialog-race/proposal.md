## Why

The browser E2E suite is intermittent under its 5 parallel workers. The telemetry consent dialog ("Help improve Vid4You") can open a moment after the page loads; four specs check for it with `isVisible({ timeout })`, which does not wait, so they go on while the dialog is open. The form behind the open dialog takes no input, every `fill` leaves the Title empty, and the spec fails (after 90 s when it retries). Seen on UAT on 2026-12-21: 3 of 14 full runs failed, each in a different spec (`main-flow`, `narration-redo`, `final-video-build-progress`); the same specs passed 16 of 16 times when run alone. The new specs (`script-brief-draft`, `anthropic-reasoning-provider`) wait for the dialog and never failed.

A second source showed once the first was fixed: the three specs that play media (`scene-clips`, `voice-over-player`, `narration-redo`) wait only the default 5 s for `currentTime` to pass 0.1 to 0.5 s. When they run together on the 5 workers the playback starts late (0.02 s after 5 s) and the poll times out. It failed in 2 of 11 full runs after the dialog fix.

## What Changes

- One shared E2E helper that opens the start form: it loads the page, waits for the consent dialog, answers "Not now", and returns the form once no dialog is open.
- `main-flow`, `narration-redo`, `scene-rebuild-clip-only` and `final-video-build-progress` use it.
- The playback polls in those three specs wait up to 20 s for the time to advance (they return as soon as it does), instead of the default 5 s. The assertions and thresholds are unchanged.
- No change to the application, its tests other than E2E, or the dialog handling of `voice-over-player` and `scene-clips` (they already dismiss it inside a retry).

## Non-goals

- Changing when the app opens the dialog.
- Making the E2E suite faster or running it with fewer workers.

## Impact

- `e2e/support/openStartForm.ts` (new) and four specs under `e2e/tests/`. Docs: none beyond a line in `docs/frontend-standards.md` if it describes the E2E conventions.
