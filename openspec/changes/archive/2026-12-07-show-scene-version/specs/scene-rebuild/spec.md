## ADDED Requirements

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
