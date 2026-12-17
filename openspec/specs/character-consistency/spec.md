# character-consistency Specification

## Purpose
Keep each recurring character looking the same across a session's images: the session's cast, and what is added to every image request from it.
## Requirements
### Requirement: A session records its cast at decomposition

A successful decomposition SHALL store the session's cast, a list of characters each with a name, a visual description and whether it is the main character, together with the scenes, and SHALL include it in `generated-texts.json`. An answer without a cast list, with an empty name or description, with two characters of the same name, or with more than one main character SHALL be `invalid_output` and register no scene. An empty list is valid.

#### Scenario: Cast stored with the scenes

- **WHEN** the provider answers with Warry (main), Marcus and Maya and one instruction pair per fragment
- **THEN** the session holds those three characters and `generated-texts.json` lists them

#### Scenario: Two main characters

- **WHEN** the provider marks two characters as main
- **THEN** the result is `invalid_output` and no scene is registered

### Requirement: An image request describes the characters its instruction names

For a session with a cast, each image request SHALL consist of the scene's current `IMAGE` instruction followed by the description of every cast member whose name appears in it as a whole word outside quoted text, except the main character of a session with a reference image. Only the reference sentence and the text sentence of `on-screen-text` MAY follow. The same character SHALL be described identically in every request. The stored instruction SHALL NOT change.

#### Scenario: Two secondary characters

- **WHEN** an instruction names Marcus and Maya
- **THEN** the request carries both stored descriptions and no other character's

#### Scenario: Name only inside on-image text

- **WHEN** an instruction mentions Warry only inside `'Wealthy Warry'`
- **THEN** Warry's description is not added

#### Scenario: Corrected instruction

- **WHEN** the User corrects an instruction, replacing Marcus with Maya, and the scene is generated
- **THEN** the request describes Maya and not Marcus

#### Scenario: Retry, rebuild and restart

- **WHEN** a scene's image is requested again by a retry, a rebuild or restart recovery
- **THEN** the same additions are applied to the scene's current instruction

### Requirement: The reference image is tied to the main character

When a session has a reference image and its cast has a main character, each image request SHALL say that the reference shows the main character and SHALL NOT carry that character's text description. If the main character is in the picture it SHALL say to draw them exactly like the reference. If the main character is in the picture with others, it SHALL say the others must not take that face, hair or clothing. If the main character is not in the picture, it SHALL say to use the reference for illustration style only and not to draw that character. Without a main character the request SHALL say nothing about the reference.

#### Scenario: Main character alone

- **WHEN** an instruction names only Warry in a session with a reference
- **THEN** the request says to draw Warry exactly like the reference and carries no description of Warry

#### Scenario: Main character without a reference

- **WHEN** an instruction names Warry in a session without a reference
- **THEN** the request carries Warry's stored description

#### Scenario: Main character with two others

- **WHEN** an instruction names Warry, Marcus and Maya in a session with a reference
- **THEN** the request says the reference shows Warry only and that Marcus and Maya are different people

#### Scenario: Main character absent

- **WHEN** an instruction names only Marcus in a session with a reference
- **THEN** the request says Warry is not in the picture and the reference is for style only

#### Scenario: No main character

- **WHEN** no cast member is marked as main
- **THEN** the request has no sentence about the reference

### Requirement: Sessions without a cast are unchanged

A session created before casts existed SHALL send its `IMAGE` instruction exactly as stored. A session whose cast is empty SHALL add no character or reference text; only the text sentence of `on-screen-text` MAY follow its instruction.

#### Scenario: Earlier session rebuilt

- **WHEN** a scene of an earlier session is rebuilt
- **THEN** the image request's prompt equals the stored instruction

### Requirement: Character descriptions are not logged

No log line SHALL contain a character's description.

#### Scenario: Decomposition and image generation

- **WHEN** a session with a cast is decomposed and generates its images
- **THEN** no log record contains a description


### Requirement: The decomposition rules keep the main character in every image

The rules sent with the script SHALL state, with priority over how the script presents its people, that the main character the creative direction names anywhere (channel name, character rules, scene format) is the main character even when the script is about someone else; that they are listed first in `characters` with `main` true, even when the direction gives no description; that they are drawn in every `image` instruction, guiding or helping the other characters rather than leaving those alone; and that a person the script is about is a secondary character. When the request has a creative direction, a system message after the scenes SHALL repeat this rule. The rules SHALL NOT name a character and SHALL NOT change the video instruction.

#### Scenario: Main character named without a description

- **WHEN** the creative direction names Warry as the main character and describes nobody
- **THEN** the system message tells the model to list Warry first as main and to draw him in every image with the others

#### Scenario: Script about another person

- **WHEN** the script tells the story of a named person and a creative direction names a main character
- **THEN** the rules say that person is a secondary character and the main character still appears in every image

#### Scenario: Reminder only with a creative direction

- **WHEN** the request has a creative direction
- **THEN** the last message is a system message repeating the main-character rule
- **WHEN** the request has none
- **THEN** the last message is the user message
