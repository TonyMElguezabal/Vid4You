import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import {
  createRun,
  countVoiceOvers,
  getRun,
  getStageAttempts,
  getVoiceOver,
  insertVoiceOver,
  resetAll,
  resolveArtefactPath,
  writeArtefactOnce,
} from "../src/db.ts";
import { events, toSnapshot } from "../src/orchestrator.ts";
import { buildApp } from "../src/server.ts";
import {
  confirmVoiceOver,
  generateVoiceOver,
  setLevelTools,
  setVoiceOverLogger,
  voiceOverLauncher,
  type VoiceOverLogEntry,
} from "../src/voiceOverPhase.ts";
import {
  createElevenLabsVoiceProvider,
  createSilentMp3,
  createStubVoiceProvider,
  setVoiceProviderRegistry,
  type StubVoiceProviderMode,
  type VoiceProvider,
} from "../src/voiceProvider.ts";
import { VOICE_PROVIDER } from "../src/config/providers.ts";
import { checkTimestamps, parseNativeTimestamps } from "../src/narrationTimestamps.ts";
import { ffmpegLevelTools, type LevelTools } from "../src/voiceLevel.ts";
import { releaseAttempt } from "../src/retry/retryScheduler.ts";
import { setRetryDelayConfig } from "../src/retry/stageAttemptRecorder.ts";
import { continueSession, pauseSession } from "../src/orchestrator.ts";
import type { SessionSnapshot } from "../src/types.ts";

// run-session-end-to-end (JOS-195), design Decision 6 — this file tests the voice-over phase alone, so the hand-off to
// decomposition that a stored narration now triggers is disabled here; `narration-handoff-*.test.ts` covers it.
vi.mock("../src/decompositionPhase.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/decompositionPhase.ts")>()),
  launchDecompositionFor: () => undefined,
}));

// generate-voice-over (JOS-136), group 5 — the voice phase: automatic launch,
// the in-flight attempt, the unaltered script, the provider binding, the
// stored MP3 and timestamps, the failure classes, the one-voice-over rule and
// the logs. Every test uses the stub provider except the credential one.

const SCRIPT = "The sun rose slowly over the quiet hills. Birds began to sing.";

let app: FastifyInstance;
const logs: VoiceOverLogEntry[] = [];
const published: SessionSnapshot[] = [];
const onState = (snapshot: SessionSnapshot) => published.push(snapshot);

beforeEach(async () => {
  resetAll();
  logs.length = 0;
  published.length = 0;
  setVoiceOverLogger({ info: (entry) => logs.push(entry), warn: (entry) => logs.push(entry) });
  events.on("state", onState);
  app = await buildApp();
});

afterEach(async () => {
  events.off("state", onState);
  await app.close();
});

function register(script = SCRIPT, language = "en"): string {
  const runId = randomUUID();
  createRun(runId, "Voice test", script, language);
  return runId;
}

function useProvider(provider: VoiceProvider, identifier = "stub-voice"): void {
  setVoiceProviderRegistry({ defaultIdentifier: identifier, adapters: { [identifier]: provider } });
}

function useStub(mode: StubVoiceProviderMode, options: { audioSeconds?: number } = {}) {
  const stub = createStubVoiceProvider(mode, options);
  useProvider(stub);
  return stub;
}

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for the condition");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Releases the session's scheduled retry as if its delay had passed, and waits for the send to finish. */
async function sendScheduledRetry(runId: string): Promise<void> {
  const scheduled = getStageAttempts(runId, "voice-over").find((attempt) => attempt.outcome === "scheduled");
  if (!scheduled) throw new Error("no retry is scheduled");
  expect(releaseAttempt(scheduled.id, () => new Date(Date.now() + 3_600_000))).toBe("sent");
  await waitFor(() => getStageAttempts(runId, "voice-over").every((attempt) => attempt.outcome !== "in-flight"));
}

function stateOf(runId: string): string | undefined {
  return toSnapshot(runId)?.session.state;
}

