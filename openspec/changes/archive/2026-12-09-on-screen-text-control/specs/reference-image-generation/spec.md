## MODIFIED Requirements

### Requirement: Requests without a reference do not change

When a session has no reference image snapshot, the image request SHALL use the text-to-image model and request shape, and SHALL carry no image. Its prompt SHALL be the scene's `IMAGE` instruction followed only by the character descriptions of `character-consistency` and the text sentence of `on-screen-text`, and nothing about a reference.

#### Scenario: No reference

- **WHEN** a scene's image is requested for a session decomposed before casts existed and without a snapshot
- **THEN** the request body and model equal those of the text-to-image request, with the instruction as its prompt

#### Scenario: No reference, with a cast

- **WHEN** the instruction names a cast member in a session without a snapshot
- **THEN** the prompt carries that description and says nothing about a reference image
