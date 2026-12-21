# script-draft Specification

## Purpose
Let the User describe a video in a brief and get a full draft script from a strong writing model, to edit and lock as any other script.

## ADDED Requirements

### Requirement: A brief produces a draft

`POST /script-drafts` SHALL accept a brief with a title, a topic, one to three tones, an optional tone note, a duration in minutes, an optional hook and a language, and SHALL answer 200 with the draft text, its word count and its estimated narrated seconds. A request SHALL NOT create a session, store anything or change the script of a session.

#### Scenario: A valid brief

- **WHEN** the User sends a title, a topic, the tones `calm-teacher` and `humorous`, 8 minutes and the language `en`
- **THEN** the answer is 200 with a draft, a word count equal to the draft's words, and estimated seconds at 150 words per minute
- **AND** no session exists afterwards

### Requirement: An invalid brief is refused before any provider call

The system SHALL refuse a brief with status 422 naming the field, and SHALL NOT call the writer, when the title or the topic is empty, the title is over 200 characters, the topic or the hook is over 1,000, the tone note is over 300, no tone is given, more than three are given, a tone is repeated or not listed, the duration is not a whole number from 2 to 20, or the language is not supported.

#### Scenario: Duration out of range

- **WHEN** the brief asks for 25 minutes
- **THEN** the answer is 422 naming `durationMinutes` and the writer is not called

#### Scenario: Unknown tone

- **WHEN** the brief names a tone that is not listed
- **THEN** the answer is 422 naming `tones`

#### Scenario: Too many tones

- **WHEN** the brief names four tones
- **THEN** the answer is 422 naming `tones` and the writer is not called

### Requirement: The writer is told what makes a script worth watching

The request to the writer SHALL carry rules asking for a hook in the first lines and no greeting; the User's hook as the opening idea when given, and a hook the writer invents when not; an open loop about every 45 seconds; a named, relatable fictional person and story for each main point; plain spoken prose in paragraphs with no markdown, headings, lists, stage directions, scene labels, emojis or music cues; no invented statistics, studies, quotes or news; no claims about real named people; the language of the brief; and only the script as the answer. It SHALL carry the target length of the duration in minutes times 150 words, the label of each chosen tone, an instruction to blend them into one consistent voice, and the tone note.

#### Scenario: Hook given

- **WHEN** the brief has the hook "What if retiring early cost you the thing you retired for?"
- **THEN** the writer's request contains that hook as the opening idea

#### Scenario: No hook

- **WHEN** the brief has no hook
- **THEN** the writer's request asks for a hook the writer invents, and contains no hook text

#### Scenario: Target length

- **WHEN** the brief asks for 8 minutes
- **THEN** the writer's request asks for about 1,200 words

### Requirement: The writer is Claude Sonnet 5.5 with a key from the local environment

The draft SHALL be written by the model recorded in the settings, `claude-sonnet-5-5`, through the vendor's own host, with the key `ANTHROPIC_KEY` read from the local environment or the local secrets file. The key SHALL NOT be read from the application database and SHALL NOT appear in any answer, log or file. A missing key SHALL be refused with status 503 naming the credential, not a value.

#### Scenario: Missing key

- **WHEN** `ANTHROPIC_KEY` is in neither the environment nor the secrets file
- **THEN** the answer is 503 saying the script writer needs `ANTHROPIC_KEY`

### Requirement: A failing writer is a plain refusal

A time limit, an unreachable provider, a provider error status or an answer with no text SHALL be refused with status 502 and a plain message, with no provider body. The request SHALL NOT be retried, and no session or file SHALL exist afterwards.

#### Scenario: Provider error

- **WHEN** the provider answers HTTP 529
- **THEN** the answer is 502 with a plain message that contains no provider detail

### Requirement: The brief and the draft are never logged

No log line SHALL contain the title, topic, tone note, hook or draft. A log line MAY contain the lengths of the brief fields and of the draft.

#### Scenario: A draft is written

- **WHEN** a draft is written
- **THEN** no log record contains any text of the brief or the draft

### Requirement: The form's options come from the backend

`GET /script-drafts/options` SHALL answer the listed tones, each with an id and a label, and the minimum and maximum duration in minutes, and the form SHALL use them instead of its own copy.

#### Scenario: Options

- **WHEN** the form asks for the options
- **THEN** it receives the tones `calm-teacher`, `storyteller`, `urgent-direct`, `humorous` and `motivational`, and the bounds 2 and 20

### Requirement: The start form offers an optional brief and keeps pasting unchanged

The start form SHALL offer an optional brief section above the script box with the topic, a tone picker where one to three tones can be ticked, an optional tone note, the duration and the optional hook, reusing the form's title and language. "Write draft" SHALL be available when the title, the topic and the language are filled in, SHALL be disabled while a draft is being written, and SHALL put the draft in the script box, showing the existing word count and estimate. When the script box already has text, the first click SHALL ask for confirmation and only the second SHALL replace it. A failure SHALL be shown in the form and SHALL leave the script box as it was. The form SHALL state that a draft uses the AI writer and costs money. A script pasted without using the brief SHALL start a project exactly as before.

#### Scenario: Draft into an empty script box

- **WHEN** the User fills in the brief and presses "Write draft" with an empty script box
- **THEN** the draft appears in the script box with its word count and estimated duration

#### Scenario: Draft over existing text

- **WHEN** the script box has text and the User presses "Write draft"
- **THEN** the button asks for confirmation and the text is replaced only on the second press

#### Scenario: Pasting without a brief

- **WHEN** the User pastes a script and presses "Start project" without opening the brief
- **THEN** the request to start the project is the same as before this change

#### Scenario: Writer failure

- **WHEN** the writer is not available
- **THEN** the form shows the refusal and the script box keeps its text
