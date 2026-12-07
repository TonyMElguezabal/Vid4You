import { keyFor, stageApiKey } from "./keyStore.ts";
import { buildProfileRegistry, profileRegistrySlot } from "./profileRegistry.ts";
import { phaseTimeoutMs } from "./config/providers.ts";
import { contextAfter, contextBefore, joinVoiceParts, splitScript } from "./voiceParts.ts";

// generate-voice-over (JOS-136) Decision 4 — the voice stage's provider (PRD
// §11): ElevenLabs text-to-speech with timestamps. The adapter makes one
// request, or one per part of a script over the per-request limit
// (long-script-voice-over): no SDK and no retry loop, since retries belong to the retry
// policy (JOS-184) and a hidden retry would multiply its budget. The call is
// synchronous: the audio comes back in the same round trip, so there is no job
// to poll after a restart.
//
// No default time limit: the 10 s in the constants module was measured on a
// 142-character script, while this story sends scripts of any length (design
// Decision 5). The per-phase maximum belongs to JOS-185, which passes it in.

export interface VoiceSynthesisRequest {
  /** The session's stored script, exactly as stored (PRD §4.2). */
  text: string;
  language: string;
  voiceId: string;
  model: string;
  outputFormat: string;
  /** `"default"` leaves the provider's own speed; a number overrides it. */
  speed: "default" | number;
  /** redo-scene-narration (JOS-282), design Decision 6 — a narration take's surrounding script, so its tone matches. */
  previousText?: string;
  nextText?: string;
}

export type VoiceSynthesisResult =
  | {
      kind: "success";
      audio: Uint8Array;
      /** The provider's own character timestamps, unmodified; absent when it returned none. */
      nativeTimestamps?: unknown;
      providerRequestId?: string;
    }
  | { kind: "failed_transient"; reason: string; /** alert-unresponsive-provider (JOS-257) Decision 1 — set only when `fetch` itself failed: the provider never answered. */ unresponsive?: true; providerCode?: string }
  | { kind: "failed_not_retryable"; reason: string; /** The provider's own error code, for the log only: it never reaches the session. */ providerCode?: string };

/** The port the voice phase depends on; tests pass a stub, production the ElevenLabs adapter. */
export interface VoiceProvider {
  synthesize(request: VoiceSynthesisRequest): Promise<VoiceSynthesisResult>;
}

const ELEVENLABS_BASE_URL = "https://api.elevenlabs.io/v1/text-to-speech";