describe("Automatic launch (5.1)", () => {
  it("launches generation from a registered session with no further action, and the session is voice-over-generating before the provider is called", async () => {
    let stateSeenByProvider: string | undefined;
    let sessionId = "";
    const calls: number[] = [];
    useProvider({
      synthesize: async () => {
        calls.push(1);
        stateSeenByProvider = stateOf(sessionId);
        return { kind: "success", audio: createSilentMp3(1) };
      },
    });

    const response = await app.inject({ method: "POST", url: "/sessions", payload: { title: "Auto", script: SCRIPT, language: "en" } });
    sessionId = response.json().session.sessionId;

    expect(response.statusCode).toBe(201);
    expect(response.json().session.state).toBe("submitted");
    await waitFor(() => calls.length === 1);
    expect(stateSeenByProvider).toBe("voice-over-generating");
    await waitFor(() => stateOf(sessionId) === "voice-over-complete");
  });

  it("reads as voice-over-generating while the provider has not answered", async () => {
    const stub = useStub("hang");
    const response = await app.inject({ method: "POST", url: "/sessions", payload: { title: "Wait", script: SCRIPT, language: "en" } });
    const sessionId: string = response.json().session.sessionId;

    await waitFor(() => stub.calls.length === 1);

    const read = await app.inject({ method: "GET", url: `/sessions/${sessionId}` });
    expect(read.json().session.state).toBe("voice-over-generating");
    stub.release();
  });
});

describe("The in-flight attempt (5.2)", () => {
  it("exists with outcome in-flight while the provider holds the request", async () => {
    const runId = register();
    const stub = useStub("hang");

    const pending = generateVoiceOver(runId);
    await waitFor(() => stub.calls.length === 1);

    const attempts = getStageAttempts(runId, "voice-over");
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ outcome: "in-flight", providerId: "stub-voice", attemptNumber: 1 });
    expect(attempts[0]?.sentAt).toBeTruthy();
    stub.release();
    await pending;
  });

  it("is completed with its outcome, finish time and external request id", async () => {
    const runId = register();
    useStub("success");

    await generateVoiceOver(runId);

    const [attempt] = getStageAttempts(runId, "voice-over");
    expect(attempt).toMatchObject({ outcome: "success", externalRequestId: "stub-request-1" });
    expect(attempt?.finishedAt).toBeTruthy();
  });

  it("does not start a second attempt while one is in flight", async () => {
    const runId = register();
    const stub = useStub("hang");

    const first = generateVoiceOver(runId);
    await waitFor(() => stub.calls.length === 1);
    const second = await generateVoiceOver(runId);

    expect(second).toEqual({ ok: false, reason: "already-in-flight" });
    expect(stub.calls).toHaveLength(1);
    expect(getStageAttempts(runId, "voice-over")).toHaveLength(1);
    stub.release();
    await first;
  });
});

describe("The script is sent unaltered (5.3)", () => {
  it("sends the stored script, the hardcoded voice, model, format and speed, and the session's language", async () => {
    const script = "  Hola mundo.\n\nSegunda línea,  con   espacios.  ";
    const runId = register(script, "es");
    const stub = useStub("success");

    await generateVoiceOver(runId);

    expect(stub.calls).toEqual([
      {
        text: script,
        language: "es",
        voiceId: VOICE_PROVIDER.voiceId,
        model: VOICE_PROVIDER.model,
        outputFormat: VOICE_PROVIDER.outputFormat,
        speed: VOICE_PROVIDER.speed,
      },
    ]);
  });

  it("sends a script far beyond 1500 words complete, untruncated and in one request", async () => {
    const script = Array.from({ length: 6000 }, (_, i) => `word${i}`).join(" ") + ".";
    const runId = register(script);
    const stub = useStub("success");

    await generateVoiceOver(runId);

    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0]?.text).toBe(script);
  });
});

describe("The provider binding (5.4)", () => {
  it("binds the provider on the first attempt and a later attempt uses the binding, not the current default", async () => {
    const runId = register();
    const first = createStubVoiceProvider("transient-failure");
    useProvider(first, "voice-a");
    await generateVoiceOver(runId);
    expect(getRun(runId)?.voiceProviderId).toBe("voice-a");

    const bound = createStubVoiceProvider("success");
    const other = createStubVoiceProvider("success");
    setVoiceProviderRegistry({ defaultIdentifier: "voice-b", adapters: { "voice-a": bound, "voice-b": other } });
    await sendScheduledRetry(runId);

    expect(bound.calls).toHaveLength(1);
    expect(other.calls).toHaveLength(0);
    expect(getRun(runId)?.voiceProviderId).toBe("voice-a");
    expect(getStageAttempts(runId, "voice-over").map((a) => a.providerId)).toEqual(["voice-a", "voice-a"]);
  });

  it("fails without a request when the bound provider is no longer available", async () => {
    const runId = register();
    useProvider(createStubVoiceProvider("transient-failure"), "voice-a");
    await generateVoiceOver(runId);

    const replacement = createStubVoiceProvider("success");
    setVoiceProviderRegistry({ defaultIdentifier: "voice-b", adapters: { "voice-b": replacement } });
    await sendScheduledRetry(runId);

    expect(replacement.calls).toHaveLength(0);
    const failure = getRun(runId)?.failure;
    expect(failure).toMatchObject({ phase: "voice-over", retryable: false });
    expect(failure?.cause).toContain("voice-a");
  });
});

