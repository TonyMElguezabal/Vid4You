import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FFPROBE } from "../src/config/ffmpeg.ts";
import { MAX_REQUEST_CHARACTERS, splitScript } from "../src/voiceParts.ts";
import { createElevenLabsVoiceProvider, createSilentMp3, type VoiceSynthesisRequest } from "../src/voiceProvider.ts";

// long-script-voice-over — a script over the per-request limit is cut, narrated part by part and joined; a refusal
// says why in plain words.

const REQUEST: VoiceSynthesisRequest = { text: "", language: "en", voiceId: "voice", model: "eleven_multilingual_v2", outputFormat: "mp3_44100_128", speed: "default" };

/** Paragraphs of exactly 400 characters, the blank line included. */
const paragraph = `${"word ".repeat(79)}a. \n\n`.padStart(400, "x");
const script = (characters: number): string => paragraph.repeat(Math.ceil(characters / paragraph.length)).slice(0, characters);

type Body = { text: string; previous_text?: string; next_text?: string };

/** A fake ElevenLabs: each answer is `seconds` of real MP3 with timestamps spread over it. */
function fakeProvider(answer: (body: Body, index: number) => Response | undefined = () => undefined, seconds = 1) {
  const bodies: Body[] = [];
  const fetchFn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(init?.body as string) as Body;
    bodies.push(body);
    return answer(body, bodies.length - 1) ?? success(body.text, seconds, `req-${bodies.length}`);
  }) as typeof fetch;
  return { bodies, provider: createElevenLabsVoiceProvider({ fetchFn, loadKey: () => "test-key" }) };
}

function success(text: string, seconds: number, requestId: string, alignment = true): Response {
  const characters = [...text];
  const step = seconds / characters.length;
  return new Response(
    JSON.stringify({
      audio_base64: Buffer.from(createSilentMp3(seconds)).toString("base64"),
      ...(alignment
        ? { alignment: { characters, character_start_times_seconds: characters.map((_, i) => i * step), character_end_times_seconds: characters.map((_, i) => (i + 1) * step) } }
        : {}),
    }),
    { status: 200, headers: { "request-id": requestId } },
  );
}

