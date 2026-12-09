# Step 5: manual endpoint testing

## Setup

Backend from source on port 3199 with its own `DB_PATH`, `PROJECTS_ROOT` and fake keys in a temporary folder, stub voice,
moderation, video and assembly, and a preload that answered the reasoning, alignment and image providers itself and
refused any other outside request. Nothing was sent outside the machine.

## `POST /sessions`, then `GET /sessions/:id`

- The system message sent to the reasoning provider carried the text rules.
- The image prompt was the instruction followed by the text sentence (empty cast).
- The scene read showed the instruction without the sentence; `quoted_text` was 1.

## `POST /sessions/:id/scenes/:sceneId/correct`

- HTTP 200. The new prompt was the corrected instruction followed by the sentence; the read showed it without.

## Cleanup

Server stopped and the temporary folder deleted.