/** Product owner rule (design Decision 4): not retryable for 4xx except 408 and 429; transient otherwise. */
function classifyHttpStatus(status: number): "failed_transient" | "failed_not_retryable" {
  return status >= 400 && status < 500 && status !== 408 && status !== 429 ? "failed_not_retryable" : "failed_transient";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** long-script-voice-over — our own sentence for a refusal we recognise; the provider's message is never used. */
const REFUSALS: ReadonlyMap<string, string> = new Map([
  ["max_character_limit_exceeded", "the script is longer than the voice provider accepts"],
  ["quota_exceeded", "the voice provider account has too few character credits left"],
  ["voice_not_found", "the configured voice is not available"],
  ["invalid_api_key", "the voice provider rejected the API key"],
]);

/** Only `detail.status` / `detail.code`, and only when it looks like a code: nothing else of the body is kept. */
async function errorCodeOf(response: Response): Promise<string | undefined> {
  const body: unknown = await response.json().catch(() => null);
  if (!isRecord(body) || !isRecord(body.detail)) return undefined;
  const codes = [body.detail.status, body.detail.code].filter((code): code is string => typeof code === "string" && /^[a-z0-9_]{1,64}$/.test(code));
  return codes.find((code) => REFUSALS.has(code)) ?? codes[0];
}

export function createElevenLabsVoiceProvider(
  options: { fetchFn?: typeof fetch; loadKey?: () => string; timeoutMs?: number } = {},
): VoiceProvider {
  const fetchFn = options.fetchFn ?? fetch;
  const loadKey = options.loadKey ?? (() => stageApiKey("voice"));
  const timeoutMs = options.timeoutMs;

  async function synthesizeOne(request: VoiceSynthesisRequest): Promise<VoiceSynthesisResult> {
    let apiKey: string;
    try {
      apiKey = loadKey();
    } catch (err) {
      // The loader's message names the credential and never contains a value.
      return { kind: "failed_not_retryable", reason: err instanceof Error ? err.message : "missing API key for the voice role" };
    }

    const url = `${ELEVENLABS_BASE_URL}/${encodeURIComponent(request.voiceId)}/with-timestamps?output_format=${encodeURIComponent(request.outputFormat)}`;
    // The script goes as stored: not trimmed or rewritten by us (PRD §4.2). The provider is told to always
    // normalise it, because its "auto" default misread amounts such as $2,640 and $13,500 aloud.
    const body: Record<string, unknown> = {
      text: request.text,
      model_id: request.model,
      language_code: request.language,
      apply_text_normalization: "on",
    };
    if (request.speed !== "default") body.voice_settings = { speed: request.speed };
    // A take at the script's start or end has no context on that side: an empty one is not sent.
    if (request.previousText) body.previous_text = request.previousText;
    if (request.nextText) body.next_text = request.nextText;

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: "POST",
        headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      return {
        kind: "failed_transient",
        reason:
          timedOut && timeoutMs !== undefined
            ? `the voice provider did not answer within the ${Math.round(timeoutMs / 1000)} s time limit`
            : "the voice provider could not be reached",
        unresponsive: true,
      };
    }

    if (!response.ok) {
      // The body is deliberately not copied into the reason: it can carry raw provider detail.
      const providerCode = await errorCodeOf(response);
      const explanation = providerCode === undefined ? undefined : REFUSALS.get(providerCode);
      return {
        kind: classifyHttpStatus(response.status),
        reason: `the voice provider answered HTTP ${response.status}${explanation ? `: ${explanation}` : ""}`,
        ...(providerCode ? { providerCode } : {}),
      };
    }

    const payload: unknown = await response.json().catch(() => null);
    if (!isRecord(payload) || typeof payload.audio_base64 !== "string" || payload.audio_base64.length === 0) {
      return { kind: "failed_transient", reason: "the voice provider's response did not contain audio" };
    }

    const result: VoiceSynthesisResult = { kind: "success", audio: Buffer.from(payload.audio_base64, "base64") };
    if (payload.alignment !== undefined && payload.alignment !== null) result.nativeTimestamps = payload.alignment;
    const requestId = response.headers.get("request-id");
    if (requestId) result.providerRequestId = requestId;
    return result;
  }

  return {
    // long-script-voice-over — the parts go one at a time (one request slot); the first failure ends the call.
    async synthesize(request) {
      const texts = splitScript(request.text, request.language);
      if (texts.length === 1) return synthesizeOne(request);

      const parts: Extract<VoiceSynthesisResult, { kind: "success" }>[] = [];
      let start = 0;
      for (const text of texts) {
        const end = start + text.length;
        const result = await synthesizeOne({
          ...request,
          text,
          previousText: start === 0 ? request.previousText : contextBefore(request.text, start),
          nextText: end === request.text.length ? request.nextText : contextAfter(request.text, end),
        });
        if (result.kind !== "success") return result;
        parts.push(result);
        start = end;
      }

      try {
        const joined = await joinVoiceParts(parts, request.outputFormat);
        const providerRequestId = parts.at(-1)?.providerRequestId;
        return { kind: "success", ...joined, ...(providerRequestId ? { providerRequestId } : {}) };
      } catch {
        return { kind: "failed_not_retryable", reason: "the voice-over's parts could not be joined" };
      }
    },
  };
}

/** The modes the stub adapter can be configured for (group 5 and later tests). */
export type StubVoiceProviderMode =
  | "success"
  | "success-without-timestamps"
  | "transient-failure"
  | "not-retryable-failure"
  | "transient-twice-then-success"
  | "undecodable-audio"
  | "empty-audio"
  | "hang"
  /** stage-execution-time-limit (JOS-185), manual testing: the first call never answers, later calls succeed. */
  | "hang-once-then-success"
  /** stage-execution-time-limit (JOS-185), manual testing: every call succeeds, but only after the maximum time has passed. */
  | "success-after-limit";

/** How long `success-after-limit` waits by default: the voice stage's maximum time plus two seconds (two seconds when the stage is not timed). */
export function lateAnswerDelayMs(): number {
  return (phaseTimeoutMs("voice") ?? 0) + 2000;
}

const MP3_FRAME_BYTES = 417; // MPEG-1 Layer III, 44.1 kHz, 128 kbit/s, no padding: 1152 samples, about 26.1 ms
const MP3_FRAME_SECONDS = 1152 / 44100;

/** Silent audio made of valid MP3 frames, so a real probe can decode it and measure a duration. */
export function createSilentMp3(seconds: number): Uint8Array {
  const frame = Buffer.alloc(MP3_FRAME_BYTES);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  return Buffer.concat(Array.from({ length: Math.max(1, Math.round(seconds / MP3_FRAME_SECONDS)) }, () => frame));
}

function stubTimestamps(text: string): unknown {
  const characters = [...text];
  return {
    characters,
    character_start_times_seconds: characters.map((_, index) => index * 0.05),
    character_end_times_seconds: characters.map((_, index) => (index + 1) * 0.05),
  };
}