describe("A successful generation (5.5)", () => {
  it("stores exactly one MP3 in the project folder, records the measured duration and size, and reaches voice-over-complete", async () => {
    const runId = register();
    useStub("success", { audioSeconds: 2 });

    const outcome = await generateVoiceOver(runId);

    expect(outcome).toEqual({ ok: true });
    const voiceOver = getVoiceOver(runId);
    expect(voiceOver).toBeDefined();
    if (!voiceOver) return;
    expect(voiceOver.audioPath).toBe("voice-over.mp3");
    const stored = resolveArtefactPath(getRun(runId)?.projectFolder ?? "", voiceOver.audioPath);
    expect(existsSync(stored)).toBe(true);
    expect(voiceOver.sizeBytes).toBe(statSync(stored).size);
    expect(voiceOver.durationSeconds).toBeGreaterThan(1.9);
    expect(voiceOver.durationSeconds).toBeLessThan(2.1);
    expect(voiceOver.providerRequestId).toBe("stub-request-1");
    expect(countVoiceOvers(runId)).toBe(1);
    expect(stateOf(runId)).toBe("voice-over-complete");
  });

  it("clears a failure left by an earlier attempt", async () => {
    const runId = register();
    useStub("not-retryable-failure");
    await generateVoiceOver(runId);
    expect(getRun(runId)?.failure).not.toBeNull();

    useStub("success");
    await generateVoiceOver(runId);

    expect(getRun(runId)?.failure).toBeNull();
    expect(stateOf(runId)).toBe("voice-over-complete");
  });
});

describe("Native timestamps (5.6)", () => {
  it("stores them unmodified next to the MP3 and records that they are available", async () => {
    const runId = register();
    const stub = useStub("success");

    await generateVoiceOver(runId);

    const voiceOver = getVoiceOver(runId);
    expect(voiceOver?.nativeTimestampsAvailable).toBe(true);
    expect(voiceOver?.timestampsPath).toBe("voice-over-timestamps.json");
    const file = resolveArtefactPath(getRun(runId)?.projectFolder ?? "", voiceOver?.timestampsPath ?? "");
    const expected = await createStubVoiceProvider("success").synthesize(stub.calls[0]!);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(expected.kind === "success" ? expected.nativeTimestamps : undefined);
  });

  it("records that none are available when the provider returns none, and writes no timestamps file", async () => {
    const runId = register();
    useStub("success-without-timestamps");

    await generateVoiceOver(runId);

    const voiceOver = getVoiceOver(runId);
    expect(voiceOver).toMatchObject({ nativeTimestampsAvailable: false, timestampsPath: null });
    const folder = getRun(runId)?.projectFolder ?? "";
    expect(existsSync(resolveArtefactPath(folder, "voice-over-timestamps.json"))).toBe(false);
  });
});

describe("Audio that is not usable (5.7)", () => {
  it.each(["undecodable-audio", "empty-audio"] as const)("%s fails the attempt, stores nothing and does not reach voice-over-complete", async (mode) => {
    const runId = register();
    useStub(mode);

    const outcome = await generateVoiceOver(runId);

    expect(outcome).toMatchObject({ ok: false, reason: "retry-scheduled" });
    expect(getVoiceOver(runId)).toBeUndefined();
    const folder = getRun(runId)?.projectFolder ?? "";
    expect(existsSync(resolveArtefactPath(folder, "voice-over.mp3"))).toBe(false);
    expect(getStageAttempts(runId, "voice-over")[0]).toMatchObject({ outcome: "transient", errorCode: "invalid-audio" });
    expect(getStageAttempts(runId, "voice-over")[1]).toMatchObject({ outcome: "scheduled", sequenceInCycle: 2 });
    expect(getRun(runId)?.failure).toBeNull();
  });

  it.each(["undecodable-audio", "empty-audio"] as const)("%s four times in a row fails the session as retryable with a manual retry available", async (mode) => {
    const runId = register();
    useStub(mode);

    await generateVoiceOver(runId);
    for (let attempt = 2; attempt <= 4; attempt++) await sendScheduledRetry(runId);

    expect(getStageAttempts(runId, "voice-over")).toHaveLength(4);
    expect(getRun(runId)?.failure).toMatchObject({ phase: "voice-over", retryable: true, manualRetryAvailable: true, cycle: 1, attemptsInCycle: 4 });
    expect(stateOf(runId)).toBe("failed");
  });

  it("the scheduled retry succeeds once the audio is usable, and the session completes with no failure", async () => {
    const runId = register();
    useStub("undecodable-audio");
    await generateVoiceOver(runId);

    const stub = useStub("success");
    await sendScheduledRetry(runId);

    expect(stub.calls).toHaveLength(1);
    expect(getVoiceOver(runId)).toBeDefined();
    expect(getRun(runId)?.failure).toBeNull();
    expect(getStageAttempts(runId, "voice-over").map((attempt) => attempt.outcome)).toEqual(["transient", "success"]);
  });
});

