# Scene detail view

## Purpose

What the session page shows for each scene: its live state, its stored results (image, later the clip), the stage a failure affected, and which actions the scene offers for that stage. Established by `show-scene-results-and-actions` (JOS-151, US-19).
## Requirements
### Requirement: Scenes are listed in ascending order with their live state

The session page SHALL list scenes in ascending index order regardless of the order they complete or their updates arrive, and SHALL show each scene's current state, updating it when a live update arrives, without a reload (§6, §8.3, AC21).

#### Scenario: Out-of-order completion

- **GIVEN** scene 3 completes before scene 2
- **WHEN** the page renders
- **THEN** the rows are in the order 1, 2, 3

#### Scenario: A state change arrives

- **GIVEN** the page is open and scene 2 is `image-generating`
- **WHEN** a live update reports scene 2 `image-complete`
- **THEN** scene 2's row shows `image-complete` without a reload

### Requirement: A scene's stored image is served read-only, scoped to its session

`GET /sessions/:sessionId/scenes/:sceneId/image` SHALL return the scene's stored image inline, with `image/png` or `image/jpeg` according to the stored file's extension. It SHALL answer 404 when the scene does not belong to that session, or has no stored image, or the file is missing. A stored path that resolves outside the session's project folder SHALL be refused and never read. The route SHALL accept no body and change nothing.

#### Scenario: A scene with a stored image

- **GIVEN** a scene in `image-complete` whose stored image is `scene-1-attempt-1.png`
- **WHEN** its image is requested
- **THEN** the response is 200, `image/png`, with the file's exact bytes

#### Scenario: A scene of another session

- **GIVEN** a scene that belongs to session A
- **WHEN** its image is requested under session B's identifier
- **THEN** the response is 404 and no file is read

#### Scenario: A scene with no image yet

- **GIVEN** a scene in `submitted`
- **WHEN** its image is requested
- **THEN** the response is 404

#### Scenario: A stored path escaping the project folder

- **GIVEN** a scene whose stored result is `../other-session/scene-1.png`
- **WHEN** its image is requested
- **THEN** the request is refused and the file outside the folder is not read

### Requirement: The session read points at a scene's viewable results

Each scene on the session read and in live updates SHALL carry `result.imageUrl`, the image route's path for that scene, exactly when the scene has a stored image, including a `failed` scene whose image was stored before it failed. It SHALL carry `result.videoUrl`, the clip route's path for that scene, exactly when the scene has a stored clip. Both paths SHALL change when the scene is rebuilt, so the page loads the new file.

#### Scenario: Image stored

- **GIVEN** a scene with a stored image
- **WHEN** the session is read
- **THEN** its `result.imageUrl` is `/sessions/{sessionId}/scenes/{sceneId}/image`

#### Scenario: Clip stored

- **GIVEN** a scene with a stored image and a stored clip
- **WHEN** the session is read
- **THEN** its `result.videoUrl` is `/sessions/{sessionId}/scenes/{sceneId}/clip`

#### Scenario: Clip stored while the page is open

- **GIVEN** a scene in `video-generating`, with no `result.videoUrl`
- **WHEN** its clip is stored
- **THEN** the live update for that scene carries `result.videoUrl`

#### Scenario: Rebuilt scene

- **GIVEN** a scene rebuilt once, with a stored clip
- **WHEN** the session is read
- **THEN** its `result.videoUrl` is `/sessions/{sessionId}/scenes/{sceneId}/clip?r=1`

#### Scenario: Failed after its image was stored

- **GIVEN** a scene that stored its image and then failed
- **WHEN** the session is read
- **THEN** it still carries `result.imageUrl` and no `result.videoUrl`

#### Scenario: Nothing stored

- **GIVEN** a scene with no stored image
- **WHEN** the session is read
- **THEN** it has no `result`

### Requirement: Scene details show the available results

The scene-details panel SHALL show one picture for the scene. When `result.videoUrl` is present, that picture is the scene's clip player, whose poster is the scene image: it shows the image until the clip plays, and again after Stop. When only `result.imageUrl` is present, it is the image, resolved against the API base. When neither is present, it SHALL show no picture (AC3). The panel SHALL NOT show the image and the clip's poster side by side, and the page SHALL have exactly one player for the scene.

#### Scenario: Image available

- **GIVEN** a scene with `result.imageUrl` and no `result.videoUrl`
- **WHEN** its details are expanded
- **THEN** an image of scene N is shown from that URL, and no video

#### Scenario: Clip available

- **GIVEN** a scene with `result.imageUrl` and `result.videoUrl`
- **WHEN** its details are expanded
- **THEN** the page has exactly one video for scene N, with the scene image as its poster
- **AND** no separate image of scene N is shown

#### Scenario: Nothing available

- **GIVEN** a scene with no `result`
- **WHEN** its details are expanded
- **THEN** neither an image nor a video is shown

