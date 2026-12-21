## MODIFIED Requirements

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

### Requirement: Sessions without a cast are unchanged

A session created before casts existed SHALL send its `IMAGE` instruction exactly as stored. A session whose cast is empty SHALL add no character or reference text; only the text sentence of `on-screen-text` MAY follow its instruction.

#### Scenario: Earlier session rebuilt

- **WHEN** a scene of an earlier session is rebuilt
- **THEN** the image request's prompt equals the stored instruction
