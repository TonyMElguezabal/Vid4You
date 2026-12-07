## Why

A script longer than the voice provider accepts in one request fails with only "the voice provider answered HTTP 400". On 2026-12-05 two sessions with 11,352 and 11,368 characters failed this way, and the same script cut to 9,540 characters succeeded. ElevenLabs documents 10,000 characters per request for `eleven_multilingual_v2`. The User had to guess the cause and shorten the script by hand.

## What Changes

- A script over 10,000 characters is narrated in several requests, cut at paragraph or sentence ends. The parts are joined into the session's one MP3 and their timestamps shifted onto its timeline. A script of 10,000 characters or fewer is sent exactly as today.
- **BREAKING** (product rule): the rule that the script is never split to fit a provider restriction is replaced. The script is still never altered: the parts joined are the stored script, character for character.
- A refused voice request says why in plain words when the provider's error code is a known one. The raw code is written to the log. The provider's message and response body are still not read into either.

Non-goals: limits per model (one limit for all voice models), resuming a half-finished long script from the failed part, and any change to narration takes (at most 2,500 characters).

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `voice-over-generation`: long scripts are narrated in parts; refusals carry a plain-language reason.

## Impact

- `backend/src/voiceProvider.ts` (ElevenLabs adapter), a new module for cutting and joining, `voiceOverPhase.ts` and `narrationTake.ts` (log the code).
- `docs/PRD.md` §4.2 area. No API, database, frontend or dependency change (ffmpeg is already bundled).
- Cost: billed characters are unchanged on success. A retry after a failed later part pays again for the earlier parts.
