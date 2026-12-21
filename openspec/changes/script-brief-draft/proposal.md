## Why

JOS-285. The app only takes a finished script that the User writes elsewhere, so the two things that decide whether viewers stay, the hook in the first minutes and relatable stories, cannot be improved by the app. The User wants a brief step before the script: they describe the video, a strong model writes a full draft into the current text editor, and they edit it and lock it as today.

This change is slice 1 of JOS-285: the brief and the draft, without web search, cost confirmation, a channel voice setting or revisions. Those follow as their own changes.

## What Changes

- New endpoint `POST /script-drafts`: a brief (title, topic, one to three tones, optional tone note, duration in minutes, optional hook, language) in, a plain-text draft out. No session is created and nothing is stored.
- New endpoint `GET /script-drafts/options`: the tones the form offers and the duration bounds, so the form never keeps a second copy.
- A script writer behind a port, with an Anthropic adapter that uses Claude Sonnet 5.5 and the key `ANTHROPIC_KEY` from the local environment or secrets file.
- The writer's rules: a hook in the first lines (the User's, or one the writer invents), an open loop about every 45 seconds, relatable fictional stories, plain spoken prose with no stage directions, no invented statistics, quotes or news, and a length of minutes x 150 words.
- The start form gets an optional brief section above the script box. "Write draft" fills the script box; pasting a script works exactly as before.
- `USE_STUB_SCRIPT_WRITER=success` for manual testing, like `USE_STUB_SCRIPT_MODERATION`.

## Non-goals

- Web search and sources (slice 2), cost estimate and confirm (slice 3), channel voice in `/admin` (slice 4), regenerate and rewrite a selection (slice 5).
- Choosing the writer's provider or model in `/admin`. The model is a recorded setting.
- Using the brief after the script is locked.
- Any change to video prompts or scene decomposition.

## Impact

- Backend: new `scriptWriter.ts` (port and Anthropic adapter), `scriptDraftPrompt.ts` (pure rules), new routes, new settings; `server.ts` stub variable.
- Frontend: `StartProjectForm.tsx`, API client, types.
- Docs: `docs/api-spec.yml`, `docs/PRD.md`, `docs/backend-standards.md`, `docs/frontend-standards.md` if it lists the form.
- Specs: new capability `script-draft`.
- A draft costs real money per request. Until slice 3 the form says so next to the button.