### Requirement: A failed scene shows its error, affected stage and only the actions for that stage

A `failed` scene SHALL show its error and its affected stage (AC4). Its actions SHALL follow its affected stage:

- an `image` failure SHALL offer retry and the image-instruction correction form;
- a `video` failure SHALL offer no retry or correction until clip retry and correction exist (JOS-158), because the backend refuses them (JOS-146).

A scene that is not `failed` SHALL offer neither.

#### Scenario: Image failure

- **GIVEN** a `failed` scene with `affectedStage: "image"` and error "content filter rejection"
- **WHEN** its details are expanded
- **THEN** the error, the affected stage "image", a retry button and the image-instruction correction form are shown

#### Scenario: Clip failure

- **GIVEN** a `failed` scene with `affectedStage: "video"`
- **WHEN** its details are expanded
- **THEN** the error and the affected stage "video" are shown
- **AND** no retry button and no correction form are present

### Requirement: A scene's stored clip is served inline, scoped to its session, with byte ranges

`GET /sessions/:sessionId/scenes/:sceneId/clip` SHALL return the scene's stored clip inline as `video/mp4` with `Accept-Ranges: bytes`. A request with a single `Range: bytes=start-end`, `bytes=start-` or `bytes=-suffix` header SHALL answer 206 with `Content-Range` and exactly those bytes. A range that starts at or past the end of the file SHALL answer 416 with `Content-Range: bytes */{size}`. A header that is not one byte range SHALL be ignored, and the whole file returned with 200. The route SHALL answer 404 when the scene does not belong to that session, has no stored clip, or the file is missing. A stored path that resolves outside the session's project folder SHALL be refused and never read. The route SHALL accept no body and change nothing.

#### Scenario: Whole clip

- **GIVEN** a scene with a stored clip of 1,000 bytes
- **WHEN** its clip is requested without a `Range` header
- **THEN** the response is 200, `video/mp4`, `Accept-Ranges: bytes`, with no `Content-Disposition: attachment`, and the file's exact bytes

#### Scenario: A byte range

- **GIVEN** a scene with a stored clip of 1,000 bytes
- **WHEN** its clip is requested with `Range: bytes=100-199`
- **THEN** the response is 206, `Content-Range: bytes 100-199/1000`, `Content-Length: 100`, with bytes 100 to 199 of the file

#### Scenario: An open-ended and a suffix range

- **GIVEN** a scene with a stored clip of 1,000 bytes
- **WHEN** its clip is requested with `Range: bytes=900-`, and then with `Range: bytes=-100`
- **THEN** both answers are 206 with `Content-Range: bytes 900-999/1000` and the last 100 bytes

#### Scenario: A range past the end

- **GIVEN** a scene with a stored clip of 1,000 bytes
- **WHEN** its clip is requested with `Range: bytes=1000-`
- **THEN** the response is 416 with `Content-Range: bytes */1000`

#### Scenario: A clip not yet stored

- **GIVEN** a scene in `video-generating`
- **WHEN** its clip is requested
- **THEN** the response is 404

#### Scenario: A scene of another session

- **GIVEN** a scene that belongs to session A
- **WHEN** its clip is requested under session B's identifier
- **THEN** the response is 404 and no file is read

#### Scenario: A stored path escaping the project folder

- **GIVEN** a scene whose stored clip is `../other-session/scene-1.mp4`
- **WHEN** its clip is requested
- **THEN** the request is refused and the file outside the folder is not read

### Requirement: The scene card plays a stored clip with Play, Pause and Stop

A scene card SHALL show a player for the scene's clip, with its image as the poster, exactly when `result.videoUrl` is present, collapsed or expanded, with no reload when the clip arrives. It SHALL offer one Play/Pause button and one Stop button, and no other playback control. Each button SHALL show an icon, with its action as a tooltip.

The Play/Pause button SHALL be named `Play scene {index} clip` while the clip does not play and `Pause scene {index} clip` while it plays, and SHALL do what its name says. Play SHALL start the clip, or resume it where it was paused. Pause SHALL stop playback and keep the position.

`Stop scene {index} clip` SHALL be present only while the clip plays or is away from its start. It SHALL stop playback, return to the start and show the poster again. A clip that ends returns to the not-playing state and keeps Stop until it is pressed.

The player SHALL NOT download the clip before the User plays it. A clip that cannot be played SHALL show `Scene {index} clip could not be played.` in a `role="status"`.

#### Scenario: Clip arrives while the page is open

- **GIVEN** the page is open and scene 2 has no clip
- **WHEN** a live update for scene 2 carries `result.videoUrl`
- **THEN** scene 2's card shows its clip and `Play scene 2 clip` without a reload, while its details stay collapsed
- **AND** `Stop scene 2 clip` is not shown

#### Scenario: No clip yet

- **GIVEN** a scene with no `result.videoUrl`
- **WHEN** the page renders
- **THEN** its card shows no player, no Play/Pause button and no Stop button

