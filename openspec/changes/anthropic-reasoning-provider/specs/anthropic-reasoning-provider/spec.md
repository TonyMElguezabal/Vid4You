# anthropic-reasoning-provider Specification

## Purpose
Let the reasoning stage run on Anthropic Claude, as a profile managed on `/admin`, with the same decomposition prompt and the same output as the OpenAI provider.

## ADDED Requirements

### Requirement: Anthropic is an adapter type of the reasoning stage

The system SHALL ship the adapter type `anthropic-reasoning` for the reasoning stage, labelled `Anthropic`, with one parameter, the model identifier, validated as a model identifier and never a URL. Its vendor name in telemetry SHALL be `Anthropic`. A profile of this type SHALL be created, edited, tested and activated on `/admin` like any other profile, and the shipped settings and default provider SHALL NOT change.

#### Scenario: Creating the profile

- **WHEN** the Administrator creates a reasoning profile of type `anthropic-reasoning` with the model `claude-sonnet-5-5`
- **THEN** the profile exists with that model and can be made the active reasoning provider

#### Scenario: The model is not a URL

- **WHEN** the model is `https://example.com/model`
- **THEN** the profile is refused naming `model`

### Requirement: Decomposition with Anthropic sends the same instructions and returns the same output

When the active or bound reasoning profile is of this type, one decomposition SHALL send one request to Anthropic's own host with the same system messages, user message and closing main-character reminder (only when a creative direction exists) as the OpenAI provider, and SHALL return the same result: one image and video pair per fragment and the cast. The request SHALL ask for structured JSON output, SHALL set the effort to `high`, and SHALL NOT carry any parameter the model rejects.

#### Scenario: A successful decomposition

- **WHEN** the provider answers valid JSON with one pair per fragment
- **THEN** the result is `success` with the pairs and the cast, and exactly one request was sent

#### Scenario: Pair count differs

- **WHEN** the answer has fewer pairs than fragments
- **THEN** the result is `invalid_output` naming both counts

#### Scenario: The closing reminder

- **WHEN** the creative direction is empty
- **THEN** the request carries no reminder; with a direction, the reminder is the last block of the user message, after the scenes

### Requirement: The key comes from the profile, else from ANTHROPIC_KEY

A profile of this type SHALL use its stored key when it has one, and otherwise `ANTHROPIC_KEY` from the local environment or the local secrets file, reported on `/admin` as coming from the environment. The key SHALL NOT be read from anywhere else and SHALL NOT appear in any answer, log or reason. With no key the decomposition SHALL fail as not retryable, naming the credential and no value.

#### Scenario: Key from the secrets file

- **WHEN** the profile has no stored key and `ANTHROPIC_KEY` is in the secrets file
- **THEN** the request uses that key and `/admin` shows the key status as `environment`

#### Scenario: No key

- **WHEN** neither exists
- **THEN** the decomposition fails not retryable with a reason that names the credential

### Requirement: Failures are classified like the other reasoning provider

The adapter SHALL classify an HTTP status 4xx other than 408 and 429 as not retryable, and 408, 429, 5xx, an unreachable provider, a broken stream and the stage's time limit as transient. A refusal (`stop_reason` `refusal`) SHALL be not retryable. An answer cut off by the token limit, unreadable JSON and a wrong pair count SHALL be `invalid_output`. The adapter SHALL send exactly one request per call and SHALL NOT retry, and no reason SHALL contain the provider's body or the key.

#### Scenario: Overloaded provider

- **WHEN** the provider answers HTTP 529
- **THEN** the result is transient and names the status only

#### Scenario: Bad request

- **WHEN** the provider answers HTTP 400 with a body that names the key
- **THEN** the result is not retryable, names HTTP 400 and contains neither the body nor the key

#### Scenario: Cut-off answer

- **WHEN** the stream ends with `stop_reason` `max_tokens`
- **THEN** the result is `invalid_output` saying the answer was cut off

### Requirement: The connection test checks the key and the model without charge

The connection test of a profile of this type SHALL ask Anthropic for the model by its identifier, SHALL be reported as not charged, and SHALL report connected, key rejected, model not found, unreachable or unexpected.

#### Scenario: Unknown model

- **WHEN** the provider answers 404 for the model
- **THEN** the test reports the model was not found

### Requirement: A project keeps the provider it was bound to

Making the Anthropic profile active SHALL affect only decompositions that start afterwards. A session already bound to another reasoning profile SHALL keep it, and stored instructions SHALL NOT change.

#### Scenario: Switching with a running project

- **WHEN** a session is bound to the OpenAI profile and the Administrator activates the Anthropic profile
- **THEN** that session's decomposition retry still uses the OpenAI profile
