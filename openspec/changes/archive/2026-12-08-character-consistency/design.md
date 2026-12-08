## Context

One reasoning request writes the `IMAGE` and `VIDEO` instructions for all scenes. With a visual style, the contract asks it to repeat each recurring character's full description in every instruction; in the measured session 32 of 33 instructions naming a secondary character did not. The reasoning model never sees the reference image, and the image request sends the image without saying what it shows.

## Goals / Non-Goals

**Goals:** every image request that draws a character carries the same description; the reference image is tied to the main character only; corrections, retries, rebuilds and restarts behave the same.

**Non-Goals:** identical faces across images (faces still vary with text descriptions), on-image text, video requests, a reference image per character, consistency across videos beyond what the visual style describes, a UI for the cast.

## Decisions

1. **The model lists the cast once; code inserts the descriptions.** Alternative: keep asking the model to repeat them. Rejected: that is today's rule and it is not followed.

2. **Who is in a picture is read from the instruction's text.** A cast member is in the picture when their name appears, as a whole word, in the instruction being sent, outside quoted text. Quoted text is what is written in the image, so `'Wealthy Warry'` or a card reading `'Marcus'` does not count. The contract tells the model to refer to characters by exact name and to name nobody who is not drawn.
   Alternative: a per-scene `characters` list stored on each scene. Rejected: it needs another column and a validation rule, and it goes stale when the User corrects the instruction (removing a character from the text would still send their description).

3. **Composition happens when the image request is built**, in a pure function in `promptComposition.ts`, called from the one image launch path. The stored instruction is never rewritten, so retry, correction, rebuild and recovery need no code of their own.

4. **Sent prompt**, parts separated by blank lines, only those that apply:
   - the instruction;
   - `Characters in this picture, drawn exactly like this:` then `<name>: <description>` per character, in cast order. With a reference image the main character is left out of this list: the image is their only description (omitted when nobody else is in the picture);
   - with a reference image and a main character who is in the picture: `The reference image shows <main> only: draw <main> exactly like it.` and, when others are in it, `<others> are different people: never give them <main>'s face, hair or clothing.` With a single other character it reads `<other> is a different person: never give them …`.
   - with a reference image and a main character who is not in the picture: `The reference image shows <main>, who is not in this picture. Use it for illustration style only: do not draw <main>, and give nobody that face or clothing.`
   Without a main character in the cast nothing is said about the reference, because it may not be a person.
   Why the main description is left out: the reasoning model never sees the image, so with a style that does not describe the main character it invents one, and that text overrides the picture. Measured on 2026-12-08: the reference character was drawn in 0 of 4 images with an invented description and 4 of 4 without it. Alternative: show the image to the reasoning model; rejected as more work, a costlier request and a description that can still drift.

5. **One column, `runs.character_cast`** (JSON `[{name, description, main}]`, `NULL` for earlier sessions), written in the same transaction as the scenes. Nothing else writes it. `NULL` or empty means the instruction is sent unchanged.

6. **Contract text** replaces the "repeat the full description" rule and is always sent, with or without a style: list every recurring character once with a fixed visual description (age, skin, hair, face, clothing); keep a description given in the creative direction, invent the others and make them clearly different; mark at most one character as main, the one the creative direction presents as such; in `image`, refer to characters by exact name, do not repeat descriptions, name only characters who are drawn, and draw a person the fragment talks about as a person; never depict a real person.

7. **Invalid cast is `invalid_output`** (retryable, as today): missing `characters` array, empty name or description, two entries with the same name, or more than one main. An empty array is valid.

8. **Descriptions are not logged**, like the style text.

## Risks / Trade-offs

- [A name is used unquoted as a label] → that character's description is sent though not drawn. The contract forbids it; the User can correct the instruction.
- [The trial images also carried a text rule, which is not shipped here] → a real-provider check before release (tasks step 7).
- [The model marks the wrong main character] → the reference sentence names the wrong person. Mitigation: the style should name and describe the main character.
- [A style describes the main character differently from the reference image] → the image wins in the picture, because that description is not sent.
- [The reference image is not of the main character] → the character is drawn like whatever it shows, as the sentence says.

## Migration Plan

Migration 29 adds the nullable column. Rollback: the previous build ignores it.
