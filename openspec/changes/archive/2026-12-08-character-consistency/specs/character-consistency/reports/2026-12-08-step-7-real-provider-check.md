# Step 7: check with real providers

## Setup

One decomposition of a real 55-scene script with the shipped adapter, the current `/admin` style (3,018 characters, no
description of Warry's looks) and the current reference image. Then scenes 8, 12, 13 and 44, each generated twice:
with the shipped composition, and with a trial variant that leaves out the main character's description.

## Decomposition

- Eight characters, one `main` (Warry), generic descriptions for the people who stand in for real or unnamed ones.
- Names were used in the instructions; every scene named Warry, so "reference main absent" was not exercised.

## Images

- **Shipped composition: failed.** The reasoning model never sees the reference image and the style does not describe
  Warry, so it invented a 35-year-old man in a teal sweater. All four images drew that man; Warry was gone.
- **Variant without the main character's description:** all four images drew Warry as in the reference.
- Marcus, Maya and the two relatives matched their descriptions in both variants.
- Unrequested and misspelled text still appears (JOS-284).

## Status

Design Decision 4 was changed: with a reference image the main character's description is not sent. The shipped
composition now produces exactly the four prompts of the variant above, so those images are its result. Full suite
re-run: 3282 passed, 11 skipped; typecheck and lint clean. User's verdict on the images: characters are consistent.
