## MODIFIED Requirements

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
