# voice-over-generation Specification

## Purpose
TBD - created by archiving change generate-voice-over. Update Purpose after archive.
## Requirements
### Requirement: Generation starts automatically from a registered session

The system SHALL launch voice-over generation for a session registered in `submitted` without any further action from the User. The session SHALL be in state `voice-over-generating` before the request is sent to the voice provider.

#### Scenario: A session has just been registered

- **WHEN** a session is registered in state `submitted`
- **THEN** voice-over generation is launched without further User action
- **AND** the session state is `voice-over-generating` before the provider request is sent

#### Scenario: The User observes the session while generation is in progress

- **WHEN** the session is read while the voice provider has not yet responded
- **THEN** its state is `voice-over-generating`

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

### Requirement: The voice provider is bound to the session

On the first voice attempt for a session, the system SHALL record the provider used as the session's voice provider. Every later voice attempt for that session SHALL use the bound provider.

#### Scenario: The first attempt is sent

- **WHEN** the first voice attempt for a session is sent
- **THEN** the provider used is recorded as the session's voice provider

#### Scenario: A later attempt is sent

- **WHEN** a later voice attempt for the same session is sent
- **THEN** it uses the session's bound voice provider

### Requirement: Each attempt is recorded before its request is sent

The system SHALL persist a record of each voice attempt — stage, provider, attempt sequence, and queued and sent times — before the request reaches the provider. The record SHALL be completed with its outcome and, where the provider supplies one, its external request identifier.

#### Scenario: The provider has not yet responded

- **WHEN** a voice request has been sent and no response has arrived
- **THEN** an attempt record exists for it with outcome `in-flight`

#### Scenario: An attempt finishes

- **WHEN** the provider responds to a voice request
- **THEN** its attempt record carries the outcome and the finish time

### Requirement: A successful generation yields exactly one MP3

When the voice provider returns audio, the system SHALL store exactly one MP3 for the session in the session's project folder, referenced by a path relative to that folder, and SHALL record its duration and size. The MP3 SHALL be decodable with a duration greater than zero. The session state SHALL then be `voice-over-complete`.

#### Scenario: The provider returns audio

- **WHEN** the voice provider returns audio for a session
- **THEN** exactly one MP3 is stored for that session in its project folder
- **AND** its duration and size are recorded
- **AND** the session state is `voice-over-complete`

#### Scenario: The returned audio cannot be decoded

- **WHEN** the voice provider reports success but the audio is not a decodable MP3 with a duration above zero
- **THEN** the attempt is recorded as failed
- **AND** the session does not reach `voice-over-complete`

### Requirement: Native timestamps returned with the audio are kept

When the voice provider returns timestamps together with the audio, the system SHALL store them unmodified alongside the MP3 and record that they are available. When it returns none, the system SHALL record that none are available. This capability SHALL NOT interpret or validate the timestamps.

#### Scenario: The provider returns timestamps

- **WHEN** the voice provider returns timestamps with the audio
- **THEN** they are stored unmodified next to the MP3
- **AND** the voice-over records that native timestamps are available

#### Scenario: The provider returns no timestamps

- **WHEN** the voice provider returns audio without timestamps
- **THEN** the voice-over records that native timestamps are not available

### Requirement: A not-retryable failure is reported without altering the script

When the voice provider rejects a request for a reason it signals as not retryable — including a content-filter rejection or an input it cannot accept — the system SHALL record the attempt as not retryable, SHALL place the session in `failed` with the failed phase `voice-over` and a comprehensible cause, and SHALL NOT make an automatic retry. No MP3 SHALL be stored and the script SHALL remain unchanged.

#### Scenario: The provider rejects the script's content

- **WHEN** the voice provider rejects the script for a not-retryable reason
- **THEN** the attempt is recorded as not retryable with the provider's cause
- **AND** the session state is `failed` with failed phase `voice-over` and the cause shown
- **AND** no automatic retry is made

#### Scenario: The provider cannot accept the script's length

- **WHEN** the voice provider refuses the script because it exceeds a limit of the provider
- **THEN** the cause is reported
- **AND** the stored script is unchanged and no shortened version is sent

### Requirement: A transient failure is classified and handed to the retry policy

When the voice provider fails for a reason that may succeed on a later attempt, the system SHALL record the attempt as transient with its cause and hand it to the automatic retry policy. Where no retry policy is in place, the session SHALL be placed in `failed` with failed phase `voice-over`.

