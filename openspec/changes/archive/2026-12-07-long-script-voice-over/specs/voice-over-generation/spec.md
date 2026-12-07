## MODIFIED Requirements

### Requirement: The locked script is sent to the provider unaltered

The text sent to the voice provider SHALL be identical to the session's stored script: in one request when it fits in one, otherwise in consecutive parts that joined in order are identical to it. The voice, quality and speed SHALL be the hardcoded values, and the language SHALL be the session's selected language. The system SHALL NOT trim, summarise or rewrite the script to fit a provider restriction. Every request SHALL ask the voice provider to always normalise numbers, currency, percentages and dates when reading the script aloud, so that figures are spoken in full words.

#### Scenario: A script is sent for narration

- **WHEN** the voice request for a session with a script of 10,000 characters or fewer is built
- **THEN** one request carries text identical to the session's stored script
- **AND** the voice, quality and speed are the hardcoded values
- **AND** the language is the session's selected language

#### Scenario: A very long script is sent

- **WHEN** a session whose script is far longer than the 1500-word reference is narrated
- **THEN** the texts sent, joined in order, are the complete script, unaltered

#### Scenario: A script with figures is sent for narration

- **WHEN** the voice request is built for a script that contains amounts such as `$2,640` or `$2,512.80`, percentages such as `20%`, or ordinals such as `7th`
- **THEN** the request asks the provider to always normalise the text
- **AND** the text it carries still contains those figures exactly as stored

## ADDED Requirements

### Requirement: A long script is narrated in parts and stored as one voice-over

A script longer than 10,000 characters SHALL be sent in consecutive requests of at most 10,000 characters each, cut at a paragraph break where possible, otherwise at a sentence end, otherwise between words. Each request SHALL carry the neighbouring script text as context. The requests SHALL be sent one at a time, within one voice attempt. The returned audio SHALL be joined in order into one MP3, and each part's timestamps SHALL be shifted by the duration of the audio before it, so that they cover the whole script on the joined timeline.

#### Scenario: A script over the limit

- **WHEN** a session with a script of 11,352 characters is narrated
- **THEN** two requests are sent, each of at most 10,000 characters, the first ending at a paragraph break
- **AND** one MP3 is stored, with the duration of both parts together
- **AND** its timestamps' characters reproduce the script exactly and their starts never go backwards
- **AND** one voice attempt is recorded

#### Scenario: A script exactly at the limit

- **WHEN** the script has exactly 10,000 characters
- **THEN** one request is sent and its audio is not re-encoded by joining

#### Scenario: A later part fails

- **WHEN** the second part is refused or fails
- **THEN** the attempt fails with that failure's classification and cause
- **AND** no MP3 is stored

#### Scenario: A part has no timestamps

- **WHEN** any part is returned without timestamps
- **THEN** the voice-over records that native timestamps are not available

#### Scenario: The parts cannot be joined

- **WHEN** every part succeeds but the media tool cannot join them
- **THEN** the attempt fails with a cause that says the audio could not be joined
- **AND** no automatic retry is made and no MP3 is stored

### Requirement: A refused voice request says why in plain words

When the voice provider refuses a request with a recognised error code (script too long, not enough character credits, voice not available, key rejected), the failure cause SHALL include a plain-language explanation written by the application. The provider's error code SHALL be logged with the attempt or narration take. The raw code, the provider's message and its response body SHALL NOT appear in the cause or in anything the session exposes.

#### Scenario: A recognised refusal

- **WHEN** the provider answers HTTP 400 with the code `max_character_limit_exceeded`
- **THEN** the cause names HTTP 400 and says the script is longer than the voice provider accepts
- **AND** the log records `max_character_limit_exceeded`
- **AND** the cause does not contain the code or the provider's message

#### Scenario: An unrecognised or unreadable refusal

- **WHEN** the provider's error answer has an unknown code, no code or is not JSON
- **THEN** the cause names only the HTTP status
- **AND** the classification by HTTP status is unchanged
