# Step 4: unit tests and check on the failed script

## Unit tests

- `test/script-segmentation.test.ts`: the 12.5 s + 3.4 s + 1.2 s ending divides as `[1] [2 3]` with `closing-below-lower-bound` on the last fragment (4.6 s); a lone 2 s sentence after 14 s stands as the closing fragment; the longest closing fragment wins; five scripts that already divided keep an unflagged grouping; a short sentence in the middle (14, 2, 2, 14) is still refused. The brute-force oracle was updated with the same rule and agrees on 400 random scripts.
- `test/scene-registration.test.ts`: the flag on the last fragment registers and requests the smallest admitted duration; the flag on a fragment that is not last, and a short closing fragment without the flag, are refused as decomposition failures.
- Full suite, typecheck and lint: see the result in the final report of this change.

## Check on the failed script

Script "I Stopped Saving After Coast FIRE" (154 sentences, 594.2 s of narration, video bounds 5-15 s). Before: `no grouping of the script's units satisfies the duration bounds`. After: 51 fragments, shortest 4.55 s, longest 14.94 s; the only flagged fragment is the last one, "This is education, not financial advice. See you in the next one." No database access: the stored timings were read-only.
