import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { SceneEventPayload, SessionState } from "../types";
import { sceneStatusClass } from "../styles/status";
import { sceneActions } from "../sceneActions";
import { resolveResultUrl } from "../api/client";
import { formatStageDiagnostic } from "../stageDiagnostics";
import { sceneRecoveryRefusalSentence } from "../sceneRecoveryRefusals";
import { AFFECTED_STAGE_LABEL, DURATION_WARNING_TEXT, SCENE_STATE_LABEL, SPEED_WARNING_TEXT } from "../statusLabels";
import { Icon } from "./Icon";
import { NarrationRedoForm, type NarrationRedoOffer } from "./NarrationRedoForm";
import { PauseDial } from "./PauseDial";
import { SceneClipPlayer } from "./SceneClipPlayer";
import { VideoRequestStatus } from "./VideoRequestStatus";
import { StatusPill } from "./StatusPill";

/** rebuild-scene (JOS-235) — rebuilds a scene's image and clip; only the instructions the User changed are passed. Rejects with the refusal reason.
 * rebuild-scene-clip-only — `scope: "clip"` keeps the image and rebuilds only the clip. */
export type SceneRebuildHandler = (
  sceneId: string,
  request: { imageInstruction?: string; videoInstruction?: string; scope?: "clip" },
) => Promise<unknown>;

interface Props {
  scene: SceneEventPayload;
  /** distinguish-paused-session (JOS-153), design Decision 6 — whether the session is paused; decides between
   * "waiting for continue" (held) and "still generating" (sent before the pause, not held). */
  paused?: boolean;
  /** Starts a scene retry; rejects with the refusal reason (retry-or-correct-image, JOS-157). */
  onRetry: (sceneId: string) => Promise<unknown>;
  /** Corrects IMAGE and retries; rejects with the refusal reason. */
  onCorrect: (sceneId: string, instruction: string) => Promise<unknown>;
  /** Sets the silence after this scene (adjust-scene-pause, JOS-190); rejects with the refusal. Absent: no dial is offered. */
  onSetPause?: (sceneId: string, seconds: number) => Promise<unknown>;
  /** Rebuilds the scene (rebuild-scene, JOS-235). Absent: the action is not offered. */
  onRebuild?: SceneRebuildHandler;
  /** The session's state: a scene cannot be rebuilt while the final video is being assembled. */
  sessionState?: SessionState;
  /** redo-scene-narration (JOS-282) — present only when this scene's narration may be read again now. */
  narrationRedo?: NarrationRedoOffer;
  /** polish-scene-and-admin-ui, design Decision 4 — set by SceneList, which keeps one scene open. Absent: the row keeps its own state. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
}

/**
 * PRD §6, §8.2, AC21 — one scene row. PRD §3/§7.2/AC23 also calls for a
 * narration interval in scene details; that comes from a story this
 * skeleton does not model and is left out here rather than faked. The
 * requested duration and speed factor (record-speed-adjustment-factor,
 * JOS-148) are rendered below, read-only, when the backend sends them.
 *
 * PRD §10.3 — the correction form exists only for the failed visual stage
 * (`sceneActions`); it is never rendered-and-disabled otherwise, and its
 * presence is derived from state, never from a stored flag.
 *
 * show-scene-results-and-actions (JOS-151) — the details also show the
 * stored image and clip, and a failed scene's affected stage.
 *
 * redesign-visual-design (JOS-198), Decision 5 — a card: a decorative thumbnail, the plain-language label in a
 * pill; the whole card toggles its details (open-scene-from-card). Expanded, the card spans the row and shows the named image in place of
 * the thumbnail, so a scene never has two images.
 */
export function SceneRow({ scene, paused, onRetry, onCorrect, onSetPause, onRebuild, sessionState, narrationRedo, expanded: expandedProp, onToggleExpanded }: Props) {
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = expandedProp ?? ownExpanded;
  const toggleExpanded = onToggleExpanded ?? (() => setOwnExpanded((open) => !open));
  const rowRef = useRef<HTMLLIElement>(null);

  // design Decision 5 — closing a scene above this one can move it out of view; "nearest" scrolls only if needed.
  useEffect(() => {
    if (expanded) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [expanded]);
  const correctionStage = scene.affectedStage === "video" ? "video" : "image";
  const currentInstruction = correctionStage === "video"
    ? scene.videoInstruction ?? ""
    : scene.imageInstruction || scene.instruction || "";
  const [draftInstruction, setDraftInstruction] = useState(currentInstruction);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [rebuildOpen, setRebuildOpen] = useState(false);
  const storedImageInstruction = scene.imageInstruction || scene.instruction || "";
  const storedVideoInstruction = scene.videoInstruction ?? "";
  const [imageDraft, setImageDraft] = useState(storedImageInstruction);
  const [videoDraft, setVideoDraft] = useState(storedVideoInstruction);
  const [clipOnly, setClipOnly] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the draft when the scene or its affected stage changes
    setDraftInstruction(currentInstruction);
  }, [scene.sceneId, scene.state, scene.affectedStage, currentInstruction]);

