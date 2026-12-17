## Context

`segmentScript` searches the groupings of units into fragments whose narrated duration is within the lower and upper bounds, with two exceptions: a whole script below the lower bound, and a sentence that cannot be split above the upper bound. A short ending after a long sentence has neither, so no grouping exists.

## Decisions

1. **Only the last fragment may be short.** The ending is the one place a short scene is natural ("See you in the next one"), and the only one where the fragment before cannot absorb it. A short fragment in the middle can always join its neighbour or the clause split of §6.1.1 handles it.
2. **A last resort, not a preference.** The search counts the groupings that use the exception and compares that count first, so a grouping that meets the bounds always beats one that does not. Scripts that divided before get the same scenes.
3. **A new flag, `closing-below-lower-bound`.** The existing `script-below-lower-bound` means the whole script and registration checks it with one fragment. A separate flag keeps both checks exact.
4. **Duration handling is unchanged.** The interval is shorter than the smallest admitted duration, so the clip request already asks for the smallest admitted duration and the speed factor already fits the clip to the narration.
5. **Among groupings that use the exception, the existing order decides** (fewest short endings, least total speed change), so the longest possible closing fragment wins.

## Risks

- A closing fragment of about 1 s would need a large speed-up. It is used only when no other grouping exists, and the speed-factor warning already records it.
