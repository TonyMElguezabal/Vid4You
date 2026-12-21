## ADDED Requirements

### Requirement: E2E specs wait for the telemetry question before using the start form
Every browser E2E spec that starts a project SHALL load the page, wait for the telemetry consent dialog, answer "Not now", and use the start form only when no dialog is open.

#### Scenario: The dialog opens after the page loads
- **WHEN** the consent dialog opens a moment after the page has loaded
- **THEN** the spec answers it before it fills the form, and the Title keeps the value that was typed

#### Scenario: The consent is already answered
- **WHEN** the dialog never opens
- **THEN** the spec continues with the form after its wait, and no dialog is open

### Requirement: Playback assertions tolerate a late start
An E2E assertion that waits for media playback to advance SHALL wait up to 20 s and return as soon as the time has advanced.

#### Scenario: Several media specs run at once
- **WHEN** three specs play audio or video on parallel workers and one starts late
- **THEN** its poll passes once the playback time passes the threshold, within the 20 s
