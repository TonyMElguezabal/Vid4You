## Context

The start form takes a title, a script and a language, and `POST /sessions` moderates the script and starts the pipeline. Providers for the five pipeline stages are profiles managed on `/admin`, with keys stored by stage. A one-off call outside the pipeline already exists: script moderation (`scriptModeration.ts`) is a port with an OpenAI adapter, one request, no retry, a stub variable for manual testing, and a time limit.

## Decisions

1. **A standalone writer, not a sixth pipeline stage.** `ScriptWriter` is a port (`write(brief) -> draft | failure`) with an Anthropic adapter, installed like the moderator (`setScriptWriter`, `getScriptWriter`). A stage would add the writer to profiles, active-provider selection, failure reports, stage diagnostics, pricing and the `/admin` forms, about 17 files, for a call that is not a scene stage. If the User later wants to pick the writer's model on `/admin`, that is its own change.
2. **The key comes from `ANTHROPIC_KEY`**, read with `loadCredential` (environment first, then the local secrets file, which the packaged app keeps in its data folder via `SECRETS_PATH`). No key means a refusal that names the credential and never a value. The key never comes from the app database.
3. **The model is a recorded setting**, `claude-sonnet-5-5`, with the vendor host in the adapter (a key can only go to its vendor, as for the other adapters). Request parameters for this model are checked against the current Anthropic documentation, with the claude-api skill, in the first adapter task, not copied from memory.
4. **One synchronous request.** A 20-minute draft is about 3,000 words and takes a minute or two. The route waits, with its own time limit (5 minutes), no retry and no background job: the User is looking at the form and pressing the button again is the retry, as for moderation. A time limit or a provider error is a refusal with a plain message, never the provider's body.
5. **The brief is validated before any provider call.** Title and topic non-empty (title up to 200, topic up to 1,000 characters), tone one of the listed ids, tone note up to 300, hook up to 1,000, duration a whole number from 2 to 20, language one of the supported codes. A refusal names the field.
6. **Length from the app's one narration rate**, 150 words per minute, the same constant the form's word count uses (JOS-236). It moves to a shared place the backend can import. The prompt asks for minutes x 150 words; the response carries the real word count and estimated seconds so the form shows the existing estimate. Nothing retries a draft that misses the length; the real-model check measures it.
7. **The writer's rules are one pure module** (`scriptDraftPrompt.ts`): the system message and the user message built from the brief. They ask for: a hook in the first lines and no greeting ("hey guys", "welcome back"); the User's hook as the opening idea when given, polished only lightly, and an invented hook otherwise; an open loop about every 45 seconds; a relatable fictional person and story for each main point, named and consistent; plain spoken prose in paragraphs, with no markdown, headings, bullet lists, stage directions, scene labels, emojis or music cues, because the text is read aloud as written; no invented statistics, studies, quotes or news, and illustrative numbers framed as an example; no claims about real named people; the draft in the brief's language; only the script as the answer. A pure module is tested by what it says, like `visualInstructions.ts`.
8. **The form reuses its fields.** The brief's title and language are the form's own title and language. The new fields are topic, tone (a list plus an optional note), duration and hook.
9. **Replacing text is a two-click action.** When the script box already has text, "Write draft" first changes to a confirmation, so a draft never overwrites the User's text by one click.
10. **Nothing is stored.** A draft is not a session: no run, no stage attempt, no file. The text exists in the script box until the User starts a project, which moderates it as today. Logs carry lengths only, never the brief or the draft.
11. **Tones are recorded settings**, served by `GET /script-drafts/options`: calm teacher, storyteller, urgent and direct, humorous, motivational. The writer gets the tone's label and the note.
12. **Manual testing** uses `USE_STUB_SCRIPT_WRITER=success`, which answers a fixed draft with no provider request.

## Risks

- **Invented facts.** Without web search the writer is told not to state statistics or news; the real-model check reads drafts for this.
- **Cost with no confirmation** until slice 3. The form states that a draft uses the AI writer and costs money.
- **Provider parameters for a new model can change**, which decision 3 handles by checking the documentation.
- **A draft that misses the length** is shown with its real estimate, and the User edits or writes again.