#### Scenario: Play, pause and resume

- **GIVEN** scene 2's clip is shown and not playing
- **WHEN** the User presses `Play scene 2 clip`
- **THEN** the clip plays, the button is named `Pause scene 2 clip`, and `Stop scene 2 clip` is shown
- **AND** when the User presses `Pause scene 2 clip` at 3 s, the clip pauses at 3 s, the button is named `Play scene 2 clip`, and Stop stays
- **AND** when the User presses `Play scene 2 clip` again, the clip resumes from 3 s

#### Scenario: Stop

- **GIVEN** scene 2's clip is playing at 4 s
- **WHEN** the User presses `Stop scene 2 clip`
- **THEN** the clip stops, is back at 0 s and shows its poster
- **AND** the button is named `Play scene 2 clip` and `Stop scene 2 clip` is no longer shown

#### Scenario: Loads on demand

- **GIVEN** a session page with many stored clips
- **WHEN** the page renders
- **THEN** every player is set not to preload, and no clip is downloaded until its Play is pressed

#### Scenario: A clip that cannot be played

- **GIVEN** scene 2's clip is shown
- **WHEN** the player reports an error
- **THEN** `Scene 2 clip could not be played.` is shown and `Play scene 2 clip` stays available to try again

#### Scenario: Rebuilt scene

- **GIVEN** scene 2's clip is shown and paused at 3 s
- **WHEN** a live update gives scene 2 a new `result.videoUrl`
- **THEN** the player loads the new clip, from the start and not playing, with no Stop shown

### Requirement: Only one scene clip plays at a time

Starting a scene clip SHALL pause any other scene clip that is playing, keeping that clip's position.

#### Scenario: Second clip started

- **GIVEN** scene 1's clip is playing
- **WHEN** the User presses `Play scene 2 clip`
- **THEN** scene 2's clip plays and scene 1's clip is paused at its position

### Requirement: Every scene card shows its scene number

Every scene card SHALL show `Scene {index}` in its status line, in every state:
- before its image;
- with its image;
- with its clip player;
- expanded.

The number SHALL be the scene's 1-based `index`, the one the scene progress summary and every scene action name. It SHALL NOT depend on the thumbnail, which a stored clip replaces.

#### Scenario: A scene with a clip
- **GIVEN** scene 4 has a stored clip, so its card shows the clip player instead of the thumbnail
- **THEN** its card shows "Scene 4"

#### Scenario: An expanded scene
- **WHEN** the User expands scene 4's details
- **THEN** its card still shows "Scene 4"

### Requirement: At most one scene's details are open

The scene list SHALL keep at most one scene's details open. Opening a scene's details SHALL close the details of the scene that was open. `Hide scene {index} details` SHALL close them and open none. When a scene's details open, its card SHALL be scrolled into view as far as needed to show it. A live update SHALL NOT open or close any scene's details. Closing a scene's details by opening another SHALL have the same effect on that scene as `Hide scene {index} details`.

The toggle keeps its accessible names, `View scene {index} details` and `Hide scene {index} details`, for the keyboard and screen readers, and SHALL NOT be visible; its keyboard focus SHALL be shown around the whole card. A click anywhere on a scene's card SHALL open its details when they are closed and close them when they are open, except a click on one of the card's controls (the clip's Play, Pause and Stop, the scene's actions and links) or inside a form, which SHALL keep its own meaning and leave the details as they are, so an unsent draft is never closed away.

#### Scenario: Opening a second scene

- **GIVEN** scene 2's details are open
- **WHEN** the User presses `View scene 5 details`
- **THEN** scene 5's details are open, scene 2's details are closed, and scene 5's card is in view

#### Scenario: Hiding the open scene

- **GIVEN** scene 5's details are open
- **WHEN** the User presses `Hide scene 5 details`
- **THEN** no scene's details are open

#### Scenario: Opening a scene from its card

- **GIVEN** scene 2's details are closed
- **WHEN** the User clicks anywhere on scene 2's card other than a control
- **THEN** scene 2's details are open

#### Scenario: Closing a scene from its card

- **GIVEN** scene 2's details are open
- **WHEN** the User clicks anywhere on scene 2's card other than a control or a form
- **THEN** scene 2's details are closed

#### Scenario: A control on the card keeps its meaning

- **GIVEN** scene 2's details are closed and its card shows a stored clip
- **WHEN** the User presses `Play scene 2 clip`
- **THEN** the clip plays and scene 2's details stay closed

#### Scenario: Working in a form keeps the details open

- **GIVEN** scene 2's details are open with the rebuild form
- **WHEN** the User clicks inside the form
- **THEN** scene 2's details stay open

#### Scenario: A live update leaves the open scene alone

- **GIVEN** scene 5's details are open
- **WHEN** a live update changes scene 2's state
- **THEN** scene 5's details are still open and scene 2's are still closed

