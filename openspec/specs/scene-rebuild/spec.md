# scene-rebuild Specification

## Purpose
TBD - created by archiving change rebuild-scene. Update Purpose after archive.
## Requirements
### Requirement: The User can rebuild a generated scene

The system SHALL accept `POST /sessions/{sessionId}/scenes/{sceneId}/rebuild` for a scene whose state is `image-complete` or `chunk-complete`, in any session state, while no assembly of that session is running. The body MAY carry:
- `imageInstruction` and/or `videoInstruction`, non-empty after trimming. An omitted field keeps the stored instruction.
- `scope`: `image-and-clip` or `clip`. An omitted `scope` is `image-and-clip`. The `clip` scope is the clip-only rebuild, specified in "The User can rebuild only a scene's clip".

An accepted rebuild with the `image-and-clip` scope SHALL, atomically, store the given instructions, clear the scene's image and clip results, and return the scene to `submitted`. It SHALL answer 202 and then generate the image and then the clip through the normal stages, with the scene's bound image and video providers (PRD §11.2), a fresh retry budget, the same time limits and the same concurrency slots.

A rebuild SHALL NOT change any other scene, the voice-over, the narration timestamps, the scene's `ID`, `PROMPT`, narration text, order, narration interval or requested clip duration, or the speed-factor limit. A failure during the rebuild SHALL be a normal scene failure, recovered with the existing retry and correction.

#### Scenario: A complete scene with a typo in its image
- **GIVEN** scene 4 of a session in `final-video` is `chunk-complete`
- **WHEN** the User rebuilds it with a corrected `imageInstruction`
- **THEN** the answer is 202 and scene 4 goes `submitted` → `image-generating` → `image-complete` → `video-generating` → `chunk-complete`
- **AND** the image request uses the corrected instruction and scene 4's bound image provider, even if the active image provider has changed

#### Scenario: Rebuild while other scenes are still processing
- **GIVEN** a session in `chunks-processing` whose scene 2 is `image-complete` and has not sent its clip request
- **WHEN** the User rebuilds scene 2
- **THEN** it is accepted, scene 2's image is generated again, and no clip is generated from the previous image

#### Scenario: Instructions omitted
- **WHEN** the User rebuilds a scene with an empty body
- **THEN** the stored `IMAGE` and `VIDEO` instructions are used unchanged, and the image and the clip are both generated again

#### Scenario: Locked data is unchanged
- **WHEN** a scene is rebuilt
- **THEN** the voice-over file, the timestamps, every scene's narration interval and requested duration, and every other scene's results are unchanged

#### Scenario: A rebuild that fails
- **GIVEN** a rebuilt scene whose image attempts exhaust their retry budget
- **THEN** the scene is `failed` at the image stage and offers the existing Retry and Save correction

### Requirement: A rebuild is refused when it would interrupt work or the scene has nothing to rebuild

The command SHALL answer 404 `unknown-scene` for an unknown session or scene, or a scene of another session. It SHALL answer 409, changing nothing and sending nothing:
- `scene-not-ready` for a scene in `submitted`, `image-generating`, `video-generating` or `failed`. A request already sent is never cancelled, and a failed scene keeps its retry and correction.
- `assembly-in-progress` while an assembly attempt of the session is in flight or a final-video rebuild is requested.

An instruction that is empty after trimming SHALL be refused with 400.

#### Scenario: Clip still generating
- **GIVEN** scene 5 is `video-generating`
- **WHEN** the User rebuilds scene 5
- **THEN** the answer is 409 `scene-not-ready` and the clip request in flight continues

#### Scenario: During assembly
- **GIVEN** the session's final video is being assembled
- **WHEN** the User rebuilds any scene
- **THEN** the answer is 409 `assembly-in-progress`

#### Scenario: Another session's scene
- **WHEN** the User rebuilds a scene id with the id of a session it does not belong to
- **THEN** the answer is 404 `unknown-scene`

#### Scenario: Two quick clicks
- **WHEN** two rebuilds of the same scene arrive back to back
- **THEN** the first is accepted and the second answers 409 `scene-not-ready`

### Requirement: Nothing is overwritten

