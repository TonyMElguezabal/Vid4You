# Step 6 Report - Manual Endpoint Testing

- Date: 2026-12-05
- Change: long-script-voice-over

## Setup
Backend from source on port 3199 with its own `DB_PATH`, `PROJECTS_ROOT` and key file in a temporary folder, stub decomposition, moderation, image, video and assembly, and a preload that answered every non-local request itself. Nothing was sent outside the machine.

## `POST /sessions` with 11,352 characters, then `GET /sessions/:id`
- Two requests: 5,690 characters (ending at a paragraph break, `next_text` 994) and 5,662 (`previous_text` 997).
- Session: voice-over `complete`, duration 9.98 s (two 5 s parts), native timestamps available, one attempt.
- Stored timestamps reproduce the script exactly, starts never go backwards, last end 9.889 s.

## `POST /sessions` with a refused script, then `GET /sessions/:id`
- State `failed`, cause: "The voice-over could not be generated: the voice provider answered HTTP 400: the script is longer than the voice provider accepts. The script is unchanged."
- The session read held neither the raw code nor the provider's message; the log line had `providerCode: max_character_limit_exceeded`.

## Cleanup
Server stopped and the temporary folder deleted.
