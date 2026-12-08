# Step 6: manual endpoint testing

Run before Decision 4 changed: Warry's description, shown below, is no longer sent when there is a reference.

## Setup

Backend from source on port 3199 with its own `DB_PATH`, `PROJECTS_ROOT` and fake keys in a temporary folder, stub voice,
moderation, video and assembly, and a preload that answered the reasoning, alignment and image providers itself and
refused any other outside request. Nothing was sent outside the machine. A reference image and a style were saved first.

## `POST /sessions`, then `GET /sessions/:id`

- The image request went to the reference (edit) model with one reference. Its prompt was the scene's instruction, then
  the descriptions of Warry, Marcus and Maya, then "The reference image shows Warry only. Marcus and Maya are different
  people: never give them Warry's face, hair or clothing."
- The session read showed the instruction without any added text.

## Restart

- Boot recovery recorded the interrupted attempt as failed; the retried request carried the same composed prompt.

## `POST /sessions/:id/scenes/:sceneId/correct`

- Corrected to "Maya waves at a sign reading 'Wealthy Warry'.": HTTP 200. The new request described Maya only (the quoted
  "Warry" did not count) and limited the reference to illustration style.

## Files and logs

- `generated-texts.json` held the three characters.
- No description appeared in either server log.

## Cleanup

Server stopped and the temporary folder deleted.