#### Scenario: The provider times out

- **WHEN** a voice request fails for a transient reason
- **THEN** the attempt is recorded as transient with its cause

#### Scenario: No retry policy is available

- **WHEN** a voice attempt fails transiently and no automatic retry policy is in place
- **THEN** the session state is `failed` with failed phase `voice-over`

### Requirement: A missing credential fails without calling the provider

When the voice provider's credential is absent from the local environment and the local secrets file, the system SHALL NOT send the request, SHALL place the session in `failed` with failed phase `voice-over`, and SHALL report a cause naming the missing credential without revealing any secret value.

#### Scenario: The credential is not configured

- **WHEN** a voice attempt is launched and the provider credential is absent
- **THEN** no request is sent to the provider
- **AND** the session state is `failed` with a cause naming the missing credential
- **AND** the cause contains no secret value

### Requirement: A session has at most one voice-over

The store SHALL enforce that a session has at most one voice-over. A repeated success confirmation SHALL NOT create a second MP3 or voice-over record and SHALL NOT launch any following phase again. No operation SHALL launch voice generation for a session in `voice-over-complete` or any later state. The one exception is a narration take that the User confirmed for consecutive scenes (spec `scene-narration-redo`). It sends only the selected scenes' text, and it never creates a voice-over record, changes the stored MP3 or launches a following phase.

#### Scenario: The same success confirmation arrives twice

- **WHEN** a success confirmation for a session that already has a voice-over is processed
- **THEN** no second voice-over is stored
- **AND** nothing is launched again

#### Scenario: Two confirmations arrive concurrently

- **WHEN** two success confirmations for the same session are processed at the same time
- **THEN** exactly one voice-over is stored

#### Scenario: Generation is requested after completion

- **WHEN** voice generation is requested for a session in `voice-over-complete` or a later state
- **THEN** no request is sent to the provider
- **AND** the stored MP3 is unchanged

#### Scenario: A confirmed narration take after completion

- **WHEN** the User confirms a narration take of scenes 1 and 2 of a session in `final-video`
- **THEN** one request with only their text is sent to the session's voice provider
- **AND** the voice-over record and the stored MP3 are unchanged

### Requirement: The session exposes the voice-over outcome

The session representation SHALL expose the voice-over's provider, duration, native-timestamp availability and completion time once it exists, and the failed phase, cause and retryability when the voice-over failed. It SHALL NOT expose a download of the MP3: no download control, and no route that answers with `Content-Disposition: attachment`. The one exception is listen-to-voice-over's playback: the current narration MAY be served inline, read-only, to the Voice-over player (`GET /sessions/{sessionId}/narration/audio`). Each voice-over state change SHALL be published to the live-update mechanism.

#### Scenario: The voice-over is complete

- **WHEN** a session in `voice-over-complete` is read
- **THEN** its representation includes the voice provider, the duration, whether native timestamps are available and the completion time

#### Scenario: The voice-over failed

- **WHEN** a session whose voice-over failed is read
- **THEN** its representation includes the failed phase `voice-over`, the cause and whether it is retryable

#### Scenario: A download of the MP3 is sought

- **WHEN** the application's download options for a session are inspected
- **THEN** no download of the voice-over MP3 is offered, and the narration audio route answers inline, without `Content-Disposition: attachment`

#### Scenario: No other route serves the narration

- **WHEN** the application's routes are listed
- **THEN** the only routes naming the voice-over or the narration are the voice-over retry, the narration takes and the narration audio route, and `/sessions/{sessionId}/voice-over`, `/voice-over.mp3` and `/audio` answer 404

#### Scenario: The state changes while the session page is open

- **WHEN** the session moves between `submitted`, `voice-over-generating`, `voice-over-complete` and `failed`
- **THEN** each change is published to the live-update mechanism

### Requirement: A media tool that cannot run is not reported as invalid audio

When the system cannot run `ffprobe` to measure returned voice-over audio, because it is missing, killed by the operating system, or refused permission to execute, it SHALL record the attempt as failed because the tool is unavailable, with a cause that names `ffprobe` and says how to fix it. It SHALL NOT record the audio as invalid, and SHALL NOT retry the attempt automatically. A tool that runs and reports that the audio is not a decodable MP3 SHALL still be recorded as invalid audio.