describe("A not-retryable rejection (5.8)", () => {
  it("records the attempt, fails the session with phase voice-over and the cause, stores no MP3 and makes no retry", async () => {
    const runId = register();
    const stub = useStub("not-retryable-failure");

    const outcome = await generateVoiceOver(runId);

    expect(outcome).toMatchObject({ ok: false, reason: "failed" });
    expect(getStageAttempts(runId, "voice-over")).toHaveLength(1);
    expect(getStageAttempts(runId, "voice-over")[0]).toMatchObject({ outcome: "not-retryable" });
    expect(getStageAttempts(runId, "voice-over")[0]?.errorMessage).toContain("stub: voice provider rejected the input");
    const session = toSnapshot(runId)?.session;
    expect(session?.state).toBe("failed");
    expect(session?.failedPhase).toBe("voice-over");
    const failure = getRun(runId)?.failure;
    expect(failure).toMatchObject({ phase: "voice-over", retryable: false });
    expect(failure?.cause).toContain("stub: voice provider rejected the input");
    expect(getVoiceOver(runId)).toBeUndefined();
    expect(getRun(runId)?.script).toBe(SCRIPT);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(stub.calls).toHaveLength(1);
  });

  it("reports a length refusal with its cause and never sends a shortened script", async () => {
    const script = "word ".repeat(5000);
    const runId = register(script);
    const calls: string[] = [];
    useProvider(
      createElevenLabsVoiceProvider({
        loadKey: () => "test-key",
        fetchFn: (async (_url: string, init?: RequestInit) => {
          calls.push(JSON.parse(String(init?.body)).text);
          return new Response("{}", { status: 413 });
        }) as unknown as typeof fetch,
      }),
    );

    await generateVoiceOver(runId);

    // long-script-voice-over: 25,000 characters go in parts; the first refusal ends the call, and nothing is altered.
    expect(calls).toHaveLength(1);
    expect(script.startsWith(calls[0]!)).toBe(true);
    expect(getRun(runId)?.failure?.cause).toContain("413");
    expect(getRun(runId)?.script).toBe(script);
  });
});

