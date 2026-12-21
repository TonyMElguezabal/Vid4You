## ADDED Requirements

### Requirement: The decomposition rules keep the main character in every image

The rules sent with the script SHALL ask the reasoning model to list in `characters` the main character that the creative direction names, as main, even when the direction gives no description, to draw that character in every `image` instruction, and to have them guide or help the other characters rather than leave those alone. The rules SHALL NOT change the video instruction.

#### Scenario: Main character named without a description

- **WHEN** the creative direction names Warry as the main character and describes nobody
- **THEN** the system message tells the model to list Warry as main and to draw him in every image with the others

#### Scenario: Rules present without a creative direction

- **WHEN** the request has no creative direction
- **THEN** the same rules are in the system message
