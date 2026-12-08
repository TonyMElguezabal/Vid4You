## MODIFIED Requirements

### Requirement: The decomposition request carries the run's style as separate creative direction

The reasoning request that writes the `IMAGE` and `VIDEO` instructions SHALL be built from the run's snapshot. With a non-empty snapshot, the messages SHALL be, in order: a `system` message holding the style inside a delimited block labelled as creative direction from the user; a `system` message holding the fixed contract followed by a rule that the contract wins on any conflict with the creative direction; and the unchanged `user` message. With an empty snapshot, the messages SHALL be the contract `system` message without that rule, then the `user` message. The contract SHALL ask for the cast (each recurring character once, with a fixed visual description and at most one main character), for characters to be referred to by name without repeating their descriptions, and for no real person to be depicted.

The first decomposition, a manual retry of a failed decomposition, and restart recovery SHALL all use the run's snapshot, never the current setting.

#### Scenario: Empty style sends only the contract

- **GIVEN** a run whose snapshot is empty
- **WHEN** the session is decomposed
- **THEN** the request has the contract `system` message, with the cast rules and no creative-direction message, then the `user` message

#### Scenario: Style block precedes the contract

- **GIVEN** a run whose snapshot is "Warry, a 2D cartoon caricature in a navy suit"
- **WHEN** the session is decomposed
- **THEN** the request has the creative-direction `system` message containing that text first, then the contract `system` message with the conflict rule, then the `user` message

#### Scenario: Retry uses the snapshot, not the current setting

- **GIVEN** a session created with "style A" whose decomposition failed, and the prompt now saved as "style B"
- **WHEN** the decomposition is retried
- **THEN** the retry's request contains "style A" and not "style B"

#### Scenario: Recovery after a restart uses the snapshot

- **GIVEN** a session created with "style A" whose decomposition was interrupted by a restart, and the prompt now saved as "style B"
- **WHEN** the decomposition resumes
- **THEN** the request contains "style A" and not "style B"

### Requirement: The pipeline contract wins over the style text

The count and shape checks on the reasoning provider's answer SHALL apply whatever the style says. A style that asks to merge, skip or split sentences, or to answer in plain text, SHALL NOT change the checks: an answer without a valid cast list and exactly one non-empty `{ image, video }` pair per fragment, in order, is `invalid_output` and registers no chunk.

#### Scenario: Style asking for merged scenes

- **GIVEN** a style prompt "merge short ideas and skip fillers" and a script of 5 fragments
- **WHEN** the provider answers with 3 pairs
- **THEN** the result is `invalid_output` and no chunk is registered

#### Scenario: Style asking for plain text

- **GIVEN** a style prompt "answer as ID/PROMPT/IMAGE/VIDEO lines"
- **WHEN** the provider answers with text that is not the JSON object
- **THEN** the result is `invalid_output`
