# on-screen-text Specification

## Purpose
Keep the text in generated images to what was asked for: a short headline and labels, quoted, with figures from the script, and no other lettering.
## Requirements
### Requirement: Image instructions ask for explanatory, quoted text

The decomposition request SHALL, with or without a visual style, tell the reasoning provider to: ask in each image for one short headline in large bold letters across the top and up to three short labels of one to six words, each in single quotes; write numbers as digits with the value the script states and never one it does not state; show both sides of a comparison with their figures; place labels flat and horizontal on empty background; draw every person the comparison or story involves; ask for no name tags; describe every other paper, screen, sign and cover as blank or showing only simple lines and icons; and keep the picture clean and uncluttered, light unless the creative direction asks otherwise.

#### Scenario: Contract sent

- **WHEN** a session is decomposed, with or without a style
- **THEN** the system message carries the text rules

### Requirement: Image requests forbid other lettering

For a session decomposed under those rules, each image request (first, retry, correction, rebuild, restart recovery) SHALL end with `Write only the quoted words and numbers, large and bold, without the quotation marks, each fully visible, flat and horizontal. Do not write character names as tags. No other lettering anywhere.`, whether or not the session has a cast. A session decomposed earlier SHALL NOT carry it. The stored `IMAGE` instruction SHALL NOT change.

#### Scenario: New session

- **WHEN** a scene's image is requested for a session decomposed under the rules
- **THEN** the prompt ends with the sentence and the stored instruction does not contain it

#### Scenario: Earlier session

- **WHEN** a scene of a session decomposed earlier is rebuilt
- **THEN** the image prompt does not contain the sentence

