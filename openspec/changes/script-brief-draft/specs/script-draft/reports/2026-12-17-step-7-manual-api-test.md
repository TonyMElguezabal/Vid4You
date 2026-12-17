# Step 7: manual API test

Server started on port 3191 (not the app's 3100) with an isolated `DB_PATH` and `PROJECTS_ROOT` in a temporary folder and an empty `SECRETS_PATH`; the folder was removed afterwards.

## With `USE_STUB_SCRIPT_WRITER=success`

- `GET /script-drafts/options` answered the five tones with their labels, `minMinutes` 2, `maxMinutes` 20, `maxTones` 3.
- `POST /script-drafts` with a valid brief (tones `calm-teacher` and `humorous`, 8 minutes, English) answered 200 with the fixed draft.
- Eleven invalid briefs each answered 422 naming the field: empty title, empty topic, no tones, four tones, an unknown tone, 25 minutes, 1 minute, 7.5 minutes, language `xx`, a hook of 1,001 characters, a tone note of 301 characters.
- The database had 0 runs afterwards and the projects folder was empty.

## Without the stub and with no `ANTHROPIC_KEY`

- A valid brief answered 503: "The script writer needs ANTHROPIC_KEY in the environment or the secrets file." No value is named.
- 0 runs, an empty projects folder, and none of the brief's text in the server log.

No real provider was called.
