# admin-reports Specification

## Purpose
TBD - created by archiving change report-provider-usage. Update Purpose after archive.
## Requirements
### Requirement: Reports are read-only, local and behind the Administrator password
Every `/admin` report SHALL be computed on demand from the local store, SHALL write nothing and send nothing off the device, and SHALL be refused without the Administrator password. A report SHALL NOT contain an API key, a script, a prompt or instruction, narration text, or a provider's own words in a failure message.

#### Scenario: Report requested without the Administrator password
- **WHEN** a request for `GET /admin/reports/provider-usage` arrives without the Administrator password, or with a wrong one
- **THEN** it is answered 401 and no report data is returned

#### Scenario: Report contains no secret and no content
- **WHEN** the provider-usage report is produced from sessions whose scripts, prompts, narration and failure messages hold known marker texts, and whose providers have stored keys
- **THEN** none of those texts or keys appears anywhere in the response

#### Scenario: Report changes nothing
- **WHEN** the provider-usage report is requested
- **THEN** the row counts and contents of every table are the same before and after

### Requirement: Reports take a period applied to the instant an attempt was sent
An aggregate report SHALL take a period `[from, to)` and count only the attempts whose sent instant is at or after `from` and before `to`. An absent `from` SHALL mean "from the first attempt"; an absent `to` SHALL mean "now". A `from` that is not before `to`, or a value that is not an ISO 8601 date-time, SHALL be refused with 400.

#### Scenario: Only attempts sent in the period are counted
- **WHEN** attempts were sent 3 days, 10 days and 40 days ago and the report is requested for the last 7 days
- **THEN** only the attempt sent 3 days ago is counted

#### Scenario: The period's end is excluded
- **WHEN** an attempt was sent exactly at `to`
- **THEN** it is not counted

#### Scenario: All time
- **WHEN** the report is requested without `from` and without `to`
- **THEN** every sent attempt is counted

#### Scenario: Invalid period
- **WHEN** the report is requested with `from` after `to`, or with `from=yesterday`
- **THEN** it is answered 400 naming the parameter

### Requirement: The Reports section and its period selector on /admin
Once unlocked, `/admin` SHALL show a "Reports" section in the "Reports" tab with a period selector, presented as a segmented control, offering "Last 7 days", "Last 30 days", "All time" and "Custom range". "Last 30 days" SHALL be selected when the section opens. A custom range SHALL be two dates read in the computer's time zone, from the start of the first day to the end of the last day. Changing the period SHALL reload the reports for the new period. Above the reports the section SHALL show summary tiles: attempts, success rate, estimated cost and failed scenes now; a tile whose report is not loaded or failed SHALL show "—". Each report SHALL be a collapsible panel; provider usage and sessions SHALL be open when the section opens. Every report table SHALL scroll horizontally inside its own wrapper, right-align its numbers, show instants in one format, and show a value that was not recorded as "n/a".

#### Scenario: Default period
- **WHEN** the Administrator opens the Reports section
- **THEN** "Last 30 days" is selected and the report is requested with `from` 30 days before now and no `to`

#### Scenario: Changing the period
- **WHEN** the Administrator selects "Last 7 days"
- **THEN** the report is requested again with `from` 7 days before now, and the table shows the new answer

#### Scenario: Custom range in local time
- **WHEN** the Administrator selects a custom range from 2026-10-01 to 2026-10-03
- **THEN** the report is requested with `from` at local midnight starting 2026-10-01 and `to` at local midnight starting 2026-10-04

#### Scenario: Access lost while reading a report
- **WHEN** the report request is answered 401
- **THEN** the page locks again as for any other `/admin` request

#### Scenario: Summary tiles
- **WHEN** the provider-usage, estimated-cost and failures reports are loaded
- **THEN** the tiles show the total attempts, the overall success rate, the estimated cost total and the number of scenes failed now

#### Scenario: A report that failed to load
- **WHEN** the estimated-cost report could not be loaded
- **THEN** its tile shows "—" and the other tiles and panels are unaffected

