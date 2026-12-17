## MODIFIED Requirements

### Requirement: An invalid decomposition is a decomposition failure

The system SHALL refuse to register a decomposition that is invalid, and SHALL record it on the session as a failure of the decomposition phase, attributed to the system and not to the User's script. A decomposition is invalid when it has no fragments, when a fragment's text is empty, when a fragment's narrated duration is outside the §6.1 bounds other than the §6.1.1 exceptions (a closing fragment below the lower bound is one only when it is the last fragment and joining it to the fragment before it would exceed the upper bound), when the fragments joined in order do not reconstruct the locked script apart from whitespace, or when the generated instructions are missing, empty, or not exactly one pair per fragment. A refused decomposition SHALL leave the session with no chunks.

#### Scenario: A fragment's duration violates the bounds

- **GIVEN** fragments where one lasts 3 seconds with no exception flag
- **WHEN** registration is attempted
- **THEN** no chunk is registered
- **AND** the session has a failure with phase `decomposition`
- **AND** the recorded cause does not attribute the failure to the User's script

#### Scenario: The §6.1.1 exceptions are accepted

- **GIVEN** either a single fragment below the lower bound flagged `script-below-lower-bound`, or a fragment above the upper bound flagged `unsplittable-sentence`
- **WHEN** registration is attempted
- **THEN** the chunks are registered

#### Scenario: The fragments do not reconstruct the script

- **GIVEN** fragments whose texts, joined in order, differ from the locked script beyond whitespace
- **WHEN** registration is attempted
- **THEN** no chunk is registered
- **AND** the session has a failure with phase `decomposition`

#### Scenario: The generated instructions are incomplete

- **GIVEN** a reasoning response with fewer instruction pairs than fragments, or an empty instruction
- **WHEN** registration is attempted
- **THEN** no chunk is registered
- **AND** the session has a failure with phase `decomposition`

#### Scenario: The reasoning provider fails

- **GIVEN** the reasoning provider answers with an error
- **WHEN** registration is attempted
- **THEN** no chunk is registered
- **AND** the session has a failure with phase `decomposition`, retryable unless the error is a client error other than 408 or 429

#### Scenario: The session reports the failure

- **GIVEN** a session whose decomposition failed and which has no chunks
- **WHEN** the session is read
- **THEN** its state is `failed` with failed phase `decomposition`

#### Scenario: A short closing fragment that cannot join the one before it

- **GIVEN** fragments whose last lasts 4.6 s, flagged `closing-below-lower-bound`, after one that lasts 12.5 s, with a 15 s upper bound
- **WHEN** registration is attempted
- **THEN** the chunks are registered

#### Scenario: A short fragment that is not the last

- **GIVEN** fragments where the second of three lasts 3 s and is flagged `closing-below-lower-bound`
- **WHEN** registration is attempted
- **THEN** no chunk is registered and the session has a failure with phase `decomposition`