A rebuilt scene's image and clip SHALL be written to new files whose names carry the scene's rebuild number. A scene's first generation keeps the current names. Earlier images, clips and final videos SHALL stay on disk and SHALL NOT be listed on the page. The scene's image and clip URLs SHALL change with the rebuild number, so the page shows the new result and not a cached one.

#### Scenario: Files after a rebuild
- **GIVEN** scene 4 was generated as `scene-4-attempt-1.png` and `scene-4.mp4`
- **WHEN** scene 4 is rebuilt once and succeeds on the first attempt of each stage
- **THEN** the project folder also holds `scene-4-r1-attempt-1.png` and `scene-4-r1.mp4`, and the two earlier files are unchanged
- **AND** the scene's image and clip URLs differ from the ones before the rebuild

### Requirement: The final video is regenerated automatically after a rebuild

When a scene reaches `chunk-complete` and every scene of the session is `chunk-complete`, the assembly SHALL start by itself with every scene's current clip only in a session without a final video: one still processing, or failed at assembly. This is the normal assembly, and on success it clears the assembly failure.

A session with a final video SHALL NOT be assembled again by itself after a scene rebuild, so the User can check every scene first. The final video SHALL be marked as older than the current scenes (`staleScenes`), and "Rebuild final video" SHALL be offered once every scene is `chunk-complete`. The User's rebuild opens a new cycle and writes a new version `final-video-<version>.mp4` with the stored pause edits applied. The previous version stays current and downloadable until the new one succeeds.

While any scene is failed or still generating, no assembly SHALL start. A failed or interrupted rebuild SHALL leave the previous final video current, and SHALL keep "Rebuild final video" offered until a rebuild succeeds.

#### Scenario: One scene rebuilt after the final video
- **GIVEN** a session in `final-video` with version 1
- **WHEN** scene 4 is rebuilt and reaches `chunk-complete`
- **THEN** no assembly starts, version 1 stays current, and "Rebuild final video" is offered
- **AND** when the User rebuilds and the rebuild succeeds, `final-video-2.mp4` is current and includes scene 4's new clip, and the other scenes' clips are the same files as in version 1

#### Scenario: Two scenes rebuilt
- **GIVEN** scenes 2 and 7 are rebuilt one after the other
- **WHEN** scene 2 completes while scene 7 is still generating
- **THEN** "Rebuild final video" is not offered until scene 7 completes, and no assembly starts by itself

#### Scenario: A session failed at assembly
- **GIVEN** a session whose assembly failed, with no final video
- **WHEN** a scene is rebuilt and completes
- **THEN** the assembly runs again by itself and, on success, the session is `final-video`

#### Scenario: Continue does not rebuild
- **GIVEN** a paused session whose final video is older than a rebuilt scene
- **WHEN** the User continues the session
- **THEN** no assembly starts, and "Rebuild final video" stays offered

#### Scenario: The rebuild fails
- **WHEN** the User's rebuild fails after its retry budget
- **THEN** the previous final video stays current and downloadable, the read carries the rebuild's failure cause, and "Rebuild final video" is offered

#### Scenario: Restart after a rebuilt scene
- **GIVEN** a rebuilt scene completed and the final video was not rebuilt yet
- **WHEN** the app restarts and the User opens the session
- **THEN** no assembly starts, the previous final video is current, and "Rebuild final video" is offered

### Requirement: The page offers Rebuild scene

The expanded details of a scene in `image-complete` or `chunk-complete` SHALL show a "Rebuild scene" action while the session is not assembling its final video. The action SHALL show the scene's `IMAGE` and `VIDEO` instructions in editable fields, prefilled with the stored values. Its confirmation SHALL state that the image and the clip are generated again by the providers, and that the User rebuilds the final video after checking the scenes. A refusal SHALL be shown as a sentence, not a code. Scenes in other states SHALL NOT show the action.

While its final video is older than the current scenes or narration, the page SHALL say so next to the final video, and ask the User to check every scene before rebuilding it.

#### Scenario: Rebuild from the page
- **GIVEN** scene 4 is `chunk-complete`
- **WHEN** the User expands it, edits `IMAGE`, and confirms Rebuild scene
- **THEN** the command is sent with the edited `imageInstruction`, and scene 4's state updates live to `image-generating`

