import { randomUUID } from "node:crypto";
import { intervalDurationSeconds, requestedClipDuration } from "./admittedDurations.ts";
import { SEGMENTATION_LOWER_BOUND_SECONDS, SPEED_FACTOR_LIMIT } from "./config/providers.ts";
import { activeVideoDurations } from "./videoDurations.ts";
import { countScenesForRun, getRun, insertRegisteredScenes, setRunFailure, writeArtefactOnce } from "./db.ts";
import { broadcast } from "./orchestrator.ts";
import { findIntervalPartitionProblem } from "./intervalPartition.ts";
import { createDecompositionFailure } from "./sessionStateMachine.ts";
import type { DecompositionFailure, NarrationInterval, SpeedFactorWarning } from "./types.ts";
import type { VisualInstructionGenerator, VisualInstructionPair } from "./visualInstructions.ts";

// assign-scene-identifiers (JOS-144) — PRD §5 step 5: number the ordered
// fragments 1..N, obtain their IMAGE and VIDEO instructions, check the whole
// result, and register the chunks, or record a decomposition failure.
//
// Nothing in the running app calls this yet (product owner decision,
// 2026-09-27, design Decision 1): the segmentation story (JOS-140) produces the
// fragments and calls `registerDecomposition` once the voice-over and
// timestamps exist.

/** The §6.1.1 exceptions segmentation may flag on a fragment outside the bounds. */
export type FragmentException = "script-below-lower-bound" | "closing-below-lower-bound" | "unsplittable-sentence";

// `intervalDurationSeconds` now lives in admittedDurations.ts (request-admitted-clip-duration,
// JOS-147): requestedClipDuration needs it, and this module needs requestedClipDuration, so
// defining it here would create a cycle. Re-exported so existing callers are unaffected.
export { intervalDurationSeconds };

/** What segmentation hands over for each fragment, in script order. */
export interface SegmentedFragment {
  /** The exact text of the script this fragment narrates; it becomes the chunk's PROMPT. */
  text: string;
  /** From the D11 boundaries `unitBoundaries` gives segmentation (assign-narration-intervals, JOS-143, Decision 1). */
  narrationInterval: NarrationInterval;
  exception?: FragmentException;
}

export type RegistrationResult =
  | { ok: true; sceneIds: string[] }
  | { ok: false; reason: "unknown-session" | "already-registered" }
  | { ok: false; reason: "decomposition-failed"; failure: DecompositionFailure };

/** §4.2 — whitespace is the only difference allowed between the joined fragments and the script. */
function normaliseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Decision 5 — checks the fragments before anything is generated or written.
 * Returns a description of the first problem, or null when they are valid.
 */
function findFragmentProblem(script: string, fragments: readonly SegmentedFragment[]): string | null {
  if (fragments.length === 0) return "it produced no scenes";
  const upperBound = activeVideoDurations().max;

  for (const [position, fragment] of fragments.entries()) {
    const number = position + 1;
    if (fragment.text.trim() === "") return `scene ${number} has no text`;

    const duration = intervalDurationSeconds(fragment.narrationInterval);
    if (!Number.isFinite(duration) || duration <= 0) return `scene ${number} has no valid narrated duration`;

    // §6.1 bounds, with the §6.1.1 exceptions (short-closing-fragment: a short fragment is allowed only as the last one).
    if (duration < SEGMENTATION_LOWER_BOUND_SECONDS) {
      const wholeScriptBelowBound = fragment.exception === "script-below-lower-bound" && fragments.length === 1;
      const shortClosing = fragment.exception === "closing-below-lower-bound" && position === fragments.length - 1;
      if (!wholeScriptBelowBound && !shortClosing) {
        return `scene ${number} lasts ${duration} s, below the ${SEGMENTATION_LOWER_BOUND_SECONDS} s lower bound`;
      }
    }
    if (duration > upperBound && fragment.exception !== "unsplittable-sentence") {
      return `scene ${number} lasts ${duration} s, above the ${upperBound} s upper bound`;
    }
  }

  const joined = fragments.map((fragment) => fragment.text).join(" ");
  if (normaliseWhitespace(joined) !== normaliseWhitespace(script)) {
    return "its scenes, joined in order, do not reproduce the script";
  }
  return null;
}

/**
 * assign-narration-intervals (JOS-143), Decision 2 — the intervals, in order, must be
 * contiguous and cover the voice-over from 0 to its duration. Exact comparisons: every
 * boundary comes from one `unitBoundaries` array, so a correct segmentation is bit-identical.
 */
function findPartitionProblem(fragments: readonly SegmentedFragment[], voiceOverDurationSeconds: number): string | null {
  return findIntervalPartitionProblem(fragments.map((fragment) => fragment.narrationInterval), voiceOverDurationSeconds);
}

function findInstructionProblem(pairs: readonly VisualInstructionPair[], expected: number): string | null {
  if (pairs.length !== expected) return `it produced ${pairs.length} visual instruction pairs for ${expected} scenes`;
  const incomplete = pairs.findIndex((pair) => pair.image.trim() === "" || pair.video.trim() === "");
  return incomplete === -1 ? null : `scene ${incomplete + 1} is missing its image or video instruction`;
}

