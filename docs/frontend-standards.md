---
description: Frontend development standards, best practices, and conventions for the Vid4You React/TypeScript/Vite application, covering stack, screen inventory, accessible-naming conventions for agent-driven E2E, live-update consumption, and testing
globs: ["frontend/src/**/*.{ts,tsx}", "frontend/test/**/*.{ts,tsx}", "frontend/tsconfig.json", "frontend/package.json", "frontend/vite.config.ts"]
alwaysApply: true
---

# Frontend Project Standards and Best Practices

## Table of Contents

- [Overview](#overview)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Screen Inventory](#screen-inventory)
- [Architecture: The Live-Update Seam](#architecture-the-live-update-seam)
- [Coding Standards](#coding-standards)
- [Accessible Naming Convention](#accessible-naming-convention)
- [Testing Standards](#testing-standards)
- [Development Workflow](#development-workflow)
- [Visual Design](#visual-design)
- [Not Yet Decided](#not-yet-decided)

---

## Overview

This document describes the frontend standards for Vid4You: a local, single-user React application rendering session progress, per-scene diagnostics, correction and download actions, driven live by the backend's push mechanism.

The stack decision, its rejected alternatives, and the live evidence behind it are recorded in `docs/adr/0004-frontend-stack.md`. Read it before this document for the "why"; this is the "how." The live-update mechanism this frontend consumes is decided in `docs/adr/0003-live-updates.md`.

## Technology Stack

- **React 18** — chosen over a server-rendered-with-thin-client approach and a meta-framework (Next.js) after independently-scored evaluation (`docs/adr/0004-frontend-stack.md`) — not a default.
- **TypeScript**, `strict: true` — per `docs/base-standards.md`'s project-wide "all code must be fully typed."
- **Vite** — build tooling and dev server; chosen over Create React App, which is unmaintained.
- **Vitest + React Testing Library** — one test runner shared conceptually with the backend (`define-backend-stack` also uses Vitest), per `docs/base-standards.md`'s incremental-tooling preference. No Cypress — E2E verification for this project is agent-driven browser automation (see [Testing Standards](#testing-standards)), not a separate E2E framework.
- **No UI component library** (no Bootstrap or equivalent) — plain semantic HTML and CSS. This was a deliberate choice from the start, not an oversight, and held once visual design was actually decided (see [Visual Design](#visual-design)): plain markup is the safest default for agent-driven automation (fewer opaque, framework-owned DOM structures to work around). The accessible-naming convention below did not change when styling was applied, exactly as anticipated here.
- **No client-side router** — there is effectively one real page (the session view, reached by identifier) plus the start form; a router is unnecessary ceremony until the product-list gap (see [Not Yet Decided](#not-yet-decided)) is resolved and a second real route exists. The one exception is `/admin` (`protect-admin-with-password`, JOS-173): `App.tsx` checks `window.location.pathname === "/admin"` once, before any of the regular page's state exists, and renders `AdminPage` instead.

## Project Structure

```
frontend/
├── src/
│   ├── api/
│   │   ├── client.ts           # typed fetch wrappers, one per backend endpoint
│   │   └── useLiveSession.ts   # the ONE seam every view consumes live state through
│   ├── components/
│   │   ├── TopBar.tsx            # wordmark, connection indicator, "New project"
│   │   ├── StartProjectForm.tsx   (with the optional brief; the writer is passed in as the `scriptDraft` prop, JOS-285)
│   │   ├── SessionPage.tsx       # project panel beside the pipeline
│   │   ├── SessionHeader.tsx
│   │   ├── PhaseStepper.tsx      # the four phases at a glance (a group, not a list)
│   │   ├── PhaseSection.tsx
│   │   ├── PhaseRetryButton.tsx
│   │   ├── PauseDial.tsx         # the silence after a scene (adjust-scene-pause, JOS-190)
│   │   ├── SceneList.tsx
│   │   ├── SceneRow.tsx          # a scene card
│   │   ├── NarrationRedoForm.tsx # Redo scene N narration: quote, then confirm (redo-scene-narration, JOS-282)
│   │   ├── NarrationTakePanel.tsx # New narration: preview, Keep or Discard (JOS-282)
│   │   ├── FinalVideoDownload.tsx
│   │   ├── StatusPill.tsx        # label + icon + status class, drawn the same everywhere
│   │   └── Icon.tsx              # ten inline glyphs, always hidden from the accessibility tree
│   ├── styles/
│   │   ├── tokens.css           # color/type/depth tokens, light and dark (see Visual Design)
│   │   ├── app.css              # layout + motion, consumes tokens.css only
│   │   └── status.ts            # the one state→status-class (and →icon) mapping every component uses
│   ├── phaseLabels.ts            # phase and phase-status words
│   ├── pauseRefusals.ts          # pause/rebuild and session pause/continue refusals as sentences
│   ├── narrationTakeRefusals.ts  # narration-take refusals as sentences (JOS-282)
│   ├── statusLabels.ts           # scene and session state words, affected stage, warning sentences
│   ├── types.ts                 # mirrors the backend's wire contract (see Not Yet Decided)
│   └── App.tsx                  # identifier-based routing via a URL query param
├── test/
├── tsconfig.json
├── vite.config.ts
└── package.json
```

**`frontend/` now exists** — promoted from the proven prototype (`start-video-project`, JOS-134, extending `docs/adr/0004-frontend-stack.md` § Consequences' "kept as the project seed" decision), not a hypothetical target structure.

## Screen Inventory

Every screen traces to a PRD section; none was invented beyond what the PRD implies (full reasoning: `docs/adr/0004-frontend-stack.md` § Screen Inventory).

| Screen | PRD source | Key content |
|---|---|---|
| Start a project | §4.1, AC01 | Title, script, language selector limited to the hardcoded supported list; cannot start without a language. Below the script: word count and estimated video duration (`~m:ss`, 150 words per minute), live and informational only (JOS-236) |
| Session view | §8.1, §8.3, AC21 | Current session state, the failed phase and its actions, provider + attempts for session-level stages |
| Scene list | §6, §8.2, AC21 | Ascending scene-identifier order regardless of completion order, chunk state, results, errors, actions |
| Scene details | §3, §7.2, AC23 | `PROMPT`/`IMAGE`/`VIDEO`, narration interval, requested duration, speed factor + warning, provider + attempts |
| Correction form | §10.3, AC09 | Present only on a failed image or video stage; never exposes `ID`, `PROMPT`, or order |
| Pause / continue | §8.1, §9, AC07 | Session-level control; the paused marker shown on top of current state, distinct from a generation still running; `held` and `running` stages and counts shown as separate lines in the header when paused ("Still generating" / "Nothing is generating", "Waiting for continue"); a held scene row shows "waiting for continue", a non-held generating scene shows "still generating" (`pause-and-continue-session`, JOS-152; `distinguish-paused-session`, JOS-153) |
| Administrator page | JOS-173 (PRD §2.1, §11.2, §11.4) | `/admin`, not linked from the top bar. Three states from the backend's 401 reasons: no password configured (how to set `ADMIN_PASSWORD`, no form), locked (a password field and **Unlock**, "Wrong password" on a wrong one) and unlocked (the Administrator area: the "Active providers" section, JOS-171; "No Administrator tools yet" only when `AdminPage` gets no `tools`). The tools are in four tabs: Settings, Providers, Failed stages, Reports (JOS-270, see below) |
| Privacy dialog | JOS-199 (PRD §12.4) | A native `<dialog>`, opened on first launch and from the top bar's **Privacy** button: one checkbox per signal (error reports, provider usage and cost counts, anonymous usage counts), all off by default; a link to the privacy policy (`PRIVACY.md`, new tab); **Save** stores the choices. **Not now** and Escape close it; the first time (consent unanswered) that also records an all-off answer so it is never shown again on its own, and on an answered consent it changes nothing. Focus stays inside it while open |
| Update banner | JOS-199 | A bar under the top bar, "A new version of Vid4You is available", a **View release** link (new tab) and **Dismiss**; shown only when `GET /app/update` says a newer release exists |
| Error fallback | JOS-254 (`cover-error-reporting`) | Replaces the whole app when a component throws while rendering: a card with **Something went wrong**, one sentence and a **Reload** button. No other content, no automatic retry |
| Downloads | §12.3 | Per-scene image/clip during processing; final MP4 only at `final-video`; nothing offered for MP3, timestamps or generated texts |

**Recorded gap, not invented:** no project-list screen exists anywhere in the PRD or backlog (§12.3 describes reaching a session only by identifier) — see [Not Yet Decided](#not-yet-decided).

### The session page's address (`consult-session`, JOS-135, Decision 5)

The session view is reached at `?sessionId=<id>` — a query-string parameter, not a client-side route. This is a deliberate reuse of the existing address scheme (already bookmarkable, already "contains the identifier" per §12.3), not an oversight: a router is introduced only once a second real route exists, which this isn't (one conceptual page, reached by identifier). `SessionPage` is the presentational component for this address; it renders three states from its props alone — a populated session, the "not yet available" empty-scenes case (Decision 6), and the not-found case (an unknown *or* malformed identifier look identical here too, matching the backend's Decision 4) with a "Start a new project" action that clears the query param back to the start form.

### The Administrator page (`protect-admin-with-password`, JOS-173)

`/admin` is chosen in `App` before the regular app's hooks run, so it never loads the privacy prompt, the languages or a live session. `AdminPage` asks `getAdminAccess()` (no password) once on load and reads the 401 reason: `not-configured` or `password-required`.

- **The password lives in page memory only.** It is held in `AdminPage`'s state after a successful unlock and is never written to `localStorage`, `sessionStorage`, a cookie or the address; reloading the page asks again. A test records every storage write and fails on any.
- **Every Administrator request goes through `adminFetch(path, password, init)`** (`api/client.ts`), which adds `Authorization: Bearer <password>`; nothing else builds that header. The backend keeps no login state.
- **The slot for Administrator tools** is the `tools` render prop of `AdminPage`: it receives `{ password, onDenied }`. A tool calls `adminFetch` with that password and calls `onDenied()` on a 401 (for example after the password was changed), which returns the page to locked.
- **Test environment.** Node 26 ships an experimental `localStorage` that is undefined without `--localstorage-file` and shadows jsdom's; tests that look at browser storage install their own recording stand-ins with `vi.stubGlobal`.

### The Administrator tabs, report tables and overflow menu (`admin-tabs-and-tables`, JOS-270)

- **Four tabs, one tool group each.** `AdminTools` renders `role="tablist"` (`Administrator tools`) with the tabs `Settings` (visual style, active providers), `Providers`, `Failed stages` and `Reports`; only the selected `tabpanel` is mounted, so the reports are not requested until `Reports` is chosen. The selected tab is the address hash (`#settings`, `#providers`, `#failed-stages`, `#reports`), written with `history.replaceState` and read again on `hashchange`; an empty or unknown hash is `Settings`. ArrowLeft/ArrowRight move between tabs. This is state plus the hash, not a router: `/admin/…` paths belong to the API.
- **One table style.** Every report table sits in a `.table-scroll` wrapper (horizontal scroll inside the card) and has `.data-table`; a numeric cell and its header carry `.num` (right-aligned, tabular figures). A value the store never recorded is `n/a` (`NOT_RECORDED` in `src/format.ts`); instants go through `formatInstant` (`Nov 6, 2026, 1:08 PM`).
- **Reports.** The period selector is a `<fieldset class="segmented">` of the same four radios (the radio is visually hidden, its label is the key; radios and checkboxes are excluded from the global full-width `input` rule). Above the reports a `Summary` group shows four tiles (attempts, success rate, estimated cost, failed scenes now) from reports already loaded, with `—` for a report that is not loaded. Each report is a `<details class="report-panel">` named by its summary; `Provider usage` and `Sessions` open first. The "excludes unpriced providers" note of the sessions report is one footnote, and each cost cell keeps it in its `aria-label`.
- **Provider rows.** One `.stage-card` per stage (`Add {stage} provider` in its header) with one `.row` per profile (in a `.row-list`, shared with the failed stages): the name once, an `Active` badge right after it, the adapter type only when it differs from the name, and the key source. `Edit {label}` is visible; `Duplicate {label}` (configured connectors), `Test connection {label}` and `Delete {label}` are in an `ActionMenu` named `More actions for {label}`: a `<details>` that closes when an action is chosen or on Escape (not an ARIA menu; the actions are plain buttons). The delete and charged-test confirmations stay in the row.
- **Tests.** jsdom does not hide the content of a closed `<details>`, so unit tests can reach a closed panel or menu; the open/closed behaviour is asserted on the `open` attribute and was checked in a browser (the change's step 8 report).

## Architecture: The Live-Update Seam

Every view consumes live session state through exactly one hook, `useLiveSession(sessionId)` — never directly through `EventSource` or a raw `fetch`. This is deliberate: the live-update mechanism (`docs/adr/0003-live-updates.md`) can be swapped, extended, or reimplemented without touching a single view component, because every view's contract is `{ snapshot, connected, notFound, error }`, not "however this particular transport happens to work."

The hook owns three responsibilities that must never leak into views:
1. **Opening and maintaining the stream** (currently `EventSource` against `GET /events?sessionId=`).
2. **The catch-up rule**: resyncing the full snapshot (`GET /sessions/:sessionId`) on every `onopen` — which fires on the *first* connection **and** every automatic browser reconnect after a drop. A client that resyncs only once, at mount, can go stale forever after a dropped connection with no visible symptom — a real bug found and fixed during this stack's own development (`docs/adr/0001-backend-stack.md` § Evidence; `docs/adr/0003-live-updates.md` § "Real bugs found and fixed").
3. **Detecting a permanently unknown session** (`consult-session`, JOS-135, task 4.4): the backend rejects an unknown session's `/events` request with `404` *before* upgrading, so the stream never opens and the usual `onopen`-triggered fetch never runs — a naive implementation would show "connecting…" forever. The hook instead distinguishes a permanent failure (`EventSource.readyState === CLOSED`, which a non-2xx response produces with no browser auto-retry) from an ordinary drop after a prior successful connection (which the browser retries automatically), and sets `notFound` only for the former. This required no second `fetchSnapshot` call and no change to the existing resync-call-counting behaviour.

Every message and snapshot carries **current state, never a delta** (`docs/adr/0003-live-updates.md` Decision 2) — a component applies one by replacing what it holds for that entity, never by merging a partial update into previous state. This is what makes a duplicate or out-of-order delivery harmless to render.

## Coding Standards

Naming, typing, TDD and English-only rules are inherited from `docs/base-standards.md` and are not restated here.

- **Components**: PascalCase, one component per file, named for what it renders (`SceneRow`, not `SceneItem` or `Row`).
- **Files**: PascalCase for components (`SceneRow.tsx`), camelCase for everything else (`useLiveSession.ts`, `client.ts`).
- **State derivation, never duplication**: a component never stores its own copy of session/scene state in local `useState` and reconciles it against the live snapshot — it reads directly from the snapshot the seam hook returns. `SceneRow`'s only local state is UI-only (whether its details are expanded, the draft text in the correction textarea) — never a shadow copy of server truth.
- **Conditional rendering derives from state, never from a stored flag** (`docs/adr/0004-frontend-stack.md` Decision 4, proven in `test/components.test.tsx`): the correction form's presence is `scene.state === "failed"`, computed at render time — never a `canEdit` flag set once and left to drift out of sync with the state that actually governs it.
- **Downloads are the one exception: the page shows exactly what the session read offers, never a flag it derives from `state` itself** (`download-scene-results`, JOS-163, design Decision 3; `download-final-video`, JOS-164, design Decision 2, applying the same rule to the final video). `SceneRow` renders a download link only for the entries present in `scene.downloads` (`imageUrl`/`clipUrl`); `FinalVideoDownload` takes the single `url: string | undefined` the session read publishes (`session.finalVideoUrl`) and renders nothing when it is absent — neither component computes availability from `state` (`scene.state === "chunk-complete"`, `session.state === "final-video"`) or any other state check, because state alone cannot say whether a file actually exists (both backends proved this the hard way: a state-only gate let the page offer a link the route would then refuse). The server is the only place that decides availability; a new downloadable artefact adds a field to the read, not a state check in a component.
- **Scene actions are derived in one place, `sceneActions(scene, sessionState?)`** (`frontend/src/sceneActions.ts`; `show-scene-results-and-actions`, JOS-151, Decision 4; `retry-or-correct-clip`, JOS-158). It maps `(state, affectedStage)` to stage-appropriate retry and correction actions: image retry/`IMAGE` correction only on an image failure, video retry/`VIDEO` correction only on a video failure, and no recovery actions in other states. `SceneRow` renders from this helper instead of testing `state === "failed"` itself. Changes belong in this helper and its tests, not as conditions scattered across components. The visible correction form and draft are selected from the failed stage's stored instruction. `rebuild-scene` (JOS-235) adds `rebuild`: true for a scene in `image-complete` or `chunk-complete` unless the session is `final-video-generating`. "Rebuild final video" is passed to the final video card only while every scene is `chunk-complete`, so the page never offers a command the backend refuses with `scenes-not-complete`.
- **Phase actions are derived in one place, `phaseActions(progress)`** (`frontend/src/phaseActions.ts`; `view-progress-by-phase`, JOS-168, Decision 7), mirroring `sceneActions`. It returns no action for any phase and status today, because no manual-retry endpoint exists for voice-over, decomposition or assembly and the scenes phase acts per scene. `PhaseSection` renders from it, so US-23 to US-27 add their retry actions by extending this function and its tests, not by adding a condition in a component; the page must not offer an action the backend would reject. `PhaseSection` also derives nothing else: the status, `heldCount` and `failure` come from `session.phases`, and the status classes and labels from `styles/status.ts` and `phaseLabels.ts`.
- **A rejected retry or correction shows as a sentence from a reason-to-sentence table, never the raw backend code.** (`retry-or-correct-image`, JOS-157; `retry-or-correct-clip`, JOS-158; `frontend/src/sceneRecoveryRefusals.ts` mirrors `retryRefusals.ts`'s pattern for decomposition retry; `retryRefusals.ts` also holds the voice-over reasons `not-failed-in-voice-over` and `narration-complete`, JOS-155.) `SceneRow` disables the triggering control while the call is outstanding and shows a mapped sentence on a refusal (`role="status"`, not an alert — a refusal is an answer, not a problem the page caused); the scene's new state, on success, arrives through the live update, and the row never applies it itself. A code the table does not list falls back to one generic sentence rather than leaking the code. Add a new refusal reason to the table and its test, never as a one-off string in the component.

- **Errors are reported, never shown raw** (`cover-error-reporting`, JOS-254). `main.tsx` installs the `window` `error` and `unhandledrejection` listeners (`src/errorReporting.ts`) before the first render and wraps `<App />` in `ErrorBoundary`, the only class component. All three send through `reportFrontendError(kind, reason)` (`src/api/client.ts`), which posts only `kind`, `message` (cut to 1000) and `stack` (cut to 8000) with `keepalive`, never throws, and never reports its own failure. Never build an error message from user content (script, title, form values): the message leaves the machine with consent. In development React rethrows a render error to `window`, so it is reported as `render` and again as `error`; a production build reports it once.

## Accessible Naming Convention

Fixed here as a documented convention, not left to per-story judgement (`docs/adr/0004-frontend-stack.md` Decision 5) — this is what keeps agent-driven E2E stable across stories written at different times, since every later story's automation depends on names earlier stories already established.

| Element | Accessible name pattern | Example |
|---|---|---|
| A scene row | `Scene {index}` (`aria-label` on the `<li>`) | `Scene 7` |
| A rebuilt scene's version (show-scene-version) | `Version {version}` (visually hidden text in `.scene-version`, under the scene number; the visible `({version})` is `aria-hidden`). Shown only when the scene carries `version`, so never for a scene that was never rebuilt | `Version 2` |
| Expand/collapse a scene's details | `View scene {index} details` / `Hide scene {index} details` (an `aria-label`; the visible text is `Details` / `Hide details`, polish-scene-and-admin-ui). At most one scene's details are open: `SceneList` holds the open scene, so opening one closes the other | `View scene 7 details` |
| A phase section | `{Phase} phase` (`aria-label` on the `<section>`; phases `Voice-over`, `Decomposition`, `Scenes`, `Final video`) | `Decomposition phase` |
| The phase stepper (JOS-198) | `Pipeline progress` (`role="group"`, deliberately not a list: scene rows are the page's only list items besides stage lists) | `Pipeline progress` |
| Scenes done (JOS-198) | `Scenes done` (a native `<progress>`; present only when scenes exist) | — |
| Scene progress summary (JOS-234) | `Scene progress` (`role="group"` around a `<dl>` in the project panel; present only when scenes exist; read-only, no control, not a live region) | — |
| Retry a failed scene | `Retry scene {index}` | `Retry scene 7` |
| A scene's clip player (JOS-281) | `Scene {index} clip player` (`role="group"` on the card, in the thumbnail's place, or at the top of the expanded media column); the `<video>` is `Scene {index} clip` (no native controls, `preload="none"`, the scene image as poster); one icon button named `Play scene {index} clip` while the clip does not play and `Pause scene {index} clip` while it plays, and `Stop scene {index} clip`, present only while the clip plays or is away from its start (polish-scene-and-admin-ui; a tooltip names each action). Stop reloads the clip, so its poster shows again, and moves focus to Play. A playback failure is `Scene {index} clip could not be played.` in a `role="status"`. Starting one scene clip pauses any other, and the voice-over. An expanded scene shows only this player, never a separate `Scene {index} image` as well | `Play scene 7 clip` |
| The voice-over player (listen-to-voice-over) | `Voice-over player` (`role="group"` in the Voice-over phase section, shown once `session.narration.audioUrl` is present); the `<audio>` is `Voice-over` (no native controls, `preload="none"`); one icon button named `Play voice-over` / `Pause voice-over` after what it does next, and `Stop voice-over` only while it plays or is away from its start (polish-scene-and-admin-ui); a playback failure is `The voice-over could not be played.` in a `role="status"`. It shares `MediaPlayer` with the scene clip player, so only one of them plays at a time | `Play voice-over` |
| Rebuild a generated scene (image and clip) | `Rebuild scene {index}` (opens a form named `Rebuild scene {index}`; submit `Rebuild image and clip`) | `Rebuild scene 7` |
| Choose what to rebuild (rebuild-scene-clip-only; only for a `chunk-complete` scene with a clip) | group `What to rebuild for scene {index}` with the radios `Image and clip` and `Clip only, keep the current image`; with Clip only the `IMAGE` field is not rendered and the submit is `Rebuild clip` | `What to rebuild for scene 7` |
| Redo a scene's narration (JOS-282) | `Redo scene {index} narration` (in the expanded card, only while the scene is redoable and no take is open; opens a form named `Redo scene {index} narration` with the select `Through scene`, the text, the character count and the cost; submit `Read {range} again`, then `Cancel`). A redone scene shows the badge `Narration redone` beside its state | `Read scenes 3 to 5 again` |
| Review a narration take (JOS-282) | The region `New narration` in the final-video section; the `<audio>` is `New narration of {range}` (native controls, `preload="none"`); buttons `Keep new narration` and `Discard`; a failed take shows, in `role="alert"`, that the new reading of `{range}` could not be used, its cause, that the narration and the final video were not changed, and how to read the scenes again, with a `Dismiss` button. A refusal is a sentence in `role="status"` | `New narration of scene 1` |
| Retry a failed voice-over (JOS-155) | `Retry voice-over` (the same shared `PhaseRetryButton`; offered only when the failure is `retryable`) | `Retry voice-over` |
| Retry a failed decomposition | `Retry decomposition` (the shared `PhaseRetryButton`, rendered by `PhaseSection` from `phaseActions`) | `Retry decomposition` |
| Retry a failed assembly (JOS-159) | `Retry final video` (the same shared `PhaseRetryButton`; offered whatever `retryable` is — Decision 7) | `Retry final video` |
| The active-providers section (JOS-171) | `Active providers` (`aria-label` on the `<section>`, so it is a `region`); one select per stage named `{Stage} provider` (stages `Reasoning`, `Voice`, `Alignment`, `Image`, `Video`); a stage with a single option has its select disabled, and a row says `from settings files` or `set on /admin` | `Video provider` |
| The providers section (JOS-218) | `Providers` (`aria-label` on the `<section>`, a `region`); one group per stage named `{Stage} providers` (`role="group"`); each profile an `<li>` named `{label} provider`; buttons `Add {stage} provider`, `Edit {label}`, `Delete {label}` and, after the first click, `Confirm delete {label}` (their visible text is the short `Add`, `Edit`, `Delete`, `Confirm delete`, as for `Duplicate`, `Test connection`, `Send charged test` and `Cancel`; the names are `aria-label`s, polish-scene-and-admin-ui); the form named `Add {stage} provider` or `Edit {stage} provider {label}` with the fields `Name`, one per parameter (its label) and `API key` (a password input that starts empty); a refused save shows every problem in a `role="alert"`; the delete answer (removed, retired) in a `role="status"` | `Edit Fal.ai` |
| The failed-stages section (JOS-172) | `Failed stages` (`aria-label` on the `<section>`, a `region`); each row an `<li>` named `{Stage} of {session}` (`{Stage} of {session}, scene {n}` for image and video); a button `Move {stage} of {session}[, scene {n}] to {active provider}` (visible text `Move`, polish-scene-and-admin-ui); a successful move shows `Moved. Retry it from the session page.` in a `role="status"` with a link `Open session {session}`, and a refusal shows its reason in a `role="alert"` | `Move voice of Harbor to Stub B` |
| The reports section (JOS-223) | `Reports` (`aria-label` on the `<section>`, a `region`); the period selector is a `<fieldset>` with the legend `Period` and the radios `Last 7 days`, `Last 30 days` (selected first), `All time` and `Custom range`, which shows the date inputs `From date` and `To date`; the usage table is named `Provider usage` (`<caption>`) with `<th scope="col">` headers; the empty state reads `No provider activity in this period.` and a failed load is a `role="alert"`. The sessions report (JOS-225) adds a table named `Sessions` with `<th scope="col">` headers (`Session`, `Created`, `State`, `Paused`, `Scenes`, `Failed scenes`, `Attempts`, `Seconds to voice-over`, `Seconds to final video`, `Estimated cost`, `Details`); each row has a button whose accessible name is `Scenes of <title>` and whose `aria-expanded` says whether its scene table (captioned `Scenes of <title>`) is open; the empty states read `No sessions were created in this period.` and `This session has no scenes.`. The estimated cost (JOS-227) is a table captioned `Estimated cost (estimates, in each provider's currency)` under the usage table, with `<th scope="col">` headers (`Stage`, `Provider`, `Billed units`, `Failed units (not priced)`, `Price per unit`, `Estimated cost`); an unpriced provider reads `Unpriced`; every amount cell's accessible name names the provider or currency and ends `(estimate)`, for example `Estimated cost of Video EUR: EUR 0.90 (estimate)` and `Total in EUR: EUR 0.90 (estimate)` in the `<tfoot>`, one row per currency; the note `The totals exclude unpriced providers.` shows only when a row is unpriced. The sessions cost cell's accessible name is `Estimated cost of <title>: <amounts> (estimate[, excludes unpriced providers])`, or `…: none`. Later reports (JOS-224) reuse `ReportPeriodSelector` and add their tables under the same section | `Last 30 days` |
| The correction form | `Correct scene {index} image instruction` (`aria-label` on the `<form>`) | `Correct scene 7 image instruction` |
| The correction textarea | `Corrected image instruction for scene {index}` | — |
| A scene's stage diagnostics (JOS-166) | `Scene {index} image diagnostics` / `Scene {index} clip diagnostics` (`role="group"` with an `aria-label`; the text is `Image: Fal.ai (fal-ai/flux/dev), 2 attempts`) | `Scene 7 image diagnostics` |
| A phase's stage list (JOS-166) | `{Phase} stages` (`aria-label` on the `<ul>`; rendered only when a stage has run) | `Decomposition stages` |
| Per-scene downloads | `Download scene {index} image` / `Download scene {index} video` | `Download scene 7 image` |
| The final video download | `Download final video` (always the current version; a disabled button while a new version is built, with the note "The download is available again when the new version is ready.", final-video-build-progress) | — |
| The final video build's progress (final-video-build-progress) | `Final video progress` (a native `<progress max=100>`, present only while the session is `final-video-generating`; no `value` before the first report, so it shows as indeterminate). Its line is `Waiting to start`, `Preparing clips: {done} of {total}` or `Encoding the final video`, then the percentage | `Preparing clips: 23 of 70` |
| The pause dial (JOS-190) | `Pause after scene {index}` (a number field in the expanded card, present only when the read carries `pause`) / `Reset scene {index} pause` | `Pause after scene 3` |
| Rebuild the final video (JOS-190) | `Rebuild final video` (present only while pause edits are pending and no rebuild runs) | — |
| Session control | `Pause session` / `Continue session` | — |
| Start-form fields | Plain `<label htmlFor>` — `Title`, `Script`, `Language` | — |
| The error fallback (JOS-254) | A `<section>` labelled by its heading `Something went wrong` (a `region`); the button `Reload` | `Reload` |

**Stage diagnostics** (`see-provider-and-attempts`, JOS-166) are read-only text, formatted in one place, `src/stageDiagnostics.ts` (`formatStageDiagnostic`: the label, the provider with its model when it has one, and the singular or plural attempt count), by both `SceneRow` and `PhaseSection`. They offer no action, and a stage that has not run is not listed (no placeholder).

**Never** a `data-testid` or other test-only attribute — every one of the names above is a real accessible name (`aria-label`, `<label>`, or the element's own text content), because the snapshot-based automation this project's mandatory E2E step uses reads the accessibility tree, and a test-only hook would let real accessibility rot while automation kept working. Verified directly: `test/components.test.tsx`'s "Accessible naming convention" suite, and every live E2E walkthrough in this project located its targets by name or role, never a coordinate guess.

## Testing Standards

```bash
npx tsc --noEmit   # fully-typed check
npm run lint       # ESLint (typescript-eslint type-aware + React Hooks); also runs in CI
npx vitest run     # component + hook unit tests
npm run dev        # start the dev server for manual/E2E testing (fixed local URL, one command)
```

- **Component tests** (`test/components.test.tsx`): scene ordering (render order always derives from `index`, never array/arrival order), conditional editing, download gating, and the accessible-naming convention itself — so drift breaks a fast unit test here, not a slow E2E run in a later story.
- **Hook tests** (`test/useLiveSession.test.tsx`, from `define-live-updates`): the live-update seam tested against a controllable fake `EventSource`, never a real network connection — proving idempotent event application, per-scene state collapsing without cross-scene merging, the paused marker's independence from session state, and resync-on-every-reconnect.
- **E2E**: agent-driven browser automation against the real backend, locating every element through the accessibility tree. Playwright MCP is the tool `docs/openspec-tasks-mandatory-steps.md` names; if unavailable in a session, an equivalent agent-driven real-browser tool (e.g. Claude in Chrome) is an acceptable substitute for the same intent, stated explicitly in the report when substituted.

## Deployment

Decided by `docs/adr/0007-deployment.md` (JOS-194): the frontend is built once and embedded in the packaged executable, which serves it and the API from the same `http://127.0.0.1:<port>/` origin.

- **API base.** Packaged builds use a same-origin API base (`VITE_API_BASE=""`); the default `http://127.0.0.1:3100` is for development with the Vite dev server only. Nothing in the build may depend on the machine it runs on.
- **One page.** The app uses `/` with `?sessionId=`; adding routes is fine, but they must not collide with API paths, because both are served on one origin. `/admin` is such a route: every Administrator endpoint is `/admin/…` and none is `GET /admin` itself, so the backend can answer `GET /admin` with the page.
- **Live updates.** The SSE stream must recover by itself after the backend restarts (shown in the PoC after a `kill -9` and relaunch); keep the reconnect-and-resync behaviour of ADR 0003.
- **No secrets in the frontend.** Provider credentials never reach the browser; the backend reads them from the user's data folder.

## Development Workflow

- Feature branches, descriptive English commit messages, small focused changes — per `docs/base-standards.md`.
- `npx tsc --noEmit`, `npm run lint` and `npx vitest run` must all pass before any commit touching the frontend (JOS-208; rules in `frontend/eslint.config.js`, tests relaxed only for the type-safety family in `test/**`). Suppress on the line with a reason: `// eslint-disable-next-line <rule> -- <reason>`.
- Every user-facing story follows this document's screen inventory and accessible-naming convention rather than inventing its own.

## Visual Design

**"Studio"** (`redesign-visual-design`, JOS-198) replaces the earlier "Render Console" direction of `define-visual-design`. It was chosen by product-owner review of a clickable mockup (`https://claude.ai/artifact/3HdP5s6BDdPAJ6eAs8mebS`, version 2); the earlier mockup review is recorded in `docs/adr/0004-frontend-stack.md`. Light surfaces and a dark counterpart that follows the operating system, plain-language status, raised ("extruded") surfaces, and a small spring in how things open.

- **Tokens**: `src/styles/tokens.css`. Every colour is defined for both themes: the light palette on `:root`, the dark values overriding only what differs inside `@media (prefers-color-scheme: dark)` (with `color-scheme: dark`). Surfaces and text: `--color-bg`, `--color-surface`, `--color-surface-sunken`, `--color-text`, `--color-muted`, `--color-border`. One interactive colour: `--color-accent` (+ `--color-on-accent`). Status: `--color-status-complete|progress|failed|queued`, tinted by `--tint-pill` (13%) and `--tint-callout` (9%). Depth: `--extrude-sm|--extrude|--extrude-lift|--extrude-pressed` (a lit top edge, a solid side, a soft cast shadow). Type: `--font-ui` (`system-ui`; the packaged app targets macOS and Windows) and `--font-mono` (the session id only), `--font-size-xs`…`xl`. Space: `--space-1`…`6` (4/8 rhythm in `rem`), `--radius-control`, `--radius-card`. Motion: one `--ease-spring`.
- **No literals in components**: `src/styles/app.css` consumes tokens only; no component hardcodes a colour, font or shadow. Changing a colour pair means re-running the contrast check below.
- **Contrast is computed, not eyeballed**: every text/background pair in `tokens.css` was checked in both themes, including status text on its tinted pill and callout backgrounds (WCAG 2.x, 4.5:1). 50 pairs, 0 failing at JOS-198. The mockup's lighter status colours measured 3.9-4.4 on their tints, which is why the light-theme status colours are darker than in the mockup.
- **Status is never colour-only, and never a raw state string.** `src/statusLabels.ts` holds the one mapping from a scene or session state to its words (`Queued`, `Generating image`, `Image ready`, `Generating clip`, `Done`, `Failed`; `Registered`, `Recording voice-over`, `Voice-over ready`, `Splitting into scenes`, `Generating scenes`, `Assembling final video`, `Final video ready`, `Needs attention`), `src/phaseLabels.ts` for phases, and `src/styles/status.ts` the one mapping from state to a status class and its icon (`check`, `progress`, `failed`, `queued`). `StatusPill` draws label + icon + colour together; the label is the signal. The wire values are never shown. The affected stage reads `Image`/`Clip`, and the two scene warnings are sentences taken from the wire contract's own definitions, with no numeric limit repeated.
- **Held scenes**: `sceneStatusClass` takes an optional `held` argument: a held scene maps to `status-queued` whatever its own state (`distinguish-paused-session`, JOS-153, Decision 6) — it is waiting, not in progress.
- **`held` and `running` are rendered exactly as the backend sends them, never recomputed or re-derived in a component.** (`distinguish-paused-session`, JOS-153, Decision 1; `consult-session` Decision 6, `pause-and-continue-session` Decision 7.) `SessionHeader` takes `session.held`/`session.running` and lists them; it does not infer "still generating" from session or scene state itself. `SceneList`/`SceneRow` take `paused` and the scene's own `held` flag and decide the card's note (`Still generating` / `Waiting for continue`) from those two plus the scene's state — they do not count sibling scenes or read `session.running` directly. A new session-level stage that records in-flight work needs no frontend change: it appears in `running` from the backend and the existing rendering picks it up.
- **The scene progress summary is derived from scene state alone, in `sceneProgress.ts`.** (`summarise-scene-progress`, JOS-234, Decisions 1-5.) `summariseSceneProgress` turns each scene's `state`, `index` and `affectedStage` into the counted lines and `formatSceneNumbers` turns scene numbers into ranges (`3–5, 8`); `SceneProgressSummary` renders what they return and counts nothing itself. The labels reuse `SCENE_STATE_LABEL`. It is a `<dl>` and deliberately not an `aria-live` region (it changes on every scene update) and not `role="alert"`. "Image ready, waiting for a clip slot" is exact: a scene becomes `video-generating` only once it holds a clip slot, and it also covers a clip waiting out a retry delay or held by a pause. It counts only this session's scenes, never the slots other sessions hold.
- **The paused marker is a status line, never `role="alert"`.** (`distinguish-paused-session`, JOS-153, Decision 5.) `role="alert"` is reserved for failures and warnings in this UI (the failed-phase line, a phase's failure cause, the duration and speed-factor warnings); presenting a pause as an alert would read as a problem rather than a normal, reversible state. The marker, the running line and the held line are each their own `<p>`.
- **Layout**: a top bar (`TopBar`: wordmark, `Live`/`Connecting…`, `New project`) over a project panel and the pipeline. At 1024px and wider the panel (title, language, `Started …`, script disclosure, session status, `Scenes done`, the scene progress summary, session id) is sticky beside the pipeline; below, it stacks above it. The pipeline is the `Pipeline progress` stepper, then one card per phase. Scenes are a responsive grid of cards; expanding one makes it span the row, shows one picture (the clip player, whose poster is the image, or the named image when there is no clip), and shows the details in two columns (no empty media column when there is nothing to show). The page body never scrolls horizontally from 375px up.
- **Motion** (`app.css`, last blocks): `transform` and `opacity` only; never blocks input. Buttons sink into their extrusion on press and spring back; a scene's details open from the card's top edge with a small overshoot; panels, steps and cards pop in staggered when they mount. Because entrances are CSS animations on mount, a live update changes a card's label in place and replays nothing (React keeps the node). `prefers-reduced-motion: reduce` removes every animation and the press/hover movement; `prefers-reduced-transparency: reduce` makes the top bar opaque.
- **Icons**: `Icon.tsx` holds a closed set of ten inline SVGs (`currentColor`), always `aria-hidden` and `focusable="false"`, so an icon beside a label never changes an accessible name. No icon library.
- **No UI component library**: unchanged from the original stack decision — plain CSS, no Bootstrap/MUI/Tailwind runtime, and no animation library (design Decision 1 of `redesign-visual-design`: the interactions are not gesture-driven, so a spring-physics library would add weight without benefit).
- **Three button weights** (`polish-scene-and-admin-ui`, design Decision 11): **main** (`.primary`, the accent fill; at most one per form or action bar), **normal** (the default raised key) and **quiet** (`.quiet`: accent text, no fill, border or shadow until hovered) for actions that show, hide, reset, cancel or download, never for a form's submit. `.icon-button` is a 32 px round button with a transparent ring that makes its hit area 40 px; it shows only an icon, so it always has an `aria-label` and a `title` tooltip. The scene clip's `.transport` bar sits over the clip on `--color-scrim` (opaque `--color-scrim-solid` under reduced transparency).
- **A visible label may be shorter than its accessible name**, when the row or card around it already says what it acts on (`Edit` in the `Fal.ai provider` row is named `Edit Fal.ai`). The visible text is always a part of the name, so voice control finds it.
- **Native selects keep their behaviour with a drawn arrow** (design Decision 12): `appearance: none`, the token `--color-select-arrow` (the app's chevron turned down, in the muted text colour, defined for both themes) inset 0.75rem from the right edge, and room so the text never runs under it.
- **One action bar per opened scene** (design Decision 9): Retry, the correction form, Rebuild scene and its form, and Redo narration sit in `.action-bar`, right-aligned across the card; an open form takes the full line.
- **No accessible-name change**: the naming convention above is unchanged apart from two additions (`Pipeline progress`, `Scenes done`); the "Accessible naming convention" suite passes without edits. The change was verified with unit tests, an endpoint check and browser E2E with screenshots in light and dark at 375/1024/1440px.

## Not Yet Decided

Tracked here so this document is never mistaken for settling more than it has:

- **Project-list screen** — no project-list screen exists in the PRD or backlog; §12.3 describes reaching a session only by identifier. This is a product decision for the owner, not a spike's to make (`docs/adr/0004-frontend-stack.md` § Screen Inventory). Built against identifier-based access meanwhile — the session's address, containing its identifier, is the bookmark.
- **Whether an OpenAPI-generated API client is used**, or types continue to be hand-mirrored from the backend's own `types.ts` (as they are today, documented explicitly as a manual-sync point in both files' headers) — deferred until the real backend's API surface is finalized (`define-backend-stack` task 1.3, `define-frontend-stack` task 12.2 is the ticket that would answer it for real).
- **A router**, if and when a second real route (e.g. a project list) exists.