describe("A transient failure (5.9, retry policy JOS-184)", () => {
  it("is recorded as transient and schedules the next attempt without failing the session", async () => {
    const runId = register();
    useStub("transient-failure");

    const outcome = await generateVoiceOver(runId);

    expect(outcome).toEqual({ ok: false, reason: "retry-scheduled" });
    expect(getStageAttempts(runId, "voice-over")[0]).toMatchObject({ outcome: "transient" });
    expect(getStageAttempts(runId, "voice-over")[1]).toMatchObject({ outcome: "scheduled", trigger: "automatic", sequenceInCycle: 2 });
    expect(getRun(runId)?.failure).toBeNull();
    expect(stateOf(runId)).not.toBe("failed");
  });

  it("sends the scheduled retry on its own once its delay has passed", async () => {
    setRetryDelayConfig({ baseSeconds: 0, capSeconds: 0 });
    const runId = register();
    const stub = useStub("transient-failure");

    await generateVoiceOver(runId);
    await waitFor(() => stub.calls.length >= 2);

    expect(getStageAttempts(runId, "voice-over")[1]?.outcome).not.toBe("scheduled");
  });

  it("fails the session after the fourth transient failure: retryable, manual retry available, nothing scheduled", async () => {
    const runId = register();
    const stub = useStub("transient-failure");

    await generateVoiceOver(runId);
    for (let attempt = 2; attempt <= 4; attempt++) await sendScheduledRetry(runId);

    expect(stub.calls).toHaveLength(4);
    expect(getStageAttempts(runId, "voice-over").some((attempt) => attempt.outcome === "scheduled")).toBe(false);
    expect(getRun(runId)?.failure).toMatchObject({ phase: "voice-over", retryable: true, manualRetryAvailable: true, cycle: 1, attemptsInCycle: 4 });
    expect(stateOf(runId)).toBe("failed");
  });

  it("makes no second provider call when a send job is redelivered for an attempt already claimed", async () => {
    const runId = register();
    const stub = useStub("transient-failure");
    await generateVoiceOver(runId);
    const scheduled = getStageAttempts(runId, "voice-over")[1];
    const later = () => new Date(Date.now() + 3_600_000);

    releaseAttempt(scheduled?.id ?? "", later);
    releaseAttempt(scheduled?.id ?? "", later);
    await waitFor(() => stub.calls.length >= 2);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(stub.calls).toHaveLength(2);
  });

  it("is held while the session is paused and sent after continue", async () => {
    setRetryDelayConfig({ baseSeconds: 0, capSeconds: 0 });
    const runId = register();
    const stub = useStub("transient-failure");

    await generateVoiceOver(runId);
    pauseSession(runId); // the retry's timer has not fired yet: a zero delay still waits for the next tick
    await new Promise((resolve) => setTimeout(resolve, 30)); // the retry is due and its timer has fired

    expect(stub.calls).toHaveLength(1);
    expect(getStageAttempts(runId, "voice-over")[1]?.outcome).toBe("scheduled");

    continueSession(runId);
    await waitFor(() => stub.calls.length >= 2);
  });

  it("never reaches the provider again for a session whose voice-over is already stored", async () => {
    const runId = register();
    useStub("transient-failure");
    await generateVoiceOver(runId);
    const stored = useStub("success");
    const scheduled = getStageAttempts(runId, "voice-over")[1];
    insertVoiceOver({ runId, audioPath: "voice-over.mp3", timestampsPath: null, durationSeconds: 1, sizeBytes: 1, nativeTimestampsAvailable: false, providerRequestId: null, completedAt: new Date().toISOString() });

    releaseAttempt(scheduled?.id ?? "", () => new Date(Date.now() + 3_600_000));
    await waitFor(() => getStageAttempts(runId, "voice-over").every((attempt) => attempt.outcome !== "in-flight"));

    expect(stored.calls).toHaveLength(0);
  });
});

describe("A missing credential (5.10)", () => {
  it("sends no request and fails the session with a cause naming the credential and no secret", async () => {
    const runId = register();
    let requests = 0;
    useProvider(
      createElevenLabsVoiceProvider({
        loadKey: () => {
          throw new Error("missing credential 'ELEVENLABS_KEY': set it in the local environment or in the local secrets file (never in the repository)");
        },
        fetchFn: (async () => {
          requests += 1;
          return new Response("{}");
        }) as unknown as typeof fetch,
      }),
    );

    await generateVoiceOver(runId);

    expect(requests).toBe(0);
    const failure = getRun(runId)?.failure;
    expect(failure).toMatchObject({ phase: "voice-over", retryable: false });
    expect(failure?.cause).toContain("ELEVENLABS_KEY");
    expect(stateOf(runId)).toBe("failed");
  });
});

describe("One voice-over per session (5.11)", () => {
  it("a repeated success confirmation stores one voice-over, leaves the MP3 unchanged and launches nothing", async () => {
    const runId = register();
    const stub = useStub("success");
    await generateVoiceOver(runId);
    const folder = getRun(runId)?.projectFolder ?? "";
    const audioFile = resolveArtefactPath(folder, "voice-over.mp3");
    const before = readFileSync(audioFile);

    const again = await confirmVoiceOver(runId, { kind: "success", audio: createSilentMp3(3), providerRequestId: "second" });

    expect(again).toEqual({ stored: false, reason: "already-stored" });
    expect(countVoiceOvers(runId)).toBe(1);
    expect(readFileSync(audioFile).equals(before)).toBe(true);
    expect(stub.calls).toHaveLength(1);
    expect(getStageAttempts(runId, "voice-over")).toHaveLength(1);
  });

  it("two concurrent success confirmations store exactly one voice-over", async () => {
    const runId = register();
    useStub("hang");

    const results = await Promise.all([
      confirmVoiceOver(runId, { kind: "success", audio: createSilentMp3(1), providerRequestId: "a" }),
      confirmVoiceOver(runId, { kind: "success", audio: createSilentMp3(1), providerRequestId: "b" }),
    ]);

    expect(results.filter((r) => r.stored)).toHaveLength(1);
    expect(results.filter((r) => !r.stored)).toEqual([{ stored: false, reason: "already-stored" }]);
    expect(countVoiceOvers(runId)).toBe(1);
  });
});