/** Decision 6 — records the failure on the session, worded so it never blames the User's script. */
function recordFailure(runId: string, detail: string, retryable: boolean, now: Date, retryState?: RetryPosition): RegistrationResult {
  const failure = createDecompositionFailure({
    cause: `The system's scene decomposition was invalid: ${detail}. This is not an error in your script, which is unchanged.`,
    retryable,
    occurredAt: now,
    ...retryState,
  });
  setRunFailure(runId, failure);
  broadcast(runId);
  return { ok: false, reason: "decomposition-failed", failure };
}

/** Where the attempt running this registration sits, so a failure names its cycle (retry-decomposition, Decision 3). */
export interface RetryPosition {
  cycle: number;
  attemptsInCycle: number;
}

export async function registerDecomposition(
  runId: string,
  fragments: readonly SegmentedFragment[],
  generator: VisualInstructionGenerator,
  voiceOverDurationSeconds: number,
  now: () => Date = () => new Date(),
  retryState?: RetryPosition,
): Promise<RegistrationResult> {
  const run = getRun(runId);
  if (!run) return { ok: false, reason: "unknown-session" };
  // §6 — established chunks are never replaced; a session is decomposed once.
  if (countScenesForRun(runId) > 0) return { ok: false, reason: "already-registered" };

  const fragmentProblem = findFragmentProblem(run.script, fragments);
  // A validation failure is retryable: a new decomposition can come out valid.
  if (fragmentProblem) return recordFailure(runId, fragmentProblem, true, now(), retryState);

  // Without a usable duration the partition cannot be checked, and retrying the same input cannot change that.
  if (!Number.isFinite(voiceOverDurationSeconds) || voiceOverDurationSeconds <= 0) {
    return recordFailure(runId, `the voice-over duration (${voiceOverDurationSeconds}) is not usable`, false, now(), retryState);
  }
  const partitionProblem = findPartitionProblem(fragments, voiceOverDurationSeconds);
  if (partitionProblem) return recordFailure(runId, partitionProblem, true, now(), retryState);

  const instructions = await generator.generate(
    fragments.map((fragment) => fragment.text),
    run.language,
    // admin-visual-style-prompt (JOS-201), Decision 3 — the run's snapshot, so a retry or a restart never sees a later save.
    run.visualStylePrompt,
  );
  if (instructions.kind === "failed_transient" || instructions.kind === "invalid_output") {
    return recordFailure(runId, instructions.reason, true, now(), retryState);
  }
  if (instructions.kind === "failed_not_retryable") {
    return recordFailure(runId, instructions.reason, false, now(), retryState);
  }

  const instructionProblem = findInstructionProblem(instructions.pairs, fragments.length);
  if (instructionProblem) return recordFailure(runId, instructionProblem, true, now(), retryState);

  const scenes = fragments.map((fragment, position) => {
    // request-admitted-clip-duration (JOS-147), design Decision 2 — computed
    // once here, after the partition check, and stored with the chunk in the
    // same transaction as its interval. Cannot fail: the interval is already
    // checked finite and positive by findFragmentProblem above.
    // record-speed-adjustment-factor (JOS-148), design Decision 1 — `factor`
    // is `requestedClipDuration`'s own `speedRatio`, passed through rather
    // than recomputed; the warning is independent of `durationWarning`
    // (a chunk may carry either, both, or neither).
    const { seconds: requestedDurationSeconds, warning: durationWarning, factor: speedFactor } = requestedClipDuration(
      fragment.narrationInterval,
    );
    const speedFactorWarning: SpeedFactorWarning | null = speedFactor > SPEED_FACTOR_LIMIT ? "exceeds-limit" : null;
    return {
      id: randomUUID(),
      index: position + 1,
      prompt: fragment.text,
      imageInstruction: instructions.pairs[position]!.image.trim(),
      videoInstruction: instructions.pairs[position]!.video.trim(),
      narrationInterval: fragment.narrationInterval,
      requestedDurationSeconds,
      durationWarning,
      speedFactor,
      speedFactorWarning,
    };
  });
  try {
    insertRegisteredScenes(runId, scenes, instructions.cast);
  } catch (err) {
    // Another registration won the race; the unique (run_id, idx) index refused this one.
    if (/UNIQUE constraint failed/i.test(String((err as { message?: unknown } | null)?.message))) return { ok: false, reason: "already-registered" };
    throw err;
  }
  // keep-project-files-locally (JOS-162), Decision 2 — the generated texts,
  // one JSON file, written once the chunks are committed, from the same
  // values just stored.
  writeArtefactOnce(
    run.projectFolder,
    "generated-texts.json",
    JSON.stringify({
      characters: instructions.cast ?? [],
      chunks: scenes.map(({ id, prompt, imageInstruction, videoInstruction, narrationInterval }) => ({
        id,
        prompt,
        imageInstruction,
        videoInstruction,
        narrationInterval,
      })),
    }),
  );
  broadcast(runId);
  return { ok: true, sceneIds: scenes.map((scene) => scene.id) };
}