/** `text`'s characters spread evenly over the first `seconds` of the audio. */
function stubTimestampsWithin(text: string, seconds: number): unknown {
  const characters = [...text];
  const step = seconds / Math.max(1, characters.length);
  return {
    characters,
    character_start_times_seconds: characters.map((_, index) => index * step),
    character_end_times_seconds: characters.map((_, index) => (index + 1) * step),
  };
}

/** A deterministic stand-in for `VoiceProvider`, used by every test in this story instead of the real ElevenLabs adapter. */
export function createStubVoiceProvider(
  mode: StubVoiceProviderMode,
  options: { audioSeconds?: number; lateAfterMs?: number } = {},
): VoiceProvider & { calls: VoiceSynthesisRequest[]; release: () => void } {
  const calls: VoiceSynthesisRequest[] = [];
  let transientFailuresLeft = 2;
  let releaseHeld: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    releaseHeld = resolve;
  });

  return {
    calls,
    release: () => releaseHeld(),
    async synthesize(request) {
      calls.push(request);
      switch (mode) {
        case "hang":
          await held;
          return { kind: "success", audio: createSilentMp3(options.audioSeconds ?? 1), providerRequestId: "stub-request-hang" };
        case "hang-once-then-success":
          if (calls.length === 1) return new Promise<never>(() => {}); // never settles
          return { kind: "success", audio: createSilentMp3(options.audioSeconds ?? 1), providerRequestId: `stub-request-${calls.length}` };
        case "success-after-limit":
          await new Promise((resolve) => setTimeout(resolve, options.lateAfterMs ?? lateAnswerDelayMs()));
          return { kind: "success", audio: createSilentMp3(options.audioSeconds ?? 1), providerRequestId: "stub-request-late" };
        case "success":
          // redo-scene-narration (JOS-282), design Decision 6 — a take (a request with context) gets timestamps that fit
          // its audio, over its first 75%, so a stubbed session's take can be fitted in tests and E2E.
          if (request.previousText !== undefined || request.nextText !== undefined) {
            const seconds = options.audioSeconds ?? 1;
            return { kind: "success", audio: createSilentMp3(seconds), nativeTimestamps: stubTimestampsWithin(request.text, seconds * 0.75), providerRequestId: "stub-take-request" };
          }
          return {
            kind: "success",
            audio: createSilentMp3(options.audioSeconds ?? 1),
            nativeTimestamps: stubTimestamps(request.text),
            providerRequestId: "stub-request-1",
          };
        case "success-without-timestamps":
          return { kind: "success", audio: createSilentMp3(options.audioSeconds ?? 1), providerRequestId: "stub-request-1" };
        case "undecodable-audio":
          return { kind: "success", audio: Buffer.from("this is not an mp3"), providerRequestId: "stub-request-1" };
        case "empty-audio":
          return { kind: "success", audio: new Uint8Array(0), providerRequestId: "stub-request-1" };
        case "transient-failure":
          return { kind: "failed_transient", reason: "stub: transient voice provider error (503)" };
        case "transient-twice-then-success":
          if (transientFailuresLeft > 0) {
            transientFailuresLeft -= 1;
            return { kind: "failed_transient", reason: "stub: transient voice provider error (503)" };
          }
          return {
            kind: "success",
            audio: createSilentMp3(options.audioSeconds ?? 1),
            nativeTimestamps: stubTimestamps(request.text),
            providerRequestId: "stub-request-1",
          };
        case "not-retryable-failure":
          return { kind: "failed_not_retryable", reason: "stub: voice provider rejected the input" };
      }
    },
  };
}

// ---- Registry (mirrors videoProvider.ts) ----

export interface VoiceProviderRegistry {
  defaultIdentifier: string;
  adapters: Record<string, VoiceProvider>;
  labels?: Record<string, string>;
  aliases?: readonly string[];
  retired?: readonly string[];
}

function defaultRegistry(): VoiceProviderRegistry {
  // manage-providers-from-admin (JOS-218): one adapter per voice profile, with its own key. The voice parameters travel
  // in the synthesis request, which the voice phase builds from the bound profile.
  return buildProfileRegistry("voice", (profile) => createElevenLabsVoiceProvider({ loadKey: () => keyFor(profile.id) }));
}

const slot = profileRegistrySlot<VoiceProvider, VoiceProviderRegistry>(defaultRegistry);

export function getVoiceProviderRegistry(): VoiceProviderRegistry {
  return slot.get();
}

export function setVoiceProviderRegistry(next: VoiceProviderRegistry): void {
  slot.set(next);
}

export function resetVoiceProviderRegistry(): void {
  slot.reset();
}