#### Scenario: Panels
- **WHEN** the Reports section opens
- **THEN** the provider-usage and sessions panels are open and the others are closed, and each can be opened or closed with the keyboard

#### Scenario: One footnote for unpriced providers
- **WHEN** the sessions report has rows whose estimated cost excludes unpriced providers
- **THEN** the note "excludes unpriced providers" appears once under the table, not in each row

### Requirement: Provider-usage report
`GET /admin/reports/provider-usage` SHALL return one row per stage (voice, alignment, reasoning, image, video) and provider that has at least one counted attempt in the period. Each row SHALL carry:
- the provider id and its display name;
- attempts, successes, transient failures, not-retryable failures and timed-out attempts;
- the success rate: successes over attempts, in percent, one decimal;
- the median and the 95th-percentile request latency in milliseconds (nearest rank);
- the billed units with their unit.

A counted attempt is one that was sent and has a final outcome; a late success SHALL count as a success. A narration take that was sent (spec `scene-narration-redo`) SHALL be a counted voice attempt of the provider it was sent to. It is a success when the provider returned audio, even if the take could not be fitted, and a failure, with its outcome, otherwise.

Billed units SHALL count successful attempts only:
- voice characters for voice: the script's length for a voice-over, and the characters re-read for a narration take;
- audio seconds (the voice-over's duration) for alignment;
- one request for reasoning;
- one image for image;
- the requested clip seconds for video.

The Reports section SHALL show these rows in a table.

#### Scenario: Usage per stage and provider
- **WHEN** sessions in the last 30 days made voice, alignment, reasoning, image and clip attempts with known outcomes and latencies
- **THEN** each stage and provider is one row with the counts, the success rate, the median and 95th-percentile latency and the billed units that those attempts give

#### Scenario: A narration take counts as voice
- **WHEN** a session's voice-over of 13,000 characters and one narration take of 283 characters both succeeded on the same voice provider in the period
- **THEN** that provider's voice row has 2 attempts, 2 successes and 13,283 billed characters

#### Scenario: Provider without attempts in the period is not listed
- **WHEN** a provider profile exists, or had attempts before the period, but has no attempt sent in the period
- **THEN** it has no row

#### Scenario: Native timestamps are not an alignment call
- **WHEN** a session's alignment used the voice provider's native timestamps
- **THEN** that attempt is not counted in any alignment row

#### Scenario: Attempts not sent or not finished are not counted
- **WHEN** an attempt is scheduled, in flight, superseded or cancelled
- **THEN** it is not counted

#### Scenario: Failed attempts bill nothing
- **WHEN** a clip attempt failed and a later one for the same scene succeeded
- **THEN** both are attempts, and only the successful one adds its requested seconds to the billed units

#### Scenario: Empty period
- **WHEN** no attempt was sent in the period
- **THEN** the report has no rows and the section says there was no provider activity in the period

### Requirement: Scene attempts follow the scene's current provider until it is recorded
Until the provider is recorded on each image and clip attempt (JOS-222), the report SHALL attribute those attempts to the scene's currently bound image or video provider, and the response and the Reports section SHALL say that image and clip attempts follow the scene's current provider.

#### Scenario: Scene moved to another provider
- **WHEN** a scene's clip attempts failed on one provider and the scene was then moved to another provider (JOS-172)
- **THEN** all of that scene's clip attempts are counted for the provider the scene is bound to now

#### Scenario: The attribution is stated
- **WHEN** the report has image or video rows
- **THEN** the section shows that image and clip attempts follow the scene's current provider

### Requirement: Sessions report
`GET /admin/reports/sessions` SHALL return one row for every session created in the period `[from, to)` (the period applies to the session's creation time; an absent `from` means from the first session, an absent `to` means now; the same 400 rules as the other reports apply), newest first. Each row SHALL carry: the session id, its title, its creation instant, its state, whether it is paused, its number of scenes, its number of failed scenes, its number of attempts, the seconds from creation to the voice-over, and the seconds from creation to the final video. The state SHALL be derived, never stored: `failed` with the failed phase (`voice-over`, `decomposition` or `assembly`) when the session records a failure; otherwise `final-video-ready` when an assembly attempt succeeded; otherwise `in-progress`. The attempts SHALL be the voice-over, timestamps and decomposition attempts that were sent, plus every scene image and clip request. The seconds to the voice-over SHALL be null until the voice-over is complete; the seconds to the final video SHALL be null until an assembly attempt succeeds. Seconds SHALL be rounded to one decimal. A session with no scenes SHALL still be listed. The Reports section SHALL show these rows in a table under the period selector, after the other reports.

#### Scenario: Sessions created in the period
- **WHEN** sessions were created 3 days, 10 days and 40 days ago and the report is requested for the last 7 days
- **THEN** only the session created 3 days ago is listed

#### Scenario: Session facts
- **WHEN** a session with 2 scenes, 1 failed, 5 session-level attempts and 10 scene requests, whose voice-over completed 0.1 s and whose assembly succeeded 18.1 s after creation, is listed
- **THEN** its row shows 2 scenes, 1 failed scene, 15 attempts, 0.1 seconds to the voice-over, 18.1 seconds to the final video and the state `final-video-ready`

#### Scenario: Session in progress
- **WHEN** a session has a voice-over but no successful assembly and no failure
- **THEN** its state is `in-progress` and its seconds to the final video are null

#### Scenario: Paused session
- **WHEN** a session is paused
- **THEN** its row says it is paused and its state is the one it would have if it were not

#### Scenario: Session that failed before producing scenes
- **WHEN** a session failed in the voice-over or in decomposition before any scene was registered
- **THEN** it is listed with state `failed`, its failed phase, zero scenes and null seconds to the voice-over (when none was produced) and to the final video

#### Scenario: Failed session keeps its times
- **WHEN** a session whose voice-over completed fails in assembly
- **THEN** its row shows the failed phase and its seconds to the voice-over, and null seconds to the final video

### Requirement: Scene drill-down of a session
`GET /admin/reports/sessions/:sessionId/scenes` SHALL return one row per scene of that session in scene order, each with: the scene number, its status, the display names of its image and clip providers (null while unbound), its number of image requests and of clip requests, its requested clip duration in seconds, its speed factor, its duration warning and its speed-factor warning (each null when absent). An unknown session SHALL be answered 404. The Reports section SHALL let the Administrator open and close the drill-down of any listed session, and SHALL tell a session with no scenes that it has none.

#### Scenario: Scene rows
- **WHEN** the Administrator opens the drill-down of a session with 2 scenes
- **THEN** each scene shows its status, providers, image and clip request counts, requested duration, speed factor and both warnings, in scene order

#### Scenario: Scene with a warning
- **WHEN** a scene was stored with a duration warning and a speed-factor warning
- **THEN** both warnings are in its row

#### Scenario: Session without scenes
- **WHEN** the drill-down of a session that failed before producing scenes is opened
- **THEN** the response has no rows and the section says the session has no scenes

#### Scenario: Unknown session
- **WHEN** the drill-down of a session id that does not exist is requested
- **THEN** it is answered 404

### Requirement: The sessions report is gated and holds no content
Both sessions routes SHALL be refused with 401 without the Administrator password. Neither response SHALL contain a script, a prompt, an instruction, narration text, a failure message or cause, or an API key. Only the session title SHALL be shown as text the User wrote.

#### Scenario: Refused without the password
- **WHEN** either sessions route is requested without the Administrator password, or with a wrong one
- **THEN** it is answered 401 and no session data is returned

#### Scenario: No content in the responses
- **WHEN** the sessions list and a drill-down are produced from sessions whose scripts, prompts, instructions, narration and failure causes hold known marker texts, and whose providers have stored keys
- **THEN** none of those texts or keys appears in either response

#### Scenario: Reading changes nothing
- **WHEN** the sessions list and a drill-down are requested
- **THEN** the row counts and contents of every table are the same before and after

