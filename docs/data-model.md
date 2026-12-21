# Data Model Documentation

This document describes Vid4You's data model: sessions, chunks (scenes), stage attempts, and the result-commit records that make a repeated success confirmation harmless.

The store is embedded SQLite via Node's built-in `node:sqlite` — see `docs/adr/0002-persistence.md` for why, and `backend/src/db.ts` for the implementation this document describes.

**Scope note, stated once here rather than on every field:** the current implementation (`define-backend-stack`'s walking skeleton, extended by `define-persistence`) is deliberately narrow — it models **one** generic provider-backed stage ("image") standing in for the PRD's five stages, and it does not simulate voice generation, timestamp alignment, or script decomposition. Fields the PRD implies for those stages are noted below as **not modelled**, with the reason, rather than invented ahead of the stories that own them.

## Model Descriptions

### 1. Session (`runs` table)

Represents one video project. PRD §3, §4.1, §8.1, §9, §12.2.

**Fields:**
- `id`: system-generated identifier (Primary Key) — §3. **ULID**, not a random UUID (`start-video-project`, JOS-134, Decision 3): opaque (not derived from the title) *and* creation-ordered (sorts lexicographically by creation time), which a UUIDv4 is not.
- `title`: the project's title — §3. **Write-once**, like `script`; enforced by a store trigger (see *Store-enforced locks* below).
- `script`: the script exactly as submitted, **write-once from registration onward** — §4.2/D10 (`start-video-project`, JOS-134, Decisions 1 and 2). Emptiness is judged on a trimmed view at the validation boundary; the stored value is never trimmed. No operation updates this column after creation, and since `lock-script-and-narration` (JOS-137) the **store itself refuses** any update of it, in every state (see *Store-enforced locks* below).
- `language`: script language, selected from the hardcoded supported list; a session cannot exist without one — §4.1. Also write-once, same as `script`, and enforced the same way.
- `created_at`: creation timestamp; also drives the project-folder name, to the minute — §12.2
- `state`: **derived**, not stored — one of the eight session states in §8.1, computed from current scenes and phase records (`orchestrator.ts`'s `deriveSessionState`). With scenes, while any scene is not settled (`chunk-complete` or `failed`) the session is `chunks-processing`, even beside a failed scene; once all are settled, it is `failed` with `failedPhase: "scenes"` and ascending `failedSceneIndexes` if any failed, or, once every scene is `chunk-complete`, `failed` with `failedPhase: "assembly"` when a recorded assembly failure exists and no retry is in flight (`retry-final-assembly`, JOS-159), otherwise `final-video-generating`. `final-video` additionally requires `final_video_path != NULL`, set by assembly on success. With no scenes, a failed phase is `failed` unless its retry attempt is in flight; otherwise timestamps work derives to `chunk-decomposing`, a stored voice-over to `voice-over-complete`, an in-flight voice-over attempt to `voice-over-generating`, and no started work to `submitted`. No state column exists.
- `phases` (not a column): **derived**, never stored (`view-progress-by-phase`, JOS-168). Four entries in pipeline order (`voice-over`, `decomposition`, `scenes`, `assembly`), each with `status` (`pending`, `in-progress`, `complete`, `failed`), `heldCount` and, on a failed voice-over, decomposition or assembly entry, the stored `failure`'s `cause` and `retryable` only. `derivePhaseProgress` computes them on every read from the derived session state, the `failure` column and the held work, so nothing was added to the schema. The same rule makes a retried phase read `in-progress`: with no chunks and a recorded `failure`, an `in-flight` `stage_attempts` row for the failed phase's stage (`voice-over`, or `timestamps` for decomposition) queued at or after the failure's `occurredAt` derives `voice-over-generating` or `chunk-decomposing`. The `failure` stays recorded until the retry succeeds and clears it.
- `final_video_path`: nullable TEXT. Set by `setFinalVideoPath()` (migration 13, JOS-149) to the relative path of the assembled MP4 under `project_folder` (e.g. `"final-video.mp4"`). NULL until assembly succeeds. This is the single stored fact that gates the `final-video` state and the `/sessions/:id/download/final-video` route. Chunks and voice-over are **never updated** by the assembly phase (JOS-149 Decision 4).
- `paused`: a marker on top of the current state, never a state itself, per §8.1/§9. This is the **only stored pause fact** — it is set to `1` by `pauseSession` and cleared to `0` by `continueSession`. Held work (scenes or other stage units not yet launched) is **derived**, not stored: each registered stage launcher computes it from the current store state on demand (see `sessionHeldWork` in `launchGate.ts`). The `held` fields on the session and scene response payloads are computed at read time from the registry; they are never persisted. Held time (time spent paused) does not count as execution time: no attempt is recorded, no `sentAt` is set, and no budget is consumed for a scene that was held.
- `running` (not a column, response only): **derived**, never stored (`distinguish-paused-session`, JOS-153, Decision 2). `sessionRunningWork` in `launchGate.ts` reads it directly from current state, never from the launcher registry (unlike `held`): a scene counts under the `image` or `video` stage while its status is `image-generating` / `video-generating`; a session-level stage (`voice-over`, `decomposition`) counts while it has a `stage_attempts` row with `outcome = 'in-flight'`, with `timestamps` attempts also mapped to `decomposition`. Unlike `held`, it is computed and returned whether or not the session is paused — the page shows it only beside the paused marker (Decision 3). A unit is never both `running` and `held` by construction: a held scene has not been sent (`submitted`, or `image-complete` with no video request), and a running one has (its state or its attempt's outcome says so).
- `failure`: the phase failure the session carries when it is `failed`, as JSON: `{ phase, cause, retryable, manualRetryAvailable, cycle, attemptsInCycle, occurredAt }` (the last three added by `bounded-retry-policy`, JOS-184: whether the User can start a new cycle, which cycle ended in this failure, and how many attempts it held) with `phase` one of `voice-over` (`generate-voice-over`, JOS-136, which added the column in migration 4), `decomposition` (JOS-144: a refused system-generated decomposition, whose cause never blames the User's script), or `assembly` (`retry-final-assembly`, JOS-159: assembly exhausting its attempts, failing not-retryably, or unable to start at all — no tool configured, or no stored voice-over). A session with no chunks and a failure derives to `failed` in that phase; once scenes exist and are all `chunk-complete`, an assembly failure derives `failed` the same way (§8.1's gate-open branch). A successful chunk registration clears it, a voice-over attempt that starts after a failure clears it in the same write that records the attempt, and a successful assembly attempt clears it.
- `voice_provider_id`: the identifier of the voice provider bound to the session, nullable. Bound by the first voice-over attempt and read from here by every later attempt, so a later change of the default provider cannot split one narration across providers (`generate-voice-over`, JOS-136, Decision 3). It is written once: `bindVoiceProvider` only sets it while it is null and leaves an existing binding untouched.
- `decomposition_provider_id`, `alignment_provider_id`: the identifiers of the reasoning and the alignment provider bound to the session, both nullable (`change-active-provider-from-admin`, JOS-171, migration 18). Each is bound once, by the same conditional write as `voice_provider_id`, at the first decomposition attempt and at the first attempt that actually calls the alignment provider; native timestamps bind no alignment provider. Migration 18 backfilled them for existing sessions from their earliest `decomposition` attempt, and their earliest `timestamps` attempt other than `elevenlabs-native`; a session with no such attempt stays `NULL`.
- `visual_style_prompt`: TEXT NOT NULL DEFAULT `''` (migration 20, `admin-visual-style-prompt`, JOS-201). A **snapshot** of the `/admin` visual style prompt, copied by `createRun` when the session is created and never updated afterwards. The first decomposition, a manual retry of it and the boot relaunch read this column, never the live setting, so saving `/admin` cannot change a session already in progress. `''` means no style, and the decomposition request is then exactly what it was before the setting existed. Runs created before migration 20 hold `''`.
- `reference_image_path`: TEXT NULL, `reference_image_content_type`: TEXT NULL, `reference_image_sha256`: TEXT NULL (migration 23, `use-reference-image-in-generation`, JOS-202). A **snapshot** of the `/admin` reference image: `createRun` copies the saved image into the project folder as `reference-image.<png|jpg|webp>` and records its path (relative to the project folder), content type and SHA-256. The image stage reads the file at every launch, so a retry or a restart carries the same image whatever `/admin` holds. All three are `NULL` when no image was saved at creation, for sessions created before migration 23, and when the saved file had vanished. The hash identifies the image; its bytes are never stored in the database or logged.
- `character_cast`: TEXT NULL (migration 29, `character-consistency`, JOS-283). JSON `[{name, description, main}]`: the recurring characters decomposition listed, written in the same transaction as the scenes, at most one `main`. The image stage reads it at every submission (`composeImagePrompt`) and adds the descriptions of the characters the instruction names (not the `main` one when the session has a reference image, which then describes them); the stored instruction is never rewritten. `NULL` (earlier sessions, no backfill) or `[]` adds no character or reference text. Also written to `generated-texts.json` as `characters`. Descriptions are not logged.
- `quoted_text`: INTEGER NOT NULL DEFAULT 0 (migration 30, `on-screen-text-control`, JOS-284). Set to 1 in the transaction that registers the scenes: their image instructions quote every text they want written, so each image submission ends with the sentence that allows no other lettering. 0 (earlier sessions, no backfill) never adds it, because their instructions name text without quoting it.
- `project_folder`: the real per-project folder name under a configured root, named `<title> <YYYY-MM-DD HH-mm>` with a counter suffix on collision — §12.2 (Decision 4, `define-persistence`)

**Not modelled** (no consumer yet — see the scope note): the total narration duration as a session field (the duration lives on the voice-over record, §6 below) — these belong to stages this skeleton doesn't simulate.

**Relationships:** one session has many scenes.

### 2. Scene / chunk (`scenes` table)

Represents one narrated segment of the video. PRD §3, §6, §7.2, §7.3, §8.2, §10.3.

**Fields:**
- `id`: identifier, unique within the session and invariable once assigned (Primary Key) — §6
- `run_id`: the owning session (Foreign Key)
- `idx`: the PRD's chunk `ID`, the consecutive integers 1..N in the fragments' order — §6. **Unique within its session** (`scenes_run_id_idx_unique` on `(run_id, idx)`, `assign-scene-identifiers`, JOS-144, Decision 2), not across sessions. Locked once the chunk exists (see *Store-enforced locks*). The UUID `id` stays the internal key routes and foreign keys use.
- `instruction`: the skeleton's generic stage input, still used by the skeleton-stub scenes the retry/concurrency/pause tests exercise (`test/orchestrator.test.ts`, via `createScene`). Registration sets it equal to `image_instruction` at first (so the two never start apart), but **only a skeleton scene's `instruction` is ever corrected** — `hasImageInstruction(scene)` (`orchestrator.ts`) is the one predicate both `launchSceneStage`'s dispatch and a correction's target-column choice read, so a real chunk (non-empty `image_instruction`) always corrects `image_instruction`, never `instruction` (`retry-or-correct-image`, JOS-157, Decision 4). Not read by the real image stage (`generate-chunk-image`, JOS-145) at all.
- `prompt`: the PRD's `PROMPT`, the exact fragment of the script this chunk narrates — §3. Set at registration, **locked** afterwards. The fragments joined in order reproduce the script apart from whitespace (§4.2), which registration checks.
- `image_instruction`: the PRD's `IMAGE`, generated by the reasoning provider at registration — §3, §5 step 5. This is what the real image stage sends to the provider (JOS-145) and what a correction on a real chunk updates (JOS-157). Correctable only while the scene is `failed` with no stored image (`result IS NULL`) — one conditional `UPDATE … WHERE id = ? AND run_id = ? AND status = 'failed' AND result IS NULL`, scoped by session, that sets `image_instruction` and `status` together (`correctImageInstruction` in `db.ts`); a lost race (the scene already moved out of `failed`) changes nothing and is reported the same as "not failed", never a thrown error. A plain retry uses the equivalent `markSceneForManualRetry`, which changes `status` only.
- `video_instruction`: the PRD's `VIDEO`, generated with `IMAGE` — §3. Correctable after a failed clip stage (§10.3) through `correctVideoInstruction` (JOS-158).
- `narration_start_seconds` / `narration_end_seconds`: the chunk's narration interval, in seconds from the start of the voice-over — §3, §7.3. Nullable `REAL` columns, both set together by registration (`assign-narration-intervals`, JOS-143, migration 9) and **locked** afterwards. They come from the same `unitBoundaries` array that measured the chunk (D11 rule A: a chunk absorbs the silence that follows it), so a session's intervals, in chunk order, start at 0, each begins exactly where the previous one ends, and the last ends at the voice-over's `duration_seconds`; registration checks this before writing anything. Both are null only for scenes created by the pre-decomposition skeleton path. Exposed read-only as `narrationInterval: { startSeconds, endSeconds }`.
- `requested_duration_seconds` / `duration_warning`: the video provider's admitted clip duration requested for this chunk, and an over-maximum warning when one applies — §7.2, §6.1.1. Nullable `INTEGER`/`TEXT` columns, both set together by registration (`request-admitted-clip-duration`, JOS-147, migration 10) from the chunk's own `narration_start_seconds`/`narration_end_seconds` (never recomputed from a later admitted-durations configuration), and **locked** afterwards. `requested_duration_seconds` is the admitted duration needing the smallest speed change to match the narrated interval (not the fewest seconds), an exact tie going to the longer duration; `duration_warning` is set to `exceeds-maximum` only when the interval is narrated longer than the provider's largest admitted duration (an unsplittable sentence) — not a failure. Both are null only for scenes created by the pre-decomposition skeleton path. Exposed read-only as `requestedDurationSeconds: number` and, when set, `durationWarning: "exceeds-maximum"`. Sending the clip request at this duration belongs to `generate-chunk-video` (JOS-146).
- `speed_factor` / `speed_factor_warning`: the speed-adjustment factor the requested duration implies, and a warning when it exceeds the hardcoded acceptable limit — §7.2, AC23. Nullable `REAL`/`TEXT` columns, both set together by registration (`record-speed-adjustment-factor`, JOS-148, migration 11), and **locked** afterwards, mirroring the requested-duration pair above exactly. `speed_factor` is `closestAdmittedDuration`'s own `speedRatio` for the chosen duration (`max(requestedDurationSeconds / narratedDurationSeconds, narratedDurationSeconds / requestedDurationSeconds)`, always >= 1) — passed through, not recomputed independently, so it can never disagree with the duration-selection rule. `speed_factor_warning` is set to `exceeds-limit` only when the factor exceeds `SPEED_FACTOR_LIMIT` (`config/providers.ts`, currently `2.0`) in effect at registration; independent of `duration_warning` (a chunk may carry either, both, or neither). Both are null only for scenes created by the pre-decomposition skeleton path. Exposed read-only as `speedFactor: number` and, when set, `speedFactorWarning: "exceeds-limit"`, alongside `requestedDurationSeconds`/`durationWarning` on the session/scene read and in the frontend's scene-details panel (`SceneRow.tsx`).
- `status`: one of the seven chunk states in §8.2. `image-complete` lands after the image stage succeeds (`generate-chunk-image`, JOS-145). `generate-chunk-video` (JOS-146) adds the full `video-generating → chunk-complete` transition: a chunk at `image-complete` with a non-null `requested_duration_seconds` automatically launches the clip stage; a successful clip moves it to `chunk-complete`. The skeleton's own generic-stub scenes (`test/orchestrator.test.ts`) stop at `image-complete` because their `requested_duration_seconds` is null.
- `attempts`: attempt count within the **current stage's** 1+3 retry cycle — §10.1. The counter resets to 0 when the video stage starts (`resetAttemptsForVideoStart`), so a chunk that consumed 3 image-stage attempts starts the video stage fresh at 1. Per-stage attempt history lives in `provider_requests.stage` (see §3 below).
- `current_request_id`: the in-flight provider request's external id, or null. For the image stage (since `follow-fal-image-queue`, JOS-239) it holds the fal.ai request id once the request was submitted (diagnostics only: the address to follow it is kept in memory, and a restart settles an image scene as an interrupted attempt). Used by boot reconciliation to resume interrupted video polls: a scene found `video-generating` at boot resumes polling the same task, counting the wait from its persisted `video_request_sent_at` (from the boot when none is stored). Past the video phase limit (`PER_PHASE_MAX_TIME_SECONDS.video`, 1200 s) the task keeps being followed, and no new task is sent; a task still unfinished at the clip wait ceiling (`videoTaskCeilingMs()`, twice the limit, 2400 s, JOS-204) fails the scene as not retryable.
- `last_error`: the most recent failure reason, when applicable
- `result`: the **relative path** to the image artefact written under the session's project folder — §12.2. Unchanged by the video stage: after `chunk-complete` this still points to the image file. The clip's path lives in `video_result`.
- `provider`: the provider identifier bound to the **image** stage (§11.2), written once on the first real image attempt. Defaults to the sentinel `stub-image-provider` until bound. **Never exposed as is:** the session read shows a readable provider per stage instead (see *Stage diagnostics* below).
- `video_provider`: the provider identifier bound to the **video** stage, written once on the first real clip attempt (`bindSceneVideoProvider`). Null until the video stage starts. (Added in migration 12.)
- `video_result`: the **relative path** to the MP4 clip written under the session's project folder — always `scene-<idx>.mp4`. Written by `commitSceneVideoResult` at `chunk-complete`. Null until then. (Added in migration 12.)
- `rebuild_count`: INTEGER NOT NULL DEFAULT 0 (migration 26, `rebuild-scene`, JOS-235). How many times the User rebuilt this scene. `sceneFileStem` names the scene's files with it: `scene-N` while 0, `scene-N-r{k}` after the k-th rebuild (`scene-N-r{k}-attempt-A.<ext>` for the image, `scene-N-r{k}.mp4` for the clip), so a rebuild never meets an existing file and the earlier files stay on disk. The page's image and download URLs end in `?r={k}` for the same reason. `markSceneForRebuild` increments it in one transaction that also returns the scene to `submitted`, clears `result`, `video_result`, the request columns and `attempts`, stores any edited `image_instruction` / `video_instruction` (the legacy `instruction` for a skeleton scene), and deletes the scene's `scene_results` and `scene_video_results` rows (a rebuild is the one place a scene's result is withdrawn). Providers, requested duration and narration interval are not touched. `markSceneForClipRebuild` (`rebuild-scene-clip-only`) is the clip-only variant: it accepts only a `chunk-complete` scene with `result` and `video_result`, returns it to `image-complete`, clears only `video_result`, the request columns and `attempts`, stores any edited `video_instruction`, and deletes only its `scene_video_results` row. `result`, `scene_results` and `image_instruction` are kept, so the video stage makes the new clip from the stored image. It also increments `rebuild_count`.
- `video_request_sent_at`, `video_request`: the clip request in flight (`show-video-request-status`, JOS-200): the instant it was sent (ISO 8601 TEXT) and the JSON of what the page may show of its body, `{ prompt, duration, resolution, firstFrame }`, where `firstFrame` is the scene's image named (`scene <n> image`), never the provider's upload URL. Written when the submit returns (`recordVideoRequestSent`) from the adapter's sent body reduced to that allow-list (`allowListVideoRequest`); cleared by `markVideoGenerating` at the start of each attempt, so a retry never shows the previous request; they are not locked. Both are null for a scene that has no request in flight. The scene representation's `videoRequest` is derived from them only while `status` is `video-generating`, with an estimate computed on read from `provider_requests` (success rows of the same provider; the same requested duration when at least 3 exist). (Added in migration 24.) Since `show-clip-task-liveness` (JOS-233) `videoRequest` also carries `taskId` (read from `current_request_id`, which holds the provider's own task id once the request is sent), `waitEndsAt` (`video_request_sent_at` + `videoTaskCeilingMs()`, derived on read) and `lastCheckedAt` (the last "still running" answer, kept in memory per scene and task and **not stored**: after a restart it is null until the first poll answers). No column or migration.

**Per-scene download availability is derived, not stored** (`download-scene-results`, JOS-163). Whether `GET /sessions/:sessionId/scenes/:sceneId/download/image` and `.../download/video` serve a file is decided from `result`/`video_result` being set, the same two columns above — there is no `image_available`/`clip_available` flag. The session read's `scene.downloads.{imageUrl,clipUrl}` mirrors the same check (present only when the corresponding column is set), so the two can never disagree.
- `provider_mode` / `provider_latency_ms`: skeleton-only fields for the generic-stub provider; not read by the real image or video stages

**Derived `affectedStage`** (exposed on the scene payload, not stored): when a scene is `failed`, `affectedStage` is `"image"` if `result` is null (the image stage never succeeded) or `"video"` if `result` is non-null (the image succeeded, the clip failed). This is the reliable signal for the frontend and the shared recovery dispatcher (`retry-or-correct-image`, JOS-157; `retry-or-correct-clip`, JOS-158). Image recovery conditionally updates only the image instruction and returns to `submitted`; clip recovery conditionally updates only `video_instruction` (for a correction) and returns to `image-complete`. Both preserve all other stage results and scene data, require the session/scene pair, and launch only after the store accepts the conditional write. A paused retry/correction publishes the held scene snapshot and makes no provider request until continue.

**Relationships:** many scenes belong to one session; one scene has many stage attempts (provider requests) and at most one committed result.

**Keying at the read boundary** (`consult-session`, JOS-135, Decision 2): a scene is looked up by the pair `(session id, scene id)`, never by scene id alone — `id` is only unique *within* its owning session, so a repository method that took just the scene id could return a different session's scene of the same id. `getSceneForRun(runId, sceneId)` enforces this at the data-access layer, not by a caller-side check after the fact. The same story's file-reference resolution refuses any path that resolves outside the requesting session's own `project_folder` (Decision 2, reusing `define-persistence` Decision 4's folder-scoping), so a scene result cannot be read through a different session's address either.

**Stage diagnostics** (`see-provider-and-attempts`, JOS-166, PRD §3). Which provider each stage used and how many attempts it made are **derived on every read and never stored**: a scene's image and clip counts are the number of its `provider_requests` rows with `stage = 'image'` or `'video'` (one grouped query per session), and a phase's session-level counts are the number of `stage_attempts` rows of its stages, with the provider of the latest one. `scenes.attempts` is **not** that total: it is the current cycle's attempt number and restarts for the clip stage. The decomposition's reasoning call is stored as attempts of stage `decomposition` (provider `openai-decomposition`, recorded by `retry-decomposition`); the representation calls that stage `instructions` so it is not confused with the decomposition *phase*, which also holds `timestamps`. A stored provider identifier is mapped to a name and model through `backend/src/stageDiagnostics.ts`; an identifier with no entry is shown as an unknown provider and never echoed. Only the name, the model and the count leave the backend: no request id, error code or message, credential or endpoint path.

### 3. Provider request / stage attempt (`provider_requests` table)

An append-only record of one attempt to call the provider for a scene. PRD §10.1, §10.3, §11, §11.2.

**Fields:**
- `id`: the external request identifier — without this, restart resumption (§12.1) is impossible
- `scene_id`: the scene this attempt belongs to (Foreign Key)
- `sent_at`: when the request was recorded — written **before** the request is sent (Decision 2), so a crash between send and response still leaves a trace
- `latency_ms`, `mode`: skeleton-only fields the stub provider uses to compute its outcome deterministically
- `attempt_number`: sequence within the current stage's 1+3 budget — §10.1. Image and video stage attempts are numbered independently (the counter resets at stage transitions).
- `stage`: which stage this attempt belongs to — `'image'` or `'video'`. NOT NULL, defaults to `'image'` so existing rows are backward-compatible. Tells boot reconciliation which adapter to use when resuming a `video-generating` scene. (Added in migration 12.)
- `provider_id`: the provider the scene's stage was bound to when the attempt was recorded (`scenes.provider` for an image attempt, `scenes.video_provider` for a clip attempt) — nullable TEXT, added in migration 21 (`record-attempt-provider`, JOS-222) and backfilled from the scene's current binding. It does not change when the stage is later moved to another provider; it is null for a clip attempt whose scene had no clip binding. Stage diagnostics and telemetry do not read it yet.
- `resolved`: whether this specific request's delivery has been processed (guards against redelivering the same delivery — a different, narrower concern than the scene-level idempotency below)

**Never updated in place** once written except to flip `resolved`: each retry inserts a **new** row rather than mutating the previous attempt (Decision 1) — proven by a manual endpoint test.

### 4. Scene result commit (`scene_results` table)

The actual idempotency guarantee. PRD §12.1 ("more than one success confirmation for the same generation must not duplicate a result").

**Fields:**
- `scene_id`: **Primary Key** — this is the whole mechanism. A second attempt to insert a row for a scene that already has one is rejected by the store itself, not by application code that read a flag first (Decision 3, `define-persistence`, the change's central finding — see `docs/adr/0002-persistence.md`).
- `result`: the committed relative artefact path
- `committed_at`: when the commit happened

### 4b. Video result commit (`scene_video_results` table) — `generate-chunk-video`, JOS-146, migration 12

The clip-specific idempotency guarantee, mirroring `scene_results` for the video stage. A second `commitSceneVideoResult` call for the same scene is refused by the store's primary key (`ArtefactAlreadyExistsError` via `commitSceneVideoResult`).

**Fields:**
- `scene_id`: **Primary Key** (Foreign Key) — one clip per scene. A second insert is refused.
- `result`: the committed relative clip path (`scene-<idx>.mp4`)
- `committed_at`: when the commit happened

**Why per-scene artefacts are two columns, not a table.** `scenes.result` (image) and `scenes.video_result` (clip), each guarded by its own commit table (`scene_results`, `scene_video_results`), because the PRD fixes exactly one image and one clip per scene and the final video belongs to the session (`runs.final_video_path`). A generic artefacts table would only pay off if a scene could hold a variable number of artefacts, which nothing in the PRD asks for (`harden-backend-foundation`, JOS-186, Decision 5; recorded in `docs/adr/0002-persistence.md` § Risks).

### 4c. Pause edits (`scene_pause_edits` table) and rebuilt final videos (`final_video_builds` table) — `adjust-scene-pause`, JOS-190, migration 16

The pause after a scene is **derived, never stored**: the scene's `narration_end_seconds` minus the end of its last spoken character, found by locating the scene's `prompt` in the script and reading the stored character timestamps (`backend/src/scenePause.ts`, `sessionPauses.ts`). The last scene's interval ends at the voice-over's end, so its pause runs to the audio's end. A scene with no `prompt`, or whose timestamps do not match the script, has no pause and cannot be edited.

- `scene_pause_edits`: `scene_id` (PK, FK to `scenes`), `run_id` (FK to `runs`, indexed), `pause_seconds` (REAL, ≥ 0), `updated_at`. **The only mutable timing data in the model, on purpose:** it holds User intent (the dial is meant to be turned more than once), never generated output, and no locked column is read from or written to by it. Setting a scene back to its original pause deletes the row, so "no row" always means "the original pause".
- `final_video_builds`: `run_id` (FK), `version` (≥ 2), `path`, `pauses` (JSON, scene id → the pause that build applied), `created_at`; primary key `(run_id, version)`. **Write-once** (no-update and no-delete triggers). The original `final-video.mp4` is version 1 and has no row (no backfill).
- `runs.final_video_path` keeps pointing at the **current** version. A rebuild moves it with a compare-and-set (`UPDATE … WHERE final_video_path = <the path the rebuild saw>`), so two rebuilds that both finish cannot both become current; the loser's attempt ends as `superseded`. This relaxes "written once" for this one column, only through `replaceFinalVideoPath`.
- `runs.image_sweep_at` (nullable TEXT, migration 27, `follow-fal-image-queue`, JOS-239): when the session's one end-of-session image retry ran (ISO 8601), or null while it has not. Set by `claimImageSweep`, a conditional `UPDATE … WHERE image_sweep_at IS NULL` that succeeds for one caller only, so the retry runs once per session and survives a restart. The migration sets it for every run that already had a failed scene, so earlier failures are not retried unasked. Which scenes the retry covers is derived, not stored: failed at the image stage (no stored image) and whose latest image `provider_requests` row is not `not_retryable_failure`.
- `runs.final_video_stale` (INTEGER NOT NULL DEFAULT 0, migration 26, JOS-235): 1 when a scene was rebuilt after the current final video was built. Set by `markSceneForRebuild` and `markSceneForClipRebuild` (only while a final video exists), cleared by `clearFinalVideoStale` when a rebuild of the final video succeeds, and exposed as `finalVideo.staleScenes`. Since JOS-282 (design Decision 15) also set by keeping a narration take. The flag never launches an assembly: `triggerAssemblyIfReady` assembles a session with a final video only when `rebuild_requested_at` is set by the User's "Rebuild final video", and continue and restart ignore it. A failed rebuild leaves the flag set, so "Rebuild final video" stays offered.
- `runs.rebuild_requested_at` (nullable TEXT): a rebuild asked for and not yet finished, possibly held by a pause. Set by `requestFinalVideoRebuild` (only while a final video exists and none is outstanding), cleared when the rebuild succeeds, ends in failure, or is settled by a restart.
- **Pending edits** = the stored edits differ from the latest build's `pauses` (`{}` for version 1). Derived on every read.
- The effective intervals of a rebuild are a pure function of the stored intervals and the edits (`applyPauseEdits`): the stored intervals are never written. Each rebuild is an `assembly` stage attempt in a new cycle; a failed rebuild is recorded on its attempt only and never as `runs.failure`.

### 4d. Telemetry settings (`telemetry_settings` table) — `add-observability-telemetry`, JOS-199, migration 17

One row per install (`id = 1`, enforced by a CHECK), created by the migration with every signal off. It belongs to the install, not to a session, so no other table references it.

- `errors`, `provider_usage`, `product_usage` (INTEGER, 0 or 1, default 0): the three consent flags, one per signal. A signal is exported only while its flag is 1; the flags are checked when a record is made, so a change applies at once.
- `answered_at` (nullable TEXT): when the User first answered the consent dialog. `NULL` means "never asked", and the frontend opens the dialog while it is `NULL`. Saving the dialog with every box off still sets it, and so does "Not now" or Escape the first time (the client sends an all-off save), so the User is not asked again.
- `install_id` (TEXT, a ULID created by the migration): a random identifier for this install, sent as the `service.instance.id` resource attribute so installs can be counted. It is never returned by the API and is not derived from the machine or the User.

Mutable on purpose, like `scene_pause_edits`: it holds the User's intent, not generated output. Written only by `saveTelemetryConsent`; read by `getTelemetrySettings`.

### 4e. Active providers (`active_providers` table) — `change-active-provider-from-admin`, JOS-171, migration 18

One row per stage the Administrator has chosen a provider for on `/admin`; no row means the settings-file provider. It belongs to the install, not to a session.

- `stage` (TEXT, Primary Key): `reasoning`, `voice`, `alignment`, `image` or `video`.
- `provider_id` (TEXT): the adapter chosen. It must be an adapter the build ships for that stage; a row naming one it no longer ships is ignored (the settings default applies, with one warning) and `GET /admin/providers` reports it as `orphanedChoice`.
- `changed_at` (TEXT): when the choice was made. Only the last choice is kept here; the history is the `provider_changes` log (4i).

Mutable on purpose, like `telemetry_settings`: it holds the Administrator's intent. Written only by `upsertActiveProviderChoice` (through `setActiveProvider`); read on every bind by `activeProviderId(stage)`, with no cache, so a change applies to the next bind with no restart.

**The binding rule, for all five stages.** A stage instance is bound to a provider once, at its first attempt, to the provider `activeProviderId(stage)` returns at that moment: `runs.voice_provider_id`, `runs.decomposition_provider_id` and `runs.alignment_provider_id` per session, `scenes.provider` (image) and `scenes.video_provider` (video) per scene. The write only succeeds while the binding is unset, so it is never overwritten. Automatic and manual retries read the binding, never the active provider, and nothing switches a stage to another provider when its retries are exhausted. A change of the active provider never touches a completed result.

### 4f. Provider profiles (`provider_profiles` table) — `manage-providers-from-admin`, JOS-218, migration 19

One row per provider the Administrator can choose for a stage. It belongs to the install, not to a session. The migration creates the table empty; the first start after it seeds one profile per stage from the settings (`seedProviderProfiles`), and seeds again lazily when a store was emptied.

- `id` (TEXT, Primary Key): what a binding stores. The five profiles created from the settings keep the identifiers the database already stored (`openai-decomposition`, `ElevenLabs`, `elevenlabs-forced-alignment`, `Fal.ai`, `RunningHub`), so no stored binding or attempt changes; a profile added on `/admin` gets a ULID. The image model and the video endpoint path an earlier build stored are aliases of the seeded image and video profiles.
- `stage` (TEXT): `reasoning`, `voice`, `alignment`, `image` or `video`. `adapter_type` (TEXT): an adapter type the build ships for that stage (`openai-reasoning`, `elevenlabs-voice`, `elevenlabs-alignment`, `fal-image`, `runninghub-video`). Neither changes after creation.
- `label` (TEXT): the display name, unique within the stage (case-insensitive). `parameters` (TEXT, JSON): validated by the adapter type's schema; it never holds a host or a URL.
- Price (JOS-226, `add-provider-price-per-unit`): `parameters` may also hold `pricePerUnit` (a number, zero or greater) and `priceCurrency` (a three-letter ISO 4217 code, stored upper-case), **both or neither**. A profile with neither is *unpriced*; a price of `0` is a price (a free provider), not unpriced. Set only on `/admin`; the settings files reject the keys, and the price never reaches a vendor request. No migration: existing profiles are unpriced.
- `api_key_encrypted` (nullable TEXT): `base64(iv ‖ ciphertext ‖ tag)` from AES-256-GCM with a new IV on every write. The 32-byte master key is a separate file (`PROVIDER_KEY_PATH`, default `data/provider-keys.key`, mode 0600), never in the database. No key is stored for a profile that relies on the legacy environment or secrets-file key.
- `retired_at` (nullable TEXT): set when a profile that sessions, scenes or attempts are bound to is deleted. A retired profile is not offered and cannot be chosen, but still resolves, with its parameters and key, for what is bound to it.
- `created_at`, `updated_at` (TEXT).

Mutable on purpose: it holds the Administrator's configuration. Written by `providerProfiles.ts` and the key store (`keyStore.ts`); `active_providers.provider_id` refers to a profile `id`. The registries are built from it and rebuilt when it changes.
### 4g. App settings (`app_settings` table) — `admin-visual-style-prompt`, JOS-201, migration 20

One row per install (`id = 1`, enforced by a CHECK), inserted by the migration with an empty style and no image. It belongs to the install, not to a session; sessions copy `visual_style_prompt` from it at creation (see `runs.visual_style_prompt`).

- `visual_style_prompt` (TEXT NOT NULL DEFAULT `''`): the visual style prompt, trimmed, 0 to 8,000 characters (checked at the API boundary). Sent to the reasoning provider as a delimited "creative direction" block that comes before the fixed contract, so the pipeline rules win on any conflict. It is never logged; only its length is.
- `reference_image_path` (nullable TEXT): the optional reference image's path, **relative to the app data directory** (the folder that holds the database), always `admin/reference-image.<png|jpg|webp>`; one file at a time, replaced on upload. Never returned by the API; only `GET /admin/settings/reference-image` streams the file. The file is written under a temporary name and renamed into place, so a failed upload leaves no partial file.
- `reference_image_content_type` (nullable TEXT): `image/png`, `image/jpeg` or `image/webp`; null together with the path.
- `updated_at` (TEXT NOT NULL): set on every save.

A session copies the reference image at creation (`runs.reference_image_*`, §1) and the image stage sends that copy to the image provider (PRD §11.5, JOS-202); this row is only the install's current choice. Mutable on purpose, like `telemetry_settings`: it holds the Administrator's intent, not generated output. Written only by `saveVisualStylePrompt`, `saveReferenceImage` and `clearReferenceImage`.

### 4h. Phase instants (`phase_instants` table) — `record-phase-instants-and-pipeline-report`, JOS-228, migration 22

One row per session and pipeline phase, so the Administrator's pipeline-time report can say how long each phase took.

- `run_id` (TEXT NOT NULL, Foreign Key to `runs`) and `phase` (TEXT NOT NULL, one of `voice-over`, `decomposition`, `scenes`, `assembly`): the Primary Key together.
- `started_at` and `ended_at` (nullable TEXT, UTC ISO 8601): each written once, the first write wins (`stampPhase`), so a retry, a rebuild or a restart never moves an instant.

Where they are written, all in `db.ts`: the first attempt of the phase's stage (`insertStageAttempt`: voice-over, `timestamps`/`decomposition`, assembly; the sent instant, or the queued instant for a scheduled attempt) starts voice-over, decomposition and assembly; `insertVoiceOver` ends voice-over; `insertRegisteredScenes` ends the decomposition and starts the scenes phase at the same instant; `markChunkComplete` ends the scenes phase when no scene of the session is left incomplete; the first `setFinalVideoPath` ends assembly. Sessions from before migration 22 have no rows, and nothing is estimated for them.

### 4i. Provider changes (`provider_changes` table) — `record-provider-changes`, JOS-229, migration 25

An append-only log of the Administrator's provider changes, for the provider-changes report. It belongs to the install; no function updates or deletes a row (only the test reset empties it).

- `id` (INTEGER, Primary Key, AUTOINCREMENT) and `changed_at` (TEXT NOT NULL, UTC ISO 8601), indexed.
- `kind` (TEXT NOT NULL): `active-provider` (the active provider of a stage was changed) or `failed-stage-move` (a failed stage was moved to the active provider).
- `stage` (TEXT NOT NULL): `reasoning`, `voice`, `alignment`, `image` or `video`.
- `run_id` (nullable TEXT, Foreign Key to `runs`): the session of a move, null for an active-provider change. `scene_id` (nullable TEXT, Foreign Key to `scenes`): the scene of an image or video move, null otherwise.
- `previous_provider_id`, `previous_provider_label`, `new_provider_id`, `new_provider_label` (TEXT NOT NULL): the providers with their display names as the Administrator saw them (copied, so a rename or a removed profile does not change the entry). For a first choice over a settings default, the previous provider is that default.

Written by `recordProviderChange` (`db.ts`), inside the transaction of the change: `setActiveProvider` writes it only when the active provider actually changes, and `moveFailedStage` writes it after the rebind succeeded. Migration 25 creates the table empty: `active_providers` kept no history, so earlier changes cannot be reconstructed.

### 4j. Narration takes (`narration_takes` table) and the current narration — `redo-scene-narration`, JOS-282, migration 28

A take is the User's confirmed re-reading of consecutive scenes, made after the final video exists (PRD §7.3). It is its own record, not a pipeline stage: it adds no `provider_requests` row and no stage attempt.

- `id` (TEXT, Primary Key, ULID), `run_id` (FK to `runs`), `number` (INTEGER ≥ 1, unique per run): the take's order in the session, which names its files (`narration-take-<n>.mp3`, `-provider-timestamps.json`, `.flac`, `-timestamps.json`, `-preview.m4a`, all written with `writeArtefactOnce`).
- `base_version` (INTEGER ≥ 1): the narration version the take was spliced into. `first_scene_id` and `last_scene_id` (FK to `scenes`): the range read again. `text_length` (INTEGER ≥ 1): the characters sent; the text itself is not stored, since it is part of the locked script.
- `provider_id` (TEXT): the voice provider bound to the session (the active one for a session with none).
- `state`: `generating` → `ready` or `failed`; `ready` → `kept` or `discarded`. `failure` (nullable TEXT) is a sentence for the page. A take still `generating` at boot is failed with "The app restarted before the new reading arrived. Try again." and is not sent again.
- `provider_outcome` (nullable): `success`, `transient`, `not-retryable` or `timed-out`; null while no answer has come. The provider-usage report counts a take as a voice-over attempt (units = `text_length`) once this is set. `provider_request_id`, `requested_at`, `sent_at`, `finished_at` and `decided_at` record the rest.
- `take_audio_path`, `take_timestamps_path`, `narration_path`, `narration_timestamps_path`, `preview_path` (nullable TEXT): relative to the project folder, set when the take is `ready`.
- At most one open take per session: the partial unique index `narration_takes_one_open_per_run` on `run_id` where `state IN ('generating', 'ready')`.
- **Protection:** no row is ever deleted (`narration_takes_no_delete`), and a `kept` or `discarded` row never changes (`narration_takes_no_update`). A `generating` or `ready` row is still updated as the take moves on.
- **Keeping** is one transaction: the take becomes `kept`, the pause edits of its scenes are deleted, and `runs.final_video_stale` is set. No assembly is launched: the User rebuilds the final video, which `rebuildFinalVideo` refuses with `take-in-progress` while a take is `generating` or `ready` (`hasOpenNarrationTake`).

**The current narration** is derived and never stored (`currentNarration`, `db.ts`). With no kept take, it is version 1: `voice-over.mp3` and `narration-timestamps.json`. Otherwise it is version 1 + the number of kept takes, and its files are the latest kept take's `narration_path` (16-bit FLAC, sample-for-sample the base outside the section, with the base's sample count) and `narration_timestamps_path`. The assembly, `loadSessionPauses` and `buildAssemblySubtitles` read the narration only through it. A spliced narration is encoded once to AAC for the mux. `voice_overs`, `narration_timestamps`, the stored MP3 and the scenes' intervals are never modified by a take.

Migration 28 creates the table empty: every existing session reads as narration version 1.

### 5. Schema migrations (`schema_migrations` table)

Tracks which versioned migrations have been applied, so an existing session's data survives a schema upgrade (§11.2, Decision 6). Fields: `version` (Primary Key), `applied_at`. Migration 5 adds the three session-content triggers and migration 6 the two voice-over triggers (`lock-script-and-narration`, JOS-137); migration 7 adds `prompt`, `image_instruction` and `video_instruction` to `scenes`, the unique chunk-number index and the four chunk triggers (`assign-scene-identifiers`, JOS-144); migrations 5 and 6 are separate because a database that had already applied 5 must still receive the voice-over triggers, and an applied migration is never edited. Migration 8 adds `narration_timestamps` and its two triggers (`obtain-narration-timestamps`, JOS-139). Migration 9 adds `scenes.narration_start_seconds` and `scenes.narration_end_seconds` with one lock trigger each (`assign-narration-intervals`, JOS-143); its triggers are built from their own constant, not from the array migration 7 uses, so migration 7 is unchanged. Migration 10 adds `scenes.requested_duration_seconds` and `scenes.duration_warning` with one lock trigger each (`request-admitted-clip-duration`, JOS-147), built from a constant of its own for the same reason migration 9's was. Migration 11 adds `scenes.speed_factor` and `scenes.speed_factor_warning` with one lock trigger each (`record-speed-adjustment-factor`, JOS-148), the same pattern again. Migration 12 (`generate-chunk-video`, JOS-146) adds `scenes.video_provider` (nullable TEXT) and `scenes.video_result` (nullable TEXT), a `stage` column (NOT NULL DEFAULT `'image'`, TEXT) to `provider_requests`, and the `scene_video_results` table — the clip idempotency guard — with a Foreign Key on `scene_id`.

### 5b. Voice-over (`voice_overs` table) and stage attempts (`stage_attempts` table) — `generate-voice-over`, JOS-136, migration 4

**The voice-over** is the session's single narration, generated once from the whole script. PRD §5 step 2, §11.2, §12.2. Fields:
- `run_id`: the owning session (Primary Key, Foreign Key) — one voice-over per session, enforced by the key (Decision 8)
- `audio_path`: the **relative path** of the MP3 in the session's project folder, always `voice-over.mp3`
- `timestamps_path`: the relative path of the provider's native timestamps, `voice-over-timestamps.json`, stored raw and uninterpreted, as the provider's own alignment object (for ElevenLabs `{ characters, character_start_times_seconds, character_end_times_seconds }`, one entry per character); null when the provider returned none. Interpreting it, and deciding whether it is usable, belongs to the timestamps stage (US-05, US-06), which reads this file and falls back to alignment when it is absent or unusable
- `duration_seconds`: measured by probing the stored MP3, never the provider's claim (Decision 7); always greater than zero
- `size_bytes`: the MP3's size
- `native_timestamps_available`: whether the provider returned timestamps (`1`) or not (`0`)
- `provider_request_id`: the provider's own request identifier, nullable; kept for diagnosis and never exposed by the API
- `completed_at`: when the voice-over was stored

The MP3 and the timestamps file are written once (`writeArtefactOnce`) before the record is inserted, and the record is locked against update and delete (see *Store-enforced locks*). A success confirmation that arrives twice, or concurrently, leaves one record and one MP3 (Decision 8). The API exposes `provider`, `durationSeconds`, `nativeTimestampsAvailable` and `completedAt` on the session read, and never the file paths, the request id or the audio itself (Decision 11, PRD §12.3).

**Stage attempts** (`stage_attempts`) record every attempt of a stage instance before its request is sent (Decision 2); only the outcome columns are filled in afterwards. Fields: `id` (Primary Key), `run_id` (Foreign Key), `stage` (`voice-over`, `timestamps`, `decomposition`, `image` or `video`), `scene_id` (null for the session-level stages), `stage_instance_key` (`<session>:<stage>`, or `<session>:<scene>:<stage>` for `image` and `video`; the unit the retry budget belongs to, `bounded-retry-policy` Decision 1), `cycle` (from 1; a manual retry opens the next one), `sequence_in_cycle` (1 to 4, checked by the store), `attempt_trigger` (`initial`, `automatic` or `manual`), `provider_id` (nullable until the attempt is sent), `attempt_number` (unique per `run_id` and `stage`), `queued_at`, `sent_at` (null while `scheduled`), `due_at` (when a scheduled attempt may be sent), `outcome` (`scheduled`, `in-flight`, `success`, `transient`, `not-retryable`, `timed-out`, `late-success`, `superseded` or `cancelled`, checked by the store), `finished_at`, `external_request_id`, `error_code` and `error_message` (a cause written for a person, never the script text or a credential), and `late_result_at` (when a result arrived for an attempt that had already timed out; null otherwise). `(stage_instance_key, cycle, sequence_in_cycle)` is unique, so no mechanism can record a fifth attempt in a cycle (`bounded-retry-policy` Decision 3, migration 14; migration 13 belongs to JOS-149). A `voice-over` attempt with outcome `in-flight` is what makes the session `voice-over-generating`; an automatic retry waiting for its delay is `scheduled`, which adds no state: the session stays in progress and shows no failure until the cycle is spent. The attempt that confirms the voice-over finishes with `success`. Attempts are never updated except to complete them, and earlier cycles stay readable.

**A manual voice-over retry** (`retry-voice-over`, JOS-155) adds data but never removes any. It opens the next cycle on the session's `voice-over` stage instance with one `scheduled` attempt whose `trigger` is `manual` (JOS-184's `startNewCycle`), and clears `runs.failure`. That scheduled attempt is the pending retry: there is no retry table or flag. The retry sends the stored script to the provider bound in `runs.voice_provider_id` (write-once, never rebound). A successful retry adds the one MP3 and the `voice_overs` row; a failed one leaves everything earlier unchanged and writes a new `runs.failure`. Earlier attempts stay for diagnostics.

**Waiting for a slot** (`limit-provider-requests-per-stage`, JOS-167). A session-level attempt (`voice-over`, `timestamps`, `decomposition`) is recorded `scheduled` with trigger `initial` and `due_at = queued_at`, then sent through its stage's slot. While it is `scheduled` with trigger `initial` and no `sent_at`, it is waiting for a slot: `queued_at` is when it became ready and `sent_at` is stamped when it takes its slot, so waiting is neither an attempt used nor execution time. No new column or outcome.

**Timeout outcomes** (`stage-execution-time-limit`, JOS-185, migration 15). `timed-out` is a sent attempt that had no result after its stage's maximum time, counted from `sent_at` (never from `queued_at`); the retry policy treats it as a transient failure, so a manual retry can start from a stage whose cycle ended in timeouts. Its result may still arrive: `late-success` (accepted as the stage instance's result, with `late_result_at`) or `superseded` (the stage instance already had a result, or a manual retry opened a new cycle; discarded). `superseded` is also the outcome of an on-time attempt whose result collided with an accepted late one. `cancelled` is a scheduled retry that was never sent because a late result made it unnecessary. Each transition is one conditional `UPDATE`, so exactly one of two racing paths wins:

| From | To | When |
| --- | --- | --- |
| `in-flight` | `timed-out` | the watcher finds the attempt past its deadline (a result that arrived first wins instead) |
| `timed-out` | `late-success` | a result arrives and the stage instance has no result yet |
| `timed-out` | `superseded` | a result arrives and the stage instance already has one, or a newer cycle exists |
| `scheduled` | `cancelled` | a late result is accepted before the retry is sent (the scheduler's claim, `scheduled` → `in-flight`, is the competing update) |

A late failure is recorded in `error_message` of the `timed-out` attempt and changes nothing else. A stage whose maximum time is `undetermined` in the constants module (assembly today) has no deadline and is never timed out.

**Relationships:** one session has at most one voice-over and many stage attempts; a voice-over exists only after a successful `voice-over` attempt.

### 6. Narration timestamps (`narration_timestamps` table)

Where each character of the script sits in the narration, obtained once per session at the start of the decomposition phase. PRD §5 step 3, §10.3, §11.1 (`obtain-narration-timestamps`, JOS-139).

**Fields:**
- `run_id`: the owning session (Primary Key, Foreign Key) — one record per session, enforced by the key
- `mechanism`: `native` (the voice provider's own timestamps) or `alignment` (the alignment stage's forced alignment of the MP3 against the script) — checked by the store
- `path`: the **relative path** of the file holding the timestamps, always `narration-timestamps.json` in the session's project folder — §12.2
- `character_count`: the number of characters stored
- `obtained_at`: when they were stored

The file holds `{ mechanism, characters: [{ text, start, end }] }`, one entry per character, in one format whatever the mechanism. It and the record are written once and never changed (see *Store-enforced locks*), so segmentation and every decomposition retry use the same timestamps (§10.3). **They are not a partition of the audio:** native timestamps are gapless, but forced alignment starts about 0.1 s in and leaves gaps between characters (up to about 1 s on a 57 s narration); closing them is the job of the interval story (JOS-143, D11). Segmentation (`segment-script-into-chunks`, JOS-140) reads this file to measure each sentence, with an interim rule that puts the boundary between two sentences at the midpoint of the pause between them (first boundary 0, last the MP3's duration); the resulting fragments are registered as chunks and their durations are not stored.

**The `timestamps` stage** records its attempts in `stage_attempts` (`stage = 'timestamps'`, numbered apart from the voice-over's). An attempt's provider is the first mechanism tried. For native timestamps it is the session's voice provider marked `:native` (`stub-voice:native`, `ElevenLabs:native`; `attribute-native-timestamps-to-voice-provider`, JOS-264); attempts stored before that hold `elevenlabs-native`, which still reads as ElevenLabs. For forced alignment it is the bound alignment provider; when native timestamps were judged unusable, its `error_code` is `native-unusable` and every later attempt goes straight to alignment (§10.3).

**The `decomposition` stage** (`retry-decomposition`, JOS-156) records one attempt per try of the script's division into scenes (`stage = 'decomposition'`, provider `openai-decomposition`), so a division failure carries its cycle and position like any other. It shares one stage instance, `<session>:decomposition`, with the `timestamps` stage: the cycles and the four-attempt bound count both, and the first division try is `initial` even though the timestamps attempt opened the instance. A manual retry of a failed decomposition opens the next cycle on that instance with an attempt of the `timestamps` stage when no timestamps are stored and of the `decomposition` stage when they are; it reads the stored voice-over and never writes voice-over records or files. A retry is refused after a not-retryable failure (JOS-184), and while chunks exist.

**The `assembly` stage** records its attempts in `stage_attempts` (`stage = 'assembly'`, JOS-149). Unlike every other stage, assembly has no external provider — the `provider_id` column is NULL for all assembly rows (migration 13 made it nullable). Each attempt records the outcome (`success`, `transient`, or `not-retryable`) and, on failure, an `error_message`. Up to 4 attempts are made (1 initial + `RETRY_BUDGET = 3`); if all fail transiently, or one fails not-retryably, or assembly cannot even start (no tool configured, or no stored voice-over), `runs.failure` is set with `phase: "assembly"` and the session derives `failed` (`retry-final-assembly`, JOS-159 — PR #25's original code only completed the attempt record, with no `runs.failure` write, leaving the session stuck in `final-video-generating` forever; a one-time boot step, `recordMissingAssemblyFailuresOnBoot`, retroactively records the failure for any *unpaused* session already stuck this way). `POST /sessions/:id/assembly/retry` opens a new cycle (a fresh `recordStageAttempt` with an explicit, incremented `cycle`, through the same launcher a first run uses) whatever `retryable` is — nothing generated is ever lost, so a retry costs nothing extra to offer. A successful attempt moves its output from a per-attempt temporary directory under `PROJECTS_ROOT` into `<project_folder>/final-video.mp4` with a hard link (`moveAssemblyOutput`, mirroring `writeArtefactOnce`'s `EEXIST`-safe idiom) — the file appears in the project folder **only** on success, and an existing one is never replaced; it then sets `runs.final_video_path` and the session transitions to `final-video`. A failed attempt leaves nothing in the project folder.

**Relationships:** one session has at most one narration-timestamps record, and only after its voice-over exists.

## What a restart keeps and what it loses

`preserve-progress-across-restarts` (JOS-160, PRD §12.1, AC14). Every record in the tables above is in the store and survives a restart, so a session reads the same afterwards (`test/restart-recovery.test.ts` compares the read before and after).

**Held in memory only, lost on restart:** the per-stage request-cap queues and in-flight counts (`concurrency.ts`), poll and scheduler timers, launch counters used by tests, the clip poll loop, and the stub provider's simulated jobs.

**Recomputed from the store at boot, never persisted:** which work is pending. The queue order is not kept; `recoverOnBoot()` settles every attempt left `in-flight` and then relaunches pending work in the order it meets it (sessions by creation time, scenes by index). Pending work is derived from scene states and attempt outcomes:

- `submitted` scenes (image) and `image-complete` scenes with a requested duration (clip);
- the final assembly, when all scenes are complete, there is no `final_video_path`, nothing is in flight, and the latest `assembly` attempt was settled by the restart (`error_message = 'interrupted by a restart'`) with fewer than four attempts in its cycle.

An attempt left `in-flight` by a restart ends as `transient` with the message "interrupted by a restart", unless its stage resumes it (a clip task the provider still holds) or the timeout watcher ends it (`voice-over`).

## Repeated success confirmations

`ignore-repeated-success-confirmations` (JOS-161, US-29). A refused confirmation changes nothing else: no scene or session state, no stored reference, no launch.

- `runs.final_video_path` is first written once. `setFinalVideoPath` updates only while the path is null and reports whether it recorded it. A refused assembly success ends its attempt as `superseded`. After that, only `replaceFinalVideoPath` moves it (a rebuild, JOS-190), and only from the path the caller saw.
- An assembly attempt starts only when the session has no final video and no `assembly` attempt is in flight.
- The image stage writes the scene's state only after `scene_results` accepts the result.

## Store-enforced locks

What must never change is refused by the store itself (`lock-script-and-narration`, JOS-137; PRD §4.2, D10), so the rule holds for every caller, present or future, and not only for the repository functions in `backend/src/db.ts`. Each trigger aborts the statement with a message that names what was touched.

**The one exception to the duration and speed locks (`move-failed-stage-to-active-provider`, JOS-172).** The four columns `requested_duration_seconds`, `duration_warning`, `speed_factor` and `speed_factor_warning` stay refused by their triggers for every update except one function, `rebindFailedClip` in `db.ts`. For a scene that is `failed` with an image result and no clip result, and whose `video_provider` is still the one the page listed, it drops the four triggers, writes the new `video_provider` and the four values the Administrator's move chose from the new video provider's admitted durations, and recreates the triggers from the same DDL constants, all in one transaction (a failure rolls the triggers back too). The narration interval, the instructions and the image are never written. A test pins that no other source file drops a trigger.

**What a manual retry reads.** For the session-level stages (`voice-over`, `timestamps`, `decomposition`), `startNewCycle` records the new cycle's first attempt with the provider of the stage's binding (`runs.voice_provider_id`, `alignment_provider_id`, `decomposition_provider_id`) when it has one, instead of copying the latest attempt's provider, so a stage the Administrator moved retries on the provider it was moved to. The attempts recorded before the move keep the provider they ran on.


| Trigger | Table | Fires on | Refusal message |
|---|---|---|---|
| `runs_title_locked` | `runs` | `UPDATE OF title` | `locked: runs.title cannot be modified after registration` |
| `runs_script_locked` | `runs` | `UPDATE OF script` | `locked: runs.script cannot be modified after registration` |
| `runs_language_locked` | `runs` | `UPDATE OF language` | `locked: runs.language cannot be modified after registration` |
| `voice_overs_no_update` | `voice_overs` | any `UPDATE` | `locked: voice_overs cannot be modified once the narration is complete` |
| `voice_overs_no_delete` | `voice_overs` | any `DELETE` | `locked: voice_overs cannot be deleted once the narration is complete` |
| `narration_timestamps_no_update` | `narration_timestamps` | any `UPDATE` | `locked: narration_timestamps cannot be modified once obtained` |
| `narration_timestamps_no_delete` | `narration_timestamps` | any `DELETE` | `locked: narration_timestamps cannot be deleted once obtained` |
| `scenes_idx_locked` | `scenes` | `UPDATE OF idx` | `locked: scenes.idx cannot be modified once the chunk is established` |
| `scenes_prompt_locked` | `scenes` | `UPDATE OF prompt` | `locked: scenes.prompt cannot be modified once the chunk is established` |
| `scenes_run_id_locked` | `scenes` | `UPDATE OF run_id` | `locked: scenes.run_id cannot be modified once the chunk is established` |
| `scenes_no_delete` | `scenes` | any `DELETE` | `locked: scenes cannot be deleted once the chunk is established` |
| `scenes_narration_start_seconds_locked` | `scenes` | `UPDATE OF narration_start_seconds` | `locked: scenes.narration_start_seconds cannot be modified once the chunk is established` |
| `scenes_narration_end_seconds_locked` | `scenes` | `UPDATE OF narration_end_seconds` | `locked: scenes.narration_end_seconds cannot be modified once the chunk is established` |
| `scenes_requested_duration_seconds_locked` | `scenes` | `UPDATE OF requested_duration_seconds` | `locked: scenes.requested_duration_seconds cannot be modified once the chunk is established` |
| `scenes_duration_warning_locked` | `scenes` | `UPDATE OF duration_warning` | `locked: scenes.duration_warning cannot be modified once the chunk is established` |
| `scenes_speed_factor_locked` | `scenes` | `UPDATE OF speed_factor` | `locked: scenes.speed_factor cannot be modified once the chunk is established` |
| `scenes_speed_factor_warning_locked` | `scenes` | `UPDATE OF speed_factor_warning` | `locked: scenes.speed_factor_warning cannot be modified once the chunk is established` |
| `final_video_builds_no_update` | `final_video_builds` | any `UPDATE` | `locked: final_video_builds cannot be modified once recorded` |
| `final_video_builds_no_delete` | `final_video_builds` | any `DELETE` | `locked: final_video_builds cannot be deleted once recorded` |
| `narration_takes_no_update` | `narration_takes` | `UPDATE` of a `kept` or `discarded` row | `locked: a kept or discarded narration take cannot be modified` |
| `narration_takes_no_delete` | `narration_takes` | any `DELETE` | `locked: narration takes cannot be deleted` |

- `UPDATE OF <column>` fires whenever the column appears in a `SET` list, **even for an identical value**: nothing legitimate writes these columns after the `INSERT`, so any write is a bug worth failing loudly. Updating the other `runs` columns (`paused`, `project_folder`, `voice_provider_id`, `failure`) is unaffected.
- The four `scenes` triggers come from `assign-scene-identifiers` (JOS-144, migration 7): an established chunk is never split, merged, deleted or reordered (PRD §6). `image_instruction`, `video_instruction`, `instruction` and `status` stay writable, since §10.3 lets the visual instructions be corrected and the stages move the status. A duplicate chunk number is refused by the unique index `scenes_run_id_idx_unique`.
- The two interval triggers come from `assign-narration-intervals` (JOS-143, migration 9): a chunk's narration interval never changes through processing, retries or corrections (PRD §3 "No permitida"). Retries and corrections write other columns, so they never fire these triggers.
- The two duration-request triggers come from `request-admitted-clip-duration` (JOS-147, migration 10): a chunk's requested duration and warning are decided once at registration from its interval and never change afterwards, even if a later build's admitted-durations configuration would choose differently. Retries and corrections write other columns, so they never fire these triggers either.
- The two speed-factor triggers come from `record-speed-adjustment-factor` (JOS-148, migration 11): the same guarantee, for the factor derived from the requested duration and its warning against the hardcoded limit — neither changes afterwards even if a later build's `SPEED_FACTOR_LIMIT` differs.
- There is no trigger on `INSERT`: a second voice-over for a session is already refused by `voice_overs`' primary key (`run_id`).
- The `voice_overs` table is created by migration 4 of `generate-voice-over` (JOS-136) and is documented with that change; this section only records how it is protected.
- **The one exception** is `resetAll()` in `backend/src/db.ts`, which exists only for tests and empties the store. Inside a single transaction it drops `voice_overs_no_delete`, `scenes_no_delete`, `narration_timestamps_no_delete` and `narration_takes_no_delete` (JOS-282), deletes every row and recreates those triggers from the same definition constants the migrations use; if any step fails the whole reset rolls back and the triggers are left in place.
- The MP3 file has the matching guarantee: it is written with `writeArtefactOnce`, which fails if the target exists and never replaces it (see `docs/backend-standards.md`, Persistence).

## Entity Relationship Diagram

```mermaid
erDiagram
    TelemetrySettings {
        Integer id PK "always 1"
        Boolean errors
        Boolean provider_usage
        Boolean product_usage
        String answered_at "nullable"
        String install_id "ULID"
    }
    ActiveProviders {
        String stage PK "reasoning, voice, alignment, image or video"
        String provider_id
        String changed_at
    }
    ProviderProfiles {
        String id PK "seeded ids or a ULID"
        String stage
        String adapter_type
        String label
        String parameters "JSON"
        String api_key_encrypted "nullable, AES-256-GCM"
        String retired_at "nullable"
        String created_at
        String updated_at
    }
    Session {
        String id PK "ULID"
        String title
        String script
        String language
        String created_at
        Boolean paused
        String project_folder
        String voice_provider_id "nullable, bound on the first voice-over attempt"
        String decomposition_provider_id "nullable, bound on the first decomposition attempt"
        String alignment_provider_id "nullable, bound on the first alignment call"
        String failure "nullable JSON {phase, cause, retryable, manualRetryAvailable, cycle, attemptsInCycle, occurredAt}"
    }
    VoiceOver {
        String run_id PK "FK to Session"
        String audio_path
        String timestamps_path "nullable"
        Float duration_seconds
        Boolean native_timestamps_available
        String completed_at
    }
    StageAttempt {
        String id PK
        String run_id FK
        String stage
        String scene_id "nullable"
        String stage_instance_key
        Int cycle
        Int sequence_in_cycle "1 to 4"
        String attempt_trigger
        String provider_id "nullable"
        Int attempt_number
        String due_at "nullable"
        String outcome
    }
    Scene {
        String id PK
        String run_id FK
        Int idx
        String instruction
        String status
        Int attempts
        String current_request_id
        String last_error
        String result
        String provider
    }
    ProviderRequest {
        String id PK
        String scene_id FK
        String sent_at
        Int attempt_number
        Boolean resolved
    }
    SceneResult {
        String scene_id PK "FK to Scene"
        String result
        String committed_at
    }
    SchemaMigration {
        Int version PK
        String applied_at
    }

    Session ||--o{ Scene : "has (ascending idx)"
    Session ||--o| VoiceOver : "at most one narration"
    Session ||--o{ StageAttempt : "append-only attempts per stage"
    Scene ||--o{ ProviderRequest : "append-only attempts"
    Scene ||--o| SceneResult : "at most one commit"
```

## Project folder contents (`keep-project-files-locally`, JOS-162, §12.2)

Every file a session can produce lives under its own `project_folder` (never deleted or expired, §12.2/D04). In the order a session can produce them:

| File | Written by | When | Shape |
|---|---|---|---|
| `script.txt` | `createRun` (`db.ts`) | At session creation, with `writeArtefactOnce` | Plain text, the script exactly as submitted (no trimming, no re-encoding) |
| `generated-texts.json` | `registerDecomposition` (`sceneRegistration.ts`) | Once, when the session's chunks are registered, with `writeArtefactOnce` | `{ "chunks": [{ "id", "prompt", "imageInstruction", "videoInstruction", "narrationInterval": { "startSeconds", "endSeconds" } }, …] }`, one entry per chunk in registration order |
| `voice-over.mp3` | `voiceOverPhase.ts` | Once the voice-over succeeds, with `writeArtefactOnce` | The MP3 bytes |
| `voice-over-timestamps.json` / `narration-timestamps.json` | `voiceOverPhase.ts` / `narrationTimestampsPhase.ts` | Alongside/after the voice-over, with `writeArtefactOnce` | Native or computed per-character timestamps (§11.1) |
| `scene-<idx>.<ext>` | the image stage (`generate-chunk-image`, JOS-145) | Per scene, once its image succeeds, with `writeArtefactOnce` | Image bytes; a temporary-link result is downloaded and saved before the scene completes (§12.2/D05) |
| `scene-<idx>.mp4` | the video stage (`generate-chunk-video`, JOS-146) | Per scene, once its clip succeeds, with `writeArtefactOnce` | Clip bytes; same download-before-complete rule as the image |
| `corrected-instructions.json` | `correctImageInstruction` / `correctLegacyInstruction` / `correctVideoInstruction` (`db.ts`) | Each time a failed scene's `IMAGE`, `VIDEO` or legacy instruction is corrected (§10.3), with a plain `writeArtefact` (not write-once — a scene can be corrected more than once) | `{ "scenes": { "<sceneId>": { "imageInstruction"\|"videoInstruction"\|"instruction": "…", "correctedAt": "<ISO timestamp>" } } }` — merged per scene and field; only the latest correction per field is kept, matching the store |
| `final-video.mp4` | the assembly phase (`assemble-final-video`, JOS-149) | Once, on a successful assembly, moved in with a hard link | The assembled MP4 |

**Not stored (JOS-237).** The subtitles burned into the final video are built from the script (`runs.script`) and `narration-timestamps.json` on every assembly, first, retried or rebuilt, and moved by the pause edits the build applies. The ASS file and the copy of the font that ffmpeg reads exist only in the assembly attempt's temporary folder, which is removed when the attempt ends. No column, table or project file is added.

`script.txt` and `generated-texts.json` are kept in the project folder in addition to the `runs.script` and `scenes.prompt`/`image_instruction`/`video_instruction`/narration-interval columns documented above — the store is still the system of record; the project folder is a parallel, locally-readable copy (§12.2, AC1).

## Key Design Principles

1. **Append-only attempts, mutable read model.** `provider_requests` never rewrites history; `scenes.status`/`result` is a derived, idempotently-updatable read model on top of it (Decision 1).
2. **The store enforces the guarantees that matter, not application code.** Idempotency (§4 above) and referential integrity (foreign keys, `PRAGMA foreign_keys = ON`) are structural, not conventions a caller has to remember to check first (Decision 3).
3. **File references are relative, always.** Every artefact path is relative to the owning session's recorded `project_folder`, so renaming that folder in place requires updating exactly one column, not every artefact row (Decision 4).
4. **No entity models a phase this skeleton doesn't simulate.** Where the PRD implies a field (speed factor, voice/alignment provider bindings) with no current writer or reader, it is documented as **not modelled** here rather than added speculatively — a story that needs it adds it as its own delta.
5. **Schema versioning from the start.** `schema_migrations` exists from the first migration (27 by now), so a long-lived session (sessions never expire, §12.2) can outlive several schema versions without its existing rows being touched (Decision 6).
6. **What must never change is locked by the store, not by convention.** The script, title and language, and a completed voice-over record, are protected by triggers (see *Store-enforced locks*), so a new caller that forgets the rule fails loudly instead of corrupting a session.

## Notes

- All identifiers are opaque strings, not auto-incrementing integers, consistent with §3's "system-generated identifier." **Session** identifiers are ULIDs (`start-video-project`, JOS-134, Decision 3 — opaque *and* creation-ordered, which §12.2's "two sessions in the same minute" case relies on being observable). Scene, provider-request and scene-result identifiers remain UUIDs — §12.3's "reached by identifier" guarantee is specifically about sessions, not these internal records.
- No entity in this model is a security boundary — per §12.3, session separation is a functional-integrity property (a project must not show or overwrite another project's data), not an access-control mechanism. There are no accounts, roles or permissions in this data model.
- What's still open: the real persistence engine choice is **not** open — that's `docs/adr/0002-persistence.md`, this document's basis. What remains genuinely open is the full multi-stage model (voice, alignment, video as their own simulated stages) and the real hardcoded parameter values (US-33), both out of scope for the changes that produced this document.
