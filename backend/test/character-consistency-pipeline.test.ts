import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import type { AlignmentProvider } from "../src/alignmentProvider.ts";
import * as concurrency from "../src/concurrency.ts";
import { clearReferenceImage, createRun, db, getRun, getScene, resetAll, resolveArtefactPath, saveVisualStylePrompt } from "../src/db.ts";
import { segmentStoredTimestamps, setDecompositionLogger } from "../src/decompositionPhase.ts";
import { resetImageProviderRegistry, setImageProviderRegistry, type ImageGenerationResult } from "../src/imageProvider.ts";
import { obtainNarrationTimestamps } from "../src/narrationTimestampsPhase.ts";
import { correctAndRetry, launchImageStage, recoverOnBoot, resetVideoStageStartDelayMs, setVideoStageStartDelayMs } from "../src/orchestrator.ts";
import type { CastMember } from "../src/promptComposition.ts";
import { registerDecomposition, type SegmentedFragment } from "../src/sceneRegistration.ts";
import { rebuildScene } from "../src/sceneRebuild.ts";
import { STAGE } from "../src/types.ts";
import type { VisualInstructionGenerator } from "../src/visualInstructions.ts";
import { imageProviderFromGenerate } from "./imageProviderFixtures.ts";
import { NARRATED_STEP_SECONDS, narratedSession } from "./narratedSession.ts";
import { finishedSession, resetRebuildEnvironment } from "./rebuildFixtures.ts";

// character-consistency (JOS-283) — the session's cast is stored with its scenes, and every image request describes the
// characters its current instruction names (spec character-consistency).

const cast: CastMember[] = [
  { name: "Warry", description: "an elderly man in a navy suit", main: true },
  { name: "Marcus", description: "a man in a coral shirt", main: false },
  { name: "Maya", description: "a woman in a teal blouse", main: false },
];

const generatorWith = (members: CastMember[] | undefined, image: string): VisualInstructionGenerator => ({
  async generate(texts) {
    return { kind: "success", pairs: texts.map(() => ({ image, video: "a pan" })), cast: members };
  },
});

async function registered(members: CastMember[] | undefined, image: string): Promise<{ runId: string; sceneId: string }> {
  const runId = randomUUID();
  createRun(runId, "Cast test", "One fragment.", "en");
  const fragments: SegmentedFragment[] = [{ text: "One fragment.", narrationInterval: { startSeconds: 0, endSeconds: 6 } }];
  const result = await registerDecomposition(runId, fragments, generatorWith(members, image), 6);
  if (!result.ok) throw new Error("fixture registration failed");
  return { runId, sceneId: result.sceneIds[0]! };
}

function capturePrompts(outcome: () => ImageGenerationResult | Promise<ImageGenerationResult> = () => new Promise(() => {})): string[] {
  const prompts: string[] = [];
  const adapter = imageProviderFromGenerate((instruction) => {
    prompts.push(instruction);
    return outcome();
  });
  setImageProviderRegistry({ defaultIdentifier: "capturing", adapters: { capturing: adapter } });
  return prompts;
}

async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for the condition");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

// on-screen-text-control (JOS-284): every session registered by this build also ends its image prompts with the text sentence.
const TEXT_SENTENCE =
  "Write only the quoted words and numbers, large and bold, without the quotation marks, each fully visible, flat and horizontal. Do not write character names as tags. No other lettering anywhere.";
const describedMarcus = `Marcus waves.\n\nCharacters in this picture, drawn exactly like this:\nMarcus: a man in a coral shirt\n\n${TEXT_SENTENCE}`;

beforeEach(() => {
  resetVideoStageStartDelayMs();
  resetAll();
  concurrency.resetAll();
  concurrency.setLimit(STAGE, 10);
  setVideoStageStartDelayMs(9_999_999);
  resetImageProviderRegistry();
  clearReferenceImage();
  saveVisualStylePrompt("");
});

describe("The cast is stored with the scenes", () => {
  it("adds a nullable column to runs", () => {
    const columns = db.prepare("PRAGMA table_info(runs)").all() as Array<{ name: string; notnull: number }>;
    expect(columns.find((column) => column.name === "character_cast")?.notnull).toBe(0);
    expect(db.prepare("SELECT version FROM schema_migrations WHERE version = 29").get()).toBeDefined();
  });

  it("marks the session as quoting its text (migration 30), and earlier sessions not", async () => {
    const column = (db.prepare("PRAGMA table_info(runs)").all() as Array<{ name: string; notnull: number; dflt_value: string | null }>).find((c) => c.name === "quoted_text");
    expect(column).toMatchObject({ notnull: 1, dflt_value: "0" });
    expect(db.prepare("SELECT version FROM schema_migrations WHERE version = 30").get()).toBeDefined();

    const earlier = randomUUID();
    createRun(earlier, "Not decomposed", "One fragment.", "en");
    expect(getRun(earlier)?.quotedText).toBe(false);

    const { runId } = await registered(cast, "Marcus waves.");
    expect(getRun(runId)?.quotedText).toBe(true);
  });

  it("keeps the cast on the session and in generated-texts.json", async () => {
    const { runId } = await registered(cast, "Marcus waves.");

    expect(getRun(runId)?.characterCast).toEqual(cast);
    const file = JSON.parse(readFileSync(resolveArtefactPath(getRun(runId)!.projectFolder, "generated-texts.json"), "utf8"));
    expect(file.characters).toEqual(cast);
  });
});