#### Scenario: ffprobe is killed while the audio is measured

- **WHEN** the voice provider reports success and `ffprobe` is killed when it starts
- **THEN** the attempt is recorded as failed with the tool-unavailable cause, not as invalid audio
- **AND** no automatic retry is scheduled
- **AND** the session does not reach `voice-over-complete`

#### Scenario: ffprobe runs and rejects the audio

- **WHEN** the voice provider reports success and `ffprobe` runs but cannot read the file as an MP3
- **THEN** the attempt is recorded as invalid audio, as before

### Requirement: A voice-over whose volume drifts is levelled before it is stored

Before storing the provider's audio, the system SHALL measure the loudness of the speech in consecutive 10-second windows, ignoring silence and windows with fewer than 4 seconds of speech. A window SHALL count as a dip when its level is more than 6 dB below the median level of all measured windows. When the audio has fewer than 3 measured windows, or no dip, the system SHALL store the provider's audio unchanged, byte for byte.

When there is at least one dip, the system SHALL level the audio once and measure the result. The system SHALL store the levelled audio instead of the provider's only when its deepest dip is smaller than the original's, its duration differs from the original's by at most one frame at the final video's frame rate, its loudest peak does not exceed −1 dBFS, and the volume change it applied is smooth: between two consecutive seconds of speech the applied gain SHALL NOT change by more than 2 dB. Otherwise the system SHALL store the provider's audio unchanged. The system SHALL NOT fail the session, change its state, or retry the provider because of this step, and SHALL log a warning when it stores the provider's audio although a dip was found. The system SHALL NOT change the stored native timestamps.

#### Scenario: The audio has no dip

- **WHEN** the provider returns audio whose measured windows are all within 6 dB of the median
- **THEN** the stored MP3 is byte-identical to the audio the provider returned

#### Scenario: The audio has a dip and levelling improves it

- **WHEN** the provider returns audio with a window 9 dB below the median
- **THEN** the levelled audio is stored
- **AND** its deepest dip is smaller than 9 dB
- **AND** its duration equals the original's within one frame
- **AND** its loudest peak is at most −1 dBFS

#### Scenario: A dip exactly at the trigger

- **WHEN** the deepest window is exactly 6 dB below the median
- **THEN** the provider's audio is stored unchanged

#### Scenario: A dip just beyond the trigger

- **WHEN** the deepest window is 6.1 dB below the median
- **THEN** the audio is levelled

#### Scenario: A short or quiet-by-design stretch is not a dip

- **WHEN** the audio has a quiet stretch shorter than one 10-second window, or pauses with no speech
- **THEN** it does not count as a dip
- **AND** silence is not amplified

#### Scenario: The audio is too short to judge

- **WHEN** the provider returns audio with fewer than 3 measured windows
- **THEN** the provider's audio is stored unchanged

#### Scenario: Levelling does not improve the audio

- **WHEN** the levelled audio's deepest dip is not smaller than the original's
- **THEN** the provider's audio is stored unchanged
- **AND** a warning is logged

#### Scenario: Levelling would clip or change the length

- **WHEN** the levelled audio's peak exceeds −1 dBFS or its duration differs by more than one frame
- **THEN** the provider's audio is stored unchanged
- **AND** a warning is logged

#### Scenario: Levelling is not smooth

- **WHEN** the levelled audio applies a gain that changes by more than 2 dB between two consecutive seconds of speech, such as a sudden boost when the voice fades
- **THEN** the provider's audio is stored unchanged
- **AND** a warning is logged

#### Scenario: A fade is recovered gradually

- **WHEN** audio with a 10 dB fade over 20 seconds is levelled
- **THEN** the volume comes back up without a sudden boost: the applied gain changes by no more than 2 dB between consecutive seconds of speech

#### Scenario: The levelling tool fails

- **WHEN** measuring or levelling fails because the media tool cannot run or errors
- **THEN** the provider's audio is stored unchanged
- **AND** the session reaches `voice-over-complete` as it would without this step
- **AND** a warning is logged

#### Scenario: Timestamps stay valid

- **WHEN** levelled audio is stored
- **THEN** the native timestamps stored with it are the provider's, unmodified
- **AND** the recorded duration is the stored MP3's measured duration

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