describe("Generation requested after completion (5.12)", () => {
  it("sends nothing and leaves the MP3 unchanged, because canLaunchVoiceOver refuses", async () => {
    const runId = register();
    const folder = getRun(runId)?.projectFolder ?? "";
    writeArtefactOnce(folder, "voice-over.mp3", Buffer.from("existing narration"));
    insertVoiceOver({
      runId,
      audioPath: "voice-over.mp3",
      timestampsPath: null,
      durationSeconds: 5,
      sizeBytes: 18,
      nativeTimestampsAvailable: false,
      providerRequestId: null,
      completedAt: new Date().toISOString(),
    });
    const stub = useStub("success");

    const outcome = await generateVoiceOver(runId);

    expect(outcome).toEqual({ ok: false, reason: "narration-complete" });
    expect(stub.calls).toHaveLength(0);
    expect(getStageAttempts(runId, "voice-over")).toHaveLength(0);
    expect(readFileSync(resolveArtefactPath(folder, "voice-over.mp3"), "utf8")).toBe("existing narration");
  });

  it("the launcher sends nothing either", async () => {
    const runId = register();
    useStub("success");
    await generateVoiceOver(runId);
    const stub = useStub("success");

    voiceOverLauncher.launch(runId);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(stub.calls).toHaveLength(0);
  });

  it("reports an unknown session without sending anything", async () => {
    const stub = useStub("success");

    expect(await generateVoiceOver("does-not-exist")).toEqual({ ok: false, reason: "unknown-session" });
    expect(stub.calls).toHaveLength(0);
  });
});

describe("The launch gate (5.13)", () => {
  it("holds a launch while the session is paused, reports it as held work, and launches it on continue", async () => {
    const stub = useStub("success");
    const runId = register();
    pauseSession(runId);

    voiceOverLauncher.launch(runId);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(stub.calls).toHaveLength(0);
    expect(getStageAttempts(runId, "voice-over")).toHaveLength(0);
    expect(voiceOverLauncher.heldWork(runId).count).toBe(1);
    expect(toSnapshot(runId)?.session.held).toEqual([{ stage: "voice-over", count: 1 }]);

    continueSession(runId);
    await waitFor(() => stateOf(runId) === "voice-over-complete");

    expect(stub.calls).toHaveLength(1);
    expect(voiceOverLauncher.heldWork(runId).count).toBe(0);
  });

  it("counts no held work for a session that failed in the voice phase, completed it, or is generating", async () => {
    const failed = register();
    useStub("not-retryable-failure");
    await generateVoiceOver(failed);
    pauseSession(failed);
    expect(voiceOverLauncher.heldWork(failed).count).toBe(0);

    const done = register();
    useStub("success");
    await generateVoiceOver(done);
    pauseSession(done);
    expect(voiceOverLauncher.heldWork(done).count).toBe(0);
  });
});

describe("Live updates (5.17)", () => {
  it("publishes each state change in order", async () => {
    const runId = register();
    useStub("success");

    await generateVoiceOver(runId);

    const states = published.filter((s) => s.session.sessionId === runId).map((s) => s.session.state);
    expect(states[0]).toBe("voice-over-generating");
    expect(states.at(-1)).toBe("voice-over-complete");
  });

  it("publishes a failure", async () => {
    const runId = register();
    useStub("not-retryable-failure");

    await generateVoiceOver(runId);

    const states = published.filter((s) => s.session.sessionId === runId).map((s) => s.session.state);
    expect(states).toEqual(["voice-over-generating", "failed"]);
  });
});