#### Scenario: Rebuild final video only while every scene is complete
- **GIVEN** a final video older than a rebuilt scene (or with pause edits pending), and a scene that is still being rebuilt
- **THEN** the page does not offer "Rebuild final video" until every scene is complete again, because the command would be refused with `scenes-not-complete`
- **AND** if the command is refused anyway, the refusal is shown as a sentence

#### Scenario: A stale final video is explained
- **GIVEN** scene 4 was rebuilt after version 1 and is `chunk-complete`
- **THEN** the final video card says the version predates the changes, asks the User to check every scene, and offers "Rebuild final video"

#### Scenario: No action while generating or assembling
- **GIVEN** scene 5 is `video-generating`, or the session's final video is being assembled
- **THEN** scene 5 (or every scene) shows no Rebuild scene action

### Requirement: The User can rebuild only a scene's clip

A rebuild with `scope: "clip"` SHALL be accepted only for a scene in `chunk-complete` whose image and clip are stored, with the same session conditions as a full rebuild. The body MAY carry `videoInstruction`. A body that carries `imageInstruction` with `scope: "clip"` SHALL be refused with 400, changing nothing.

An accepted clip-only rebuild SHALL, atomically:
- store the given `VIDEO` instruction;
- clear the scene's clip result only;
- keep the scene's image result, its file and its `IMAGE` instruction;
- return the scene to `image-complete`.

It SHALL answer 202, send no image request, and then generate the clip from the stored image through the normal video stage. The video stage uses the scene's bound video provider, a fresh retry budget, the same time limit and the same concurrency slot.

Everything else SHALL be as for a full rebuild:
- the locked data is unchanged;
- the new clip is written to a new file with the rebuild number, and the earlier clip stays on disk;
- the clip URL changes;
- a stored final video is marked as older than the current scenes and is not assembled again by itself.

A failure SHALL be a normal clip failure, recovered with the existing clip Retry and Save correction.

A clip-only rebuild SHALL answer 409 `scene-not-ready` for any other scene, including:
- one in `image-complete`, which has no clip yet;
- a scene with no stored clip or image. It SHALL answer `unknown-scene` and `assembly-in-progress` as a full rebuild does.

#### Scenario: Only the clip is wrong
- **GIVEN** scene 4 of a session in `final-video` is `chunk-complete`, with image `scene-4-attempt-1.png` and clip `scene-4.mp4`
- **WHEN** the User rebuilds it with `scope: "clip"` and a corrected `videoInstruction`
- **THEN** the answer is 202, and scene 4 goes `image-complete` → `video-generating` → `chunk-complete`
- **AND** no image request is sent, and the clip request uses the stored image, the corrected instruction and scene 4's bound video provider
- **AND** scene 4's image is still `scene-4-attempt-1.png`, its new clip is `scene-4-r1.mp4`, and `scene-4.mp4` is unchanged

#### Scenario: Clip only with the instruction unchanged
- **WHEN** the User rebuilds a `chunk-complete` scene with `{ "scope": "clip" }`
- **THEN** the clip is generated again with the stored `VIDEO` instruction, and the `IMAGE` instruction and the image are unchanged

#### Scenario: The final video after a clip-only rebuild
- **GIVEN** a session in `final-video` with version 1
- **WHEN** scene 4's clip is rebuilt and scene 4 reaches `chunk-complete`
- **THEN** no assembly starts, version 1 stays current, and "Rebuild final video" is offered

#### Scenario: An image instruction with clip only
- **WHEN** the User sends `{ "scope": "clip", "imageInstruction": "A red boat" }`
- **THEN** the answer is 400, and the scene and its instructions are unchanged

#### Scenario: No clip to rebuild
- **GIVEN** scene 2 is `image-complete` and its clip was never generated
- **WHEN** the User rebuilds scene 2 with `scope: "clip"`
- **THEN** the answer is 409 `scene-not-ready`, and nothing is changed or sent

#### Scenario: A clip-only rebuild that fails
- **GIVEN** a clip-only rebuild whose clip attempts exhaust their retry budget
- **THEN** the scene is `failed` at the video stage, keeps its image, and offers the existing clip Retry and Save correction