describe("Each image request describes the characters its instruction names", () => {
  it("on the first launch and on a later one, leaving the stored instruction alone", async () => {
    const { sceneId } = await registered(cast, "Marcus waves.");
    const prompts = capturePrompts(() => ({ kind: "failed_transient", reason: "stub: transient" }));

    launchImageStage(sceneId);
    await waitFor(() => prompts.length === 1 && getScene(sceneId)?.status !== "image-generating");
    launchImageStage(sceneId);
    await waitFor(() => prompts.length >= 2);

    expect(prompts.slice(0, 2)).toEqual([describedMarcus, describedMarcus]);
    expect(getScene(sceneId)?.imageInstruction).toBe("Marcus waves.");
  });

  it("follows a corrected instruction", async () => {
    const { runId, sceneId } = await registered(cast, "Marcus waves.");
    const failed = capturePrompts(() => ({ kind: "failed_not_retryable", reason: "stub: rejected" }));
    launchImageStage(sceneId);
    await waitFor(() => getScene(sceneId)?.status === "failed");
    expect(failed).toHaveLength(1);
    const prompts = capturePrompts();

    expect(correctAndRetry(runId, sceneId, "Maya waves.").ok).toBe(true);

    await waitFor(() => prompts.length === 1);
    expect(prompts[0]).toContain("Maya: a woman in a teal blouse");
    expect(prompts[0]).not.toContain("Marcus");
    expect(prompts[0]!.endsWith(TEXT_SENTENCE)).toBe(true);
  });

  it("applies to the request restart recovery sends", async () => {
    await registered(cast, "Marcus waves.");
    const prompts = capturePrompts();

    recoverOnBoot();

    await waitFor(() => prompts.length === 1);
    expect(prompts[0]).toBe(describedMarcus);
  });

  it("applies to a scene rebuild", async () => {
    resetRebuildEnvironment();
    const { runId, sceneIds } = await finishedSession();
    db.prepare("UPDATE runs SET character_cast = ? WHERE id = ?").run(JSON.stringify(cast), runId);
    const prompts = capturePrompts();

    expect(rebuildScene(runId, sceneIds[0]!, { imageInstruction: "Marcus waves." }).ok).toBe(true);

    await waitFor(() => prompts.length === 1);
    expect(prompts[0]).toBe(describedMarcus);
  });

  it("adds the text sentence for an empty cast", async () => {
    const { sceneId } = await registered(undefined, "A 'headline'.");
    const prompts = capturePrompts();

    launchImageStage(sceneId);

    await waitFor(() => prompts.length === 1);
    expect(prompts[0]).toBe(`A 'headline'.\n\n${TEXT_SENTENCE}`);
    expect(getScene(sceneId)?.imageInstruction).toBe("A 'headline'.");
  });

  it("sends the instruction unchanged for an earlier session", async () => {
    const { runId, sceneId } = await registered(undefined, "Marcus waves.");
    db.prepare("UPDATE runs SET character_cast = NULL, quoted_text = 0 WHERE id = ?").run(runId);
    const prompts = capturePrompts();

    launchImageStage(sceneId);

    await waitFor(() => prompts.length === 1);
    expect(prompts[0]).toBe("Marcus waves.");
  });
});

describe("Descriptions are not logged", () => {
  it("logs none during decomposition", async () => {
    const records: Array<Record<string, unknown>> = [];
    setDecompositionLogger({ info: (fields) => void records.push(fields) });
    const alignment: AlignmentProvider = {
      async align(_audio, script) {
        return { kind: "success", characters: [...script].map((text, i) => ({ text, start: 0.1 + i * NARRATED_STEP_SECONDS, end: 0.1 + (i + 1) * NARRATED_STEP_SECONDS })) };
      },
    };
    try {
      const runId = narratedSession();
      capturePrompts();
      await obtainNarrationTimestamps(runId, alignment);
      await segmentStoredTimestamps(runId, generatorWith(cast, "Marcus waves."));

      expect(getRun(runId)?.characterCast).toEqual(cast);
      expect(records.length).toBeGreaterThan(0);
      expect(JSON.stringify(records)).not.toContain("coral shirt");
    } finally {
      setDecompositionLogger({ info: () => undefined });
    }
  });
});