function durationOf(audio: Uint8Array): number {
  const folder = mkdtempSync(join(tmpdir(), "vid4you-test-"));
  try {
    const file = join(folder, "a.mp3");
    writeFileSync(file, audio);
    return Number(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe("Cutting a script", () => {
  it("keeps a script at the limit whole", () => {
    const text = script(MAX_REQUEST_CHARACTERS);
    expect(splitScript(text, "en")).toEqual([text]);
  });

  it("cuts a longer script into similar parts at a paragraph break, losing nothing", () => {
    const text = script(11_352);
    const parts = splitScript(text, "en");

    expect(parts).toHaveLength(2);
    expect(parts.join("")).toBe(text);
    expect(parts[0]!.endsWith("\n\n")).toBe(true);
    expect(Math.abs(parts[0]!.length - parts[1]!.length)).toBeLessThanOrEqual(800);
  });

  it("falls back to a sentence end, then to a space, then to the limit", () => {
    const sentences = "One two three. ".repeat(10);
    expect(splitScript(sentences, "en", 100).every((part) => part.endsWith(". "))).toBe(true);
    const words = "word ".repeat(30);
    expect(splitScript(words, "en", 100).every((part) => part.endsWith(" "))).toBe(true);
    expect(splitScript("x".repeat(250), "en", 100).map((part) => part.length)).toEqual([100, 100, 50]);
  });

  it("never exceeds the limit", () => {
    const text = script(35_000);
    const parts = splitScript(text, "en");
    expect(parts.every((part) => part.length <= MAX_REQUEST_CHARACTERS)).toBe(true);
    expect(parts.join("")).toBe(text);
  });
});

describe("Narrating a long script", () => {
  const text = script(11_352);

  it("sends the parts in order with their surrounding text, and joins audio and timestamps", async () => {
    const { bodies, provider } = fakeProvider();

    const result = await provider.synthesize({ ...REQUEST, text });

    expect(bodies.map((body) => body.text).join("")).toBe(text);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toHaveProperty("previous_text");
    expect(text.startsWith(bodies[0]!.text + bodies[0]!.next_text!)).toBe(true);
    expect(bodies[1]!.previous_text && bodies[0]!.text.endsWith(bodies[1]!.previous_text)).toBeTruthy();
    expect(bodies[1]).not.toHaveProperty("next_text");

    expect(result.kind).toBe("success");
    if (result.kind !== "success") return;
    expect(result.providerRequestId).toBe("req-2");
    const duration = durationOf(result.audio);
    expect(duration).toBeGreaterThan(1.9);
    expect(duration).toBeLessThan(2.2);
    const timestamps = result.nativeTimestamps as { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
    expect(timestamps.characters.join("")).toBe(text);
    const starts = timestamps.character_start_times_seconds;
    expect(starts.every((start, i) => i === 0 || start >= starts[i - 1]!)).toBe(true);
    expect(starts[bodies[0]!.text.length]).toBeCloseTo(1, 1);
    expect(timestamps.character_end_times_seconds.at(-1)).toBeCloseTo(2, 1);
  });

  it("puts the caller's own context on the outer edges", async () => {
    const { bodies, provider } = fakeProvider();

    await provider.synthesize({ ...REQUEST, text, previousText: "Before. ", nextText: " After." });

    expect(bodies[0]!.previous_text).toBe("Before. ");
    expect(bodies[1]!.next_text).toBe(" After.");
  });

  it("fails with the failed part's classification and sends nothing after it", async () => {
    const { bodies, provider } = fakeProvider((_body, index) => (index === 0 ? new Response("{}", { status: 503 }) : undefined));

    const result = await provider.synthesize({ ...REQUEST, text });

    expect(result).toEqual({ kind: "failed_transient", reason: "the voice provider answered HTTP 503" });
    expect(bodies).toHaveLength(1);
  });

  it("returns no timestamps when any part has none", async () => {
    const { provider } = fakeProvider((body, index) => (index === 1 ? success(body.text, 1, "req-2", false) : undefined));

    const result = await provider.synthesize({ ...REQUEST, text });

    expect(result.kind === "success" && result.nativeTimestamps).toBeUndefined();
    expect(result.kind).toBe("success");
  });

  it("reports parts that cannot be joined as not retryable", async () => {
    const { provider } = fakeProvider(() => new Response(JSON.stringify({ audio_base64: Buffer.from("not audio").toString("base64") }), { status: 200 }));

    const result = await provider.synthesize({ ...REQUEST, text });

    expect(result).toEqual({ kind: "failed_not_retryable", reason: "the voice-over's parts could not be joined" });
  });

  it("returns a single part's audio as the provider sent it", async () => {
    const { bodies, provider } = fakeProvider();

    const result = await provider.synthesize({ ...REQUEST, text: script(MAX_REQUEST_CHARACTERS) });

    expect(bodies).toHaveLength(1);
    expect(result.kind === "success" && Buffer.from(result.audio).equals(Buffer.from(createSilentMp3(1)))).toBe(true);
  });
});

describe("Why a request was refused", () => {
  const refused = async (body: string) => fakeProvider(() => new Response(body, { status: 400 })).provider.synthesize({ ...REQUEST, text: "Hello." });

  it.each([
    ["max_character_limit_exceeded", "the script is longer than the voice provider accepts"],
    ["quota_exceeded", "the voice provider account has too few character credits left"],
    ["voice_not_found", "the configured voice is not available"],
    ["invalid_api_key", "the voice provider rejected the API key"],
  ])("explains %s and keeps the code out of the reason", async (code, sentence) => {
    const result = await refused(JSON.stringify({ detail: { status: code, message: "raw provider message" } }));

    expect(result).toEqual({ kind: "failed_not_retryable", reason: `the voice provider answered HTTP 400: ${sentence}`, providerCode: code });
  });

  it("reads the code field too", async () => {
    const result = await refused(JSON.stringify({ detail: { status: "invalid_request", code: "quota_exceeded" } }));

    expect(result).toMatchObject({ providerCode: "quota_exceeded" });
  });

  it("names only the status for an unknown code, which is still returned for the log", async () => {
    const result = await refused(JSON.stringify({ detail: { status: "something_new" } }));

    expect(result).toEqual({ kind: "failed_not_retryable", reason: "the voice provider answered HTTP 400", providerCode: "something_new" });
  });

  it.each(["<html>", "{}", JSON.stringify({ detail: "a sentence" }), JSON.stringify({ detail: { status: "Not a code: secret text" } })])("takes nothing from %s", async (body) => {
    expect(await refused(body)).toEqual({ kind: "failed_not_retryable", reason: "the voice provider answered HTTP 400" });
  });
});