describe("Logs (5.18, 5.19)", () => {
  it("logs every attempt with session id, stage, provider, sequence, external request id, outcome and latency, and the script's length and hash", async () => {
    const runId = register();
    useStub("success");

    await generateVoiceOver(runId);

    const entry = logs.find((log) => log.event === "voice-over.attempt.finished");
    expect(entry).toMatchObject({
      sessionId: runId,
      stage: "voice-over",
      provider: "stub-voice",
      attemptNumber: 1,
      providerRequestId: "stub-request-1",
      outcome: "success",
      scriptLength: SCRIPT.length,
      scriptSha256: createHash("sha256").update(SCRIPT).digest("hex"),
    });
    expect(typeof entry?.latencyMs).toBe("number");
    expect(logs.some((log) => log.event === "voice-over.attempt.started")).toBe(true);
  });

  it("never contains the script text or a credential, on success or failure", async () => {
    const script = "A very distinctive sentence about purple elephants.";
    const secret = "super-secret-key-value";
    for (const status of [200, 401, 503]) {
      const runId = register(script);
      useProvider(
        createElevenLabsVoiceProvider({
          loadKey: () => secret,
          fetchFn: (async () =>
            status === 200
              ? new Response(JSON.stringify({ audio_base64: Buffer.from(createSilentMp3(1)).toString("base64") }), { status })
              : new Response(`${script} ${secret}`, { status })) as unknown as typeof fetch,
        }),
      );
      await generateVoiceOver(runId);
    }

    const serialized = JSON.stringify(logs);
    expect(logs.length).toBeGreaterThan(0);
    expect(serialized).not.toContain("purple elephants");
    expect(serialized).not.toContain(secret);
  });
});

// level-voice-over-volume — a voice-over whose volume drifts is levelled before it is stored; a problem in the step
// never fails the session. The tools are replaced, so no real fade is needed: the decision itself is tested elsewhere.
describe("A voice-over whose volume drifts is levelled before it is stored", () => {
  const level = (db: number, seconds: number): number[] => Array.from({ length: seconds }, () => db);
  const FADED = [...level(-20, 50), ...level(-30, 10), ...level(-20, 50)];
  const IMPROVED = FADED.map((value, second) => value + (second < 50 ? 0 : second < 60 ? (second - 49) * 0.8 : second < 70 ? (70 - second) * 0.8 : 0));
  const ORIGINAL = createSilentMp3(3);
  const LEVELLED = createSilentMp3(2);

  function toolsFor(overrides: Partial<LevelTools> = {}): LevelTools {
    let measured = 0;
    return {
      measure: () => Promise.resolve(measured++ === 0 ? FADED : IMPROVED),
      level: () => Promise.resolve(LEVELLED),
      durationSeconds: () => ffmpegLevelTools.durationSeconds(ORIGINAL),
      peakDb: () => Promise.resolve(-3),
      ...overrides,
    };
  }

  afterEach(() => setLevelTools(ffmpegLevelTools));

  it("stores the levelled MP3, its measured duration and the provider's timestamps unmodified", async () => {
    setLevelTools(toolsFor());
    const runId = register();
    useStub("hang");
    const timestamps = { characters: ["T"], character_start_times_seconds: [0], character_end_times_seconds: [0.1] };

    const outcome = await confirmVoiceOver(runId, { kind: "success", audio: ORIGINAL, nativeTimestamps: timestamps });

    expect(outcome.stored).toBe(true);
    const folder = getRun(runId)?.projectFolder ?? "";
    expect(readFileSync(resolveArtefactPath(folder, "voice-over.mp3")).equals(LEVELLED)).toBe(true);
    expect(JSON.parse(readFileSync(resolveArtefactPath(folder, "voice-over-timestamps.json"), "utf8"))).toEqual(timestamps);
    expect(getVoiceOver(runId)).toMatchObject({ sizeBytes: LEVELLED.byteLength, nativeTimestampsAvailable: true });
    expect(getVoiceOver(runId)?.durationSeconds).toBeCloseTo(await ffmpegLevelTools.durationSeconds(ORIGINAL), 5);
  });

  it("stores the provider's MP3 byte for byte when there is no dip, and logs no warning", async () => {
    setLevelTools(toolsFor({ measure: () => Promise.resolve(level(-20, 110)) }));
    const runId = register();
    useStub("hang");

    await confirmVoiceOver(runId, { kind: "success", audio: ORIGINAL });

    const folder = getRun(runId)?.projectFolder ?? "";
    expect(readFileSync(resolveArtefactPath(folder, "voice-over.mp3")).equals(ORIGINAL)).toBe(true);
    expect(logs.filter((entry) => entry.event === "voice-level-skipped")).toEqual([]);
  });

  it("reaches voice-over-complete with the provider's MP3 and a warning when the levelling tool fails", async () => {
    setLevelTools(toolsFor({ measure: () => Promise.reject(new Error("ffmpeg could not start")) }));
    const runId = register();
    useStub("success");

    await generateVoiceOver(runId);

    expect(stateOf(runId)).toBe("voice-over-complete");
    const folder = getRun(runId)?.projectFolder ?? "";
    expect(readFileSync(resolveArtefactPath(folder, "voice-over.mp3")).length).toBeGreaterThan(0);
    expect(logs).toContainEqual(expect.objectContaining({ event: "voice-level-skipped", sessionId: runId, reason: "tool-failed" }));
  });

  it("does not measure or level again when the voice-over is already stored, as after a retry or a restart", async () => {
    let measurements = 0;
    const counting = toolsFor();
    setLevelTools({ ...counting, measure: (audio) => { measurements++; return counting.measure(audio); } });
    const runId = register();
    useStub("hang");
    await confirmVoiceOver(runId, { kind: "success", audio: ORIGINAL });
    const measuredOnce = measurements;
    const folder = getRun(runId)?.projectFolder ?? "";
    const stored = readFileSync(resolveArtefactPath(folder, "voice-over.mp3"));

    const again = await confirmVoiceOver(runId, { kind: "success", audio: ORIGINAL });

    expect(again).toEqual({ stored: false, reason: "already-stored" });
    expect(measurements).toBe(measuredOnce);
    expect(readFileSync(resolveArtefactPath(folder, "voice-over.mp3")).equals(stored)).toBe(true);
  });

  it("logs a warning and stores the provider's MP3 when the levelled one is rejected", async () => {
    setLevelTools(toolsFor({ peakDb: () => Promise.resolve(-0.2) }));
    const runId = register();
    useStub("hang");

    await confirmVoiceOver(runId, { kind: "success", audio: ORIGINAL });

    const folder = getRun(runId)?.projectFolder ?? "";
    expect(readFileSync(resolveArtefactPath(folder, "voice-over.mp3")).equals(ORIGINAL)).toBe(true);
    expect(logs).toContainEqual(expect.objectContaining({ event: "voice-level-skipped", reason: "clipped" }));
  });
});

