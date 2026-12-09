## Context

The reasoning model writes image instructions that name many labels, titles and captions; the image model then adds more. Neither image model has a `negative_prompt`. A text rule added only to the image prompt (JOS-283 trials) cut extra text but raised garbled lettering, because the instruction itself still asked for a lot of text.

Tests of 2026-12-08, judged by eye:

| Variant (`seedream/v5/pro/edit` unless named) | Result |
| -- | -- |
| Today's prompts | extra text in 4 of 4, misspelled in 1 |
| Today's prompts on `nano-banana-2/edit` and `gpt-image-2/edit` | spelled well, still extra text |
| At most 3 quoted strings | clean, but too bare to explain the scene (User) |
| Headline and 3 to 5 labels | headlines correct; broken labels in 3 of 5 |
| Headline and up to 3 flat labels, whole script in one request | headlines and labels correct in 5 of 5; unasked name tags in 2, one misspelled |

In the same video's 55 clips, 16 added or changed words or numbers. Some captions repeat words of the `VIDEO` instruction ("the raise created little additional saving" appeared garbled on screen). Explanatory instructions were not clearly more likely to fail (7 of 22 against 9 of 33).

Video tests of 2026-12-08 on the User's provider (Viggle H3): three full-length clips that had invented text were redone with three wordings. A "add no new words, people or speech bubbles" sentence: 3 of 3 still invented something. A fixed "nobody talks" instruction plus that sentence: 3 of 3. "The picture stays exactly the same" with a camera push-in: 1 of 3, and the push-in cut off text. In all three original clips the `VIDEO` instruction asked to reveal something or named words or figures, and those showed up as invented captions.

Both final rules were then tested together on two real scripts (six scenes). Images: headline, labels and figures correct in 5 of 6, no name tags; the sixth, a busy collage, lost one label and garbled two. Clips: characters talked, gestured and walked in all; 3 of 6 still gained invented words or numbers, and in 2 of 6 original text faded out. The instructions followed the video rule, so it showed no benefit and was dropped.

## Goals / Non-Goals

**Goals:** images show the intended text and little else; correction, retry, rebuild and restart behave the same.

**Non-Goals:** guaranteed spelling or values, overlaying text in the app, changing models, a setting for the text limit, any change to video instructions or video requests.

## Decisions

1. **Both the contract and the prompt sentence are needed.** The contract decides what is written; the prompt sentence stops the image model adding to it. Alternative: change image model. Rejected: both candidates add more text, and one changes the drawing style.

2. **Contract text**, always sent after the cast rules: in `image`, explain the point of the fragment with words: one short headline in large bold letters across the top and up to three short labels of one to six words, each in single quotes; write numbers as digits with exactly the value the script states, never one it does not state, and show both sides of a comparison with their figures; place each label flat and horizontal on empty background, never on, behind or along an object; draw every person the comparison or story involves, even if the fragment names only one; ask for no name tags; describe every other paper, screen, sign and cover as blank or showing only simple lines and icons; keep the picture clean and uncluttered, and light unless the creative direction asks otherwise. The existing "these rules win" sentence covers a style that asks for more text.

3. **Image sentence**, the last part of the composed prompt, after the character and reference parts, also when the cast is empty: `Write only the quoted words and numbers, large and bold, without the quotation marks, each fully visible, flat and horizontal. Do not write character names as tags. No other lettering anywhere.`

4. **Only sessions decomposed under the contract get the image sentence.** Older instructions name text without quoting it, so the sentence would remove wanted text. Migration 30 adds `runs.quoted_text INTEGER NOT NULL DEFAULT 0`, set to 1 in the transaction that registers the scenes. Alternative: infer it from `character_cast`. Rejected: sessions already created with a cast were not given the contract.

5. **The image sentence is composed at submission** in `promptComposition.ts`, as for characters. Nothing stored changes.

## Risks / Trade-offs

- [Name tags and both figures of a comparison are new rules, not tested] → tasks step 7.
- [Labels can come out small] → check in step 7.
- [A User corrects an instruction with unquoted text] → that text may be left out. Quoting it fixes it; documented in the PRD.
- [Clips still invent text] → accepted; the User rebuilds the clip.
- [A busy picture garbles its small labels (1 of 6 tested)] → the User corrects or rebuilds the scene.
- [Small samples: 5 images per variant] → step 7.

## Migration Plan

Migration 30 adds the column with default 0, so existing sessions send the same image prompts. Rollback: the previous build ignores it.