### Requirement: The page offers a clip-only rebuild

The Rebuild scene form of a `chunk-complete` scene with a clip SHALL ask what to rebuild, with two choices:
- "Image and clip", selected when the form opens;
- "Clip only, keep the current image".

With "Clip only" selected:
- the form SHALL hide the `IMAGE` field, and show only the `VIDEO` field, prefilled with the stored value;
- its confirmation SHALL state that only the clip is generated again from the current image by the video provider, which costs one request, and that the User rebuilds the final video after checking the scenes;
- its submit button SHALL read "Rebuild clip", and it SHALL send `scope: "clip"` with the `VIDEO` instruction only when the User changed it.

With "Image and clip" selected, the form SHALL be as specified in "The page offers Rebuild scene", and it SHALL send no `scope`. The form of an `image-complete` scene SHALL NOT show the choice. A refusal SHALL be shown as a sentence, not a code.

#### Scenario: Rebuild only the clip from the page
- **GIVEN** scene 4 is `chunk-complete`
- **WHEN** the User opens Rebuild scene 4, chooses "Clip only, keep the current image", edits `VIDEO`, and confirms "Rebuild clip"
- **THEN** the command is sent with `scope: "clip"` and the edited `videoInstruction`, and scene 4's image stays on its card while its state updates live to `video-generating`

#### Scenario: Switching the choice
- **GIVEN** the User edited `IMAGE` and then chose "Clip only"
- **THEN** the `IMAGE` field is hidden and its edit is not sent
- **AND** choosing "Image and clip" again shows the field with the edit

#### Scenario: A scene without a clip
- **GIVEN** scene 2 is `image-complete`
- **WHEN** the User opens Rebuild scene 2
- **THEN** the form shows no choice, and it rebuilds the image and the clip as today

### Requirement: A rebuilt scene shows its version

A scene's version SHALL be its rebuild number plus one: a scene that was never rebuilt is version 1, and each accepted "Rebuild scene" adds one, whatever its scope ("Image and clip" or "Clip only"). A retry of a failed scene and a saved correction SHALL NOT change the version.

Each scene in the session read and in the live scene events SHALL carry `version` once the scene has been rebuilt at least once, and SHALL NOT carry it before. The version SHALL count from the moment a rebuild is accepted, while the scene generates, and SHALL stay when that rebuild fails.

A scene card whose scene carries `version` SHALL show it as a small counter, "({version})", just below its scene number, in every state and whether its details are open or closed. A card whose scene was never rebuilt SHALL NOT show a counter. A screen reader SHALL hear the counter as "Version {version}".

#### Scenario: A scene that was never rebuilt

- **GIVEN** scene 4 was never rebuilt
- **WHEN** the page shows the session
- **THEN** scene 4 carries no `version`, and its card shows "Scene 4" with no counter

#### Scenario: A scene rebuilt once

- **GIVEN** scene 4 was rebuilt once
- **WHEN** the page shows the session
- **THEN** scene 4 carries `version: 2`, and its card shows "(2)" just below "Scene 4"

#### Scenario: A scene rebuilt twice, once clip only

- **GIVEN** scene 4 was rebuilt with "Image and clip", then with "Clip only"
- **WHEN** the page shows the session
- **THEN** its card shows "(3)" just below "Scene 4"

#### Scenario: The counter appears when the rebuild is accepted

- **GIVEN** scene 4 was never rebuilt and its card shows no counter
- **WHEN** the User confirms "Rebuild scene 4"
- **THEN** the live update shows "(2)" on scene 4's card while it generates, without a reload

#### Scenario: A failed rebuild keeps its version

- **GIVEN** scene 4's first rebuild fails at the clip stage
- **THEN** its card still shows "(2)"

#### Scenario: A retry does not change the version

- **GIVEN** scene 4 failed during its first generation
- **WHEN** the User retries it and it completes
- **THEN** scene 4 carries no `version`, and its card shows no counter

#### Scenario: The counter's spoken text

- **GIVEN** scene 4 carries `version: 3`
- **THEN** a screen reader hears "Version 3" for the counter, not "(3)"