  const isFailed = scene.state === "failed";
  const actions = sceneActions(scene, sessionState);
  const canRebuild = actions.rebuild && Boolean(onRebuild);
  const isGenerating = scene.state === "image-generating" || scene.state === "video-generating";

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the form closes as soon as the scene can no longer be rebuilt (it is generating, or the final video is being assembled)
    if (!canRebuild) setRebuildOpen(false);
  }, [canRebuild]);

  /** Runs a scene command; true when it was accepted. A refusal is shown as its sentence. */
  async function runAction(action: () => Promise<unknown>): Promise<boolean> {
    setPending(true);
    setRefusal(null);
    try {
      await action();
      return true;
    } catch (error) {
      setRefusal(sceneRecoveryRefusalSentence(error instanceof Error ? error.message : ""));
      return false;
    } finally {
      setPending(false);
    }
  }

  function openRebuildForm() {
    setImageDraft(storedImageInstruction);
    setVideoDraft(storedVideoInstruction);
    setClipOnly(false);
    setRefusal(null);
    setRebuildOpen(true);
  }

  // rebuild-scene-clip-only, design Decision 5 — only a complete scene with a clip can keep its image.
  const canRebuildClipOnly = scene.state === "chunk-complete" && Boolean(scene.result?.videoUrl);
  const rebuildingClipOnly = clipOnly && canRebuildClipOnly;

  // Only what the User changed is sent; a changed instruction must not be empty (the backend refuses it too).
  // With Clip only the IMAGE field is hidden, so its edit is kept in the draft but not sent.
  const rebuildChanges = {
    ...(rebuildingClipOnly ? { scope: "clip" as const } : {}),
    ...(!rebuildingClipOnly && imageDraft.trim() !== storedImageInstruction.trim() ? { imageInstruction: imageDraft.trim() } : {}),
    ...(videoDraft.trim() !== storedVideoInstruction.trim() ? { videoInstruction: videoDraft.trim() } : {}),
  };
  const rebuildHasEmptyChange = Object.values(rebuildChanges).some((value) => value === "");

  const hasActions = actions.retry || actions.correctImage || actions.correctVideo || canRebuild || Boolean(narrationRedo);
  const imageUrl = scene.result?.imageUrl;
  const hasMedia = Boolean(scene.result?.imageUrl || scene.result?.videoUrl || scene.downloads?.imageUrl || scene.downloads?.clipUrl);
  const statusClass = sceneStatusClass(scene.state, scene.held);
  const videoUrl = scene.result?.videoUrl;
  const clipPlayer = videoUrl ? (
    <SceneClipPlayer key={videoUrl} sceneIndex={scene.index} src={resolveResultUrl(videoUrl)} poster={imageUrl ? resolveResultUrl(imageUrl) : undefined} />
  ) : null;

  /** open-scene-from-card — a click anywhere on the card toggles its details, except on a control (the clip's buttons,
   * the actions, the links) or inside a form, so an unsent draft is never closed away. The visually hidden toggle
   * keeps the keyboard and screen-reader path. */
  function toggleFromCard(event: MouseEvent<HTMLLIElement>) {
    if ((event.target as Element).closest("button, a, input, textarea, select, label, form")) return;
    toggleExpanded();
  }

  return (
    <li ref={rowRef} aria-label={`Scene ${scene.index}`} className={`scene-row pop ${statusClass}${expanded ? " open" : ""}`} onClick={toggleFromCard}>
      {/* watch-scene-clips (JOS-281), Decision 4 — a stored clip takes the thumbnail's place on the card, and the top of the
       * media column once expanded, so the scene never shows two players. */}
      {!expanded && clipPlayer}
      {!expanded && !clipPlayer && (
        <div className={`scene-thumb${!imageUrl && scene.state === "image-generating" ? " shimmer" : ""}`}>
          {imageUrl ? <img src={resolveResultUrl(imageUrl)} alt="" /> : <Icon name={isFailed ? "failed" : "queued"} />}
        </div>
      )}
      <div className="scene-body">
        <div className="scene-line">
          {/* watch-scene-clips, "Every scene card shows its scene number" — not on the thumbnail, which a clip replaces. */}
          {/* show-scene-version, design Decision 3 — a rebuilt scene's version sits under its number; read as "Version N". */}
          <span className="scene-number">
            <span className="scene-index" aria-hidden="true">
              Scene {scene.index}
            </span>
            {scene.version !== undefined && (
              <span className="scene-version">
                <span aria-hidden="true">({scene.version})</span>
                <span className="visually-hidden">Version {scene.version}</span>
              </span>
            )}
          </span>
          <StatusPill statusClass={statusClass} label={SCENE_STATE_LABEL[scene.state]} />
          {scene.narrationRedone && <span className="scene-badge">Narration redone</span>}
          {scene.requestedDurationSeconds !== undefined && <span className="scene-duration">{scene.requestedDurationSeconds} s</span>}
        </div>
        {scene.held && <span className="scene-held">Waiting for continue</span>}
        {paused && !scene.held && isGenerating && <span className="scene-generating">Still generating</span>}
        {isFailed && (
          <span role="alert" className="scene-error">
            {scene.errorCause}
          </span>
        )}
        <button
          type="button"
          className="visually-hidden"
          aria-label={`${expanded ? "Hide" : "View"} scene ${scene.index} details`}
          onClick={toggleExpanded}
          aria-expanded={expanded}
        />
      </div>

      {expanded && (
        <div className="scene-details">
          {hasMedia && (
            <div className="scene-media">
              {/* polish-scene-and-admin-ui, design Decision 7 — one picture: the clip (its poster is the image), or the image. */}
              {clipPlayer ?? (imageUrl ? <img className="scene-image" src={resolveResultUrl(imageUrl)} alt={`Scene ${scene.index} image`} /> : null)}
              {/* download-scene-results (JOS-163), design Decision 3 — a link renders
               * for exactly the entries the session read offers, never derived from
               * `state`: the image can be downloadable while the clip still isn't. */}
              {(scene.downloads?.imageUrl || scene.downloads?.clipUrl) && (
                <p className="download-links">
                  {scene.downloads.imageUrl && (
                    <a className="button quiet" href={resolveResultUrl(scene.downloads.imageUrl)} aria-label={`Download scene ${scene.index} image`}>
                      <Icon name="download" />
                      Image
                    </a>
                  )}
                  {scene.downloads.clipUrl && (
                    <a className="button quiet" href={resolveResultUrl(scene.downloads.clipUrl)} aria-label={`Download scene ${scene.index} video`}>
                      <Icon name="download" />
                      Video
                    </a>
                  )}
                </p>
              )}
            </div>
          )}

          <div className="scene-info">
            <dl>
              <dt>PROMPT</dt>
              <dd>{scene.prompt}</dd>
              <dt>IMAGE</dt>
              <dd>{scene.imageInstruction}</dd>
              <dt>VIDEO</dt>
              <dd>{scene.videoInstruction}</dd>
              {isFailed && scene.affectedStage && (
                <>
                  <dt>Affected stage</dt>
                  <dd>{AFFECTED_STAGE_LABEL[scene.affectedStage]}</dd>
                </>
              )}
              {scene.requestedDurationSeconds !== undefined && (
                <>
                  <dt>Requested duration</dt>
                  <dd>{scene.requestedDurationSeconds} s</dd>
                </>
              )}
              {scene.speedFactor !== undefined && (
                <>
                  <dt>Speed factor</dt>
                  <dd>×{scene.speedFactor.toFixed(2)}</dd>
                </>
              )}
            </dl>
            {scene.pause && onSetPause && (
              <PauseDial sceneIndex={scene.index} pause={scene.pause} onSetPause={(seconds) => onSetPause(scene.sceneId, seconds)} />
            )}
            {scene.durationWarning && (
              <div className="callout callout-warn">
                <Icon name="failed" />
                <p role="alert">{DURATION_WARNING_TEXT}</p>
              </div>
            )}
            {scene.speedFactorWarning && (
              <div className="callout callout-warn">
                <Icon name="failed" />
                <p role="alert">{SPEED_WARNING_TEXT}</p>
              </div>
            )}

            {/* JOS-166 — which provider each stage that has run used, and how many attempts it made. Read-only. */}
            {scene.stages.image && (
              <div role="group" aria-label={`Scene ${scene.index} image diagnostics`} className="stage-diagnostic">
                {formatStageDiagnostic(scene.stages.image)}
              </div>
            )}
            {scene.stages.video && (
              <div role="group" aria-label={`Scene ${scene.index} clip diagnostics`} className="stage-diagnostic">
                {formatStageDiagnostic(scene.stages.video)}
              </div>
            )}
            {/* show-video-request-status (JOS-200) — the request sent for a clip that is still generating. */}
            {scene.videoRequest && <VideoRequestStatus sceneIndex={scene.index} request={scene.videoRequest} />}
          </div>
          {/* polish-scene-and-admin-ui, design Decision 9 — the scene's actions and their forms, together under the details. */}
          {hasActions && (
            <div className="action-bar">
              {actions.retry && (
                <button type="button" disabled={pending} onClick={() => void runAction(() => onRetry(scene.sceneId))}>
                  <Icon name="retry" />
                  Retry scene {scene.index}
                </button>
              )}
              {(actions.correctImage || actions.correctVideo) && (
                <form
                  aria-label={`Correct scene ${scene.index} ${correctionStage} instruction`}
                  className="correction-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(() => onCorrect(scene.sceneId, draftInstruction));
                  }}
                >
                  <label htmlFor={`correction-${scene.sceneId}`}>Corrected {correctionStage} instruction for scene {scene.index}</label>
                  <textarea
                    id={`correction-${scene.sceneId}`}
                    value={draftInstruction}
                    onChange={(e) => setDraftInstruction(e.target.value)}
                  />
                  <button type="submit" className="primary" disabled={pending}>
                    Save correction and retry
                  </button>
                </form>
              )}
              {/* rebuild-scene (JOS-235), Decision 9 — derived from state, never rendered-and-disabled; an inline form, not a browser dialog. */}
              {canRebuild && !rebuildOpen && (
                <button type="button" onClick={openRebuildForm}>
                  <Icon name="retry" />
                  Rebuild scene {scene.index}
                </button>
              )}
              {canRebuild && rebuildOpen && (
                <form
                  aria-label={`Rebuild scene ${scene.index}`}
                  className="correction-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(() => onRebuild!(scene.sceneId, rebuildChanges)).then((accepted) => {
                      if (accepted) setRebuildOpen(false);
                    });
                  }}
                >
                  {canRebuildClipOnly && (
                    <fieldset className="segmented">
                      <legend>What to rebuild for scene {scene.index}</legend>
                      <label>
                        <input type="radio" name={`rebuild-scope-${scene.sceneId}`} checked={!clipOnly} onChange={() => setClipOnly(false)} />
                        Image and clip
                      </label>
                      <label>
                        <input type="radio" name={`rebuild-scope-${scene.sceneId}`} checked={clipOnly} onChange={() => setClipOnly(true)} />
                        Clip only, keep the current image
                      </label>
                    </fieldset>
                  )}
                  {rebuildingClipOnly ? (
                    <p>
                      Only the clip is generated again from the current image by the video provider, which costs one request. The rest of the session
                      is kept. When you have checked the scenes, rebuild the final video.
                    </p>
                  ) : (
                    <p>
                      The image and the clip are generated again by the providers, which costs one request each. The rest of the session is kept. When
                      you have checked the scenes, rebuild the final video.
                    </p>
                  )}
                  {!rebuildingClipOnly && (
                    <>
                      <label htmlFor={`rebuild-image-${scene.sceneId}`}>IMAGE instruction for scene {scene.index}</label>
                      <textarea id={`rebuild-image-${scene.sceneId}`} value={imageDraft} onChange={(e) => setImageDraft(e.target.value)} />
                    </>
                  )}
                  <label htmlFor={`rebuild-video-${scene.sceneId}`}>VIDEO instruction for scene {scene.index}</label>
                  <textarea id={`rebuild-video-${scene.sceneId}`} value={videoDraft} onChange={(e) => setVideoDraft(e.target.value)} />
                  <div className="rebuild-actions">
                    <button type="submit" className="primary" disabled={pending || rebuildHasEmptyChange}>
                      {rebuildingClipOnly ? "Rebuild clip" : "Rebuild image and clip"}
                    </button>
                    <button type="button" className="quiet" disabled={pending} onClick={() => setRebuildOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              {narrationRedo && <NarrationRedoForm key={narrationRedo.throughScenes.map((entry) => entry.sceneId).join()} offer={narrationRedo} />}
              {/* retry-or-correct-image (JOS-157), design Decision 7 — a 404/409 refusal shown as its sentence;
               * the scene's new state, on a success, arrives through the live update, not from here. */}
            </div>
          )}
          {refusal && <p role="status">{refusal}</p>}
        </div>
      )}
    </li>
  );
}