describe("long-script-voice-over", () => {
  const long = "The sun rose slowly over the quiet hills.\n\n".repeat(264); // 11,352 characters

  /** A fake ElevenLabs behind the real adapter: one second of audio per request, timestamps spread over most of it. */
  function useFake(refusal?: string): { requests: number } {
    const seen = { requests: 0 };
    useProvider(
      createElevenLabsVoiceProvider({
        loadKey: () => "key",
        fetchFn: (async (_url: unknown, init: RequestInit) => {
          seen.requests += 1;
          if (refusal) return new Response(JSON.stringify({ detail: { status: refusal, message: "raw provider message" } }), { status: 400 });
          const characters = [...(JSON.parse(init.body as string) as { text: string }).text];
          const step = 0.9 / characters.length;
          return new Response(
            JSON.stringify({
              audio_base64: Buffer.from(createSilentMp3(1)).toString("base64"),
              alignment: { characters, character_start_times_seconds: characters.map((_, i) => i * step), character_end_times_seconds: characters.map((_, i) => (i + 1) * step) },
            }),
            { status: 200 },
          );
        }) as unknown as typeof fetch,
      }),
    );
    return seen;
  }

  it("narrates a long script in parts as one voice-over and one attempt, with usable native timestamps", async () => {
    const runId = register(long);
    const seen = useFake();

    await generateVoiceOver(runId);

    expect(seen.requests).toBe(2);
    expect(getStageAttempts(runId, "voice-over")).toHaveLength(1);
    const voiceOver = getVoiceOver(runId)!;
    expect(voiceOver.durationSeconds).toBeGreaterThan(1.9);
    const raw = JSON.parse(readFileSync(resolveArtefactPath(getRun(runId)!.projectFolder, voiceOver.timestampsPath!), "utf8")) as unknown;
    const parsed = parseNativeTimestamps(raw);
    if (!parsed.ok) throw new Error(parsed.reason);
    expect(checkTimestamps(parsed.characters, long, voiceOver.durationSeconds, "exact")).toEqual({ usable: true });
  });

  it("explains a recognised refusal on the session and logs the provider's code", async () => {
    const runId = register();
    useFake("max_character_limit_exceeded");

    await generateVoiceOver(runId);

    expect(getRun(runId)?.failure?.cause).toBe(
      "The voice-over could not be generated: the voice provider answered HTTP 400: the script is longer than the voice provider accepts. The script is unchanged.",
    );
    expect(logs.find((log) => log.event === "voice-over.attempt.finished")?.providerCode).toBe("max_character_limit_exceeded");
    const session = JSON.stringify(toSnapshot(runId));
    expect(session).not.toContain("max_character_limit_exceeded");
    expect(session).not.toContain("raw provider message");
  });
});
