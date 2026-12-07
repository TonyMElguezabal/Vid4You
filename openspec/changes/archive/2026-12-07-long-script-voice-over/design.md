## Context

`createElevenLabsVoiceProvider` makes one `with-timestamps` request with the whole script. The voice phase records one attempt, probes and levels the returned MP3, and stores it with the raw character timestamps. Timestamps are accepted only if their characters reproduce the script exactly (`checkTimestamps`, `exact`). On a non-OK answer the adapter keeps only the HTTP status.

Constraints: `session-phase-progress`, `stage-retry-policy` and `stage-diagnostics` forbid raw provider error codes and messages in anything the session exposes.

## Goals / Non-Goals

**Goals:** any script length the time limit allows gives one voice-over; scripts within the limit are untouched; known refusals explain themselves.

**Non-Goals:** per-model limits, per-part retry or persistence, request stitching by request id, frontend changes.

## Decisions

1. **Split inside the ElevenLabs adapter.** `synthesize()` still takes the whole text and returns one audio plus one alignment, so the phase, attempt records, retry policy, request slot, levelling and billing do not change. Alternative: parts as separate attempts in the phase — needs new records and recovery rules for no User-visible gain.
2. **Limit: 10,000 characters** (`text.length`), the documented figure for the model in use. `ponytail:` one constant for every model; move it to the voice profile if a model with a lower limit is configured. Some 10,750-character scripts succeeded in one request; they will now be split, which is the safe side.
3. **Where to cut.** While the rest exceeds the limit: target = rest ÷ ceil(rest ÷ limit). Take the paragraph break nearest the target within [80 % of target, limit]; failing that a sentence end, then whitespace, then the limit. Parts are slices, so joined they equal the text. Similar-sized parts avoid a short tail that sounds different.
4. **Context.** Each part carries `previous_text` / `next_text` from the neighbouring text (up to 1,000 characters, cut at a word), the same way narration takes do. The helpers move out of `narrationTake.ts` so both use them. A caller's own context applies to the outer edges.
5. **Sequential requests**, in order. The attempt keeps its one request slot, and the provider's concurrency limit is respected.
6. **Joining.** ffmpeg decodes each part, concatenates the samples and encodes one MP3 at the bitrate in `outputFormat`. Each part's timestamps are shifted by the decoded duration of the parts before it, and first capped at their own part's duration: a few milliseconds past the end would otherwise make the next part's starts go backwards and the whole set unusable. Alternative: concatenating the MP3 bytes — no re-encode, but headers and encoder padding make the duration and offsets drift. One extra lossy generation is accepted.
7. **All or nothing.** The first failed part ends the call with that part's classification. If any part lacks timestamps the result has none, and the existing forced-alignment path applies. The result's request id is the last part's.
8. **Refusal reason.** On a non-OK answer the adapter reads only `detail.status` or `detail.code`, accepted when it matches `^[a-z0-9_]{1,64}$`. Known codes add a fixed sentence of ours to the reason: `max_character_limit_exceeded` (script too long), `quota_exceeded` (not enough character credits), `voice_not_found` (configured voice not available), `invalid_api_key` (key rejected). The code itself is returned as `providerCode` and logged with the attempt or take; it never enters the cause. Classification stays by HTTP status. Alternative: show the raw code on screen — rejected, it reverses three specs.

## Risks / Trade-offs

- [Audible join: tone or pause differs] → cut at paragraphs, send context, listening check before archiving.
- [Time limit of 600 s covers all parts] → about 150 s per 10,000 characters was measured, so roughly 35,000 characters fit.
- [A retry pays again for parts that had succeeded] → accepted; noted in the proposal.
- [The cause was inferred, not read from the provider] → decision 8 records the code next time.

## Migration Plan

No data change. Failed sessions can be created again with the original script. Rollback: revert the change.
