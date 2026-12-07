import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { FFMPEG } from "./config/ffmpeg.ts";
import { decodedShape } from "./narrationTakeAudio.ts";
import { parseNativeTimestamps, type TimestampCharacter } from "./narrationTimestamps.ts";
import { findSentences } from "./sentences.ts";

// long-script-voice-over — cutting a script into requests, the context each one carries, and joining what comes back.

// ponytail: one limit for every voice model (ElevenLabs documents it for eleven_multilingual_v2); move it to the voice
// profile if a model with a lower limit is configured.
export const MAX_REQUEST_CHARACTERS = 10_000;
/** The script sent on each side of a request's text as context, so the tone matches. */
export const CONTEXT_CHARACTERS = 1000;

/** The context on one side: at most 1,000 characters, cut at a whitespace so no word is split. */
export function contextBefore(script: string, at: number): string {
  const from = Math.max(0, at - CONTEXT_CHARACTERS);
  const slice = script.slice(from, at);
  if (from === 0) return slice;
  const cut = slice.search(/\s/u);
  return cut < 0 ? "" : slice.slice(cut);
}
export function contextAfter(script: string, at: number): string {
  const to = Math.min(script.length, at + CONTEXT_CHARACTERS);
  const slice = script.slice(at, to);
  if (to === script.length) return slice;
  const cut = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("\n"));
  return cut < 0 ? "" : slice.slice(0, cut + 1);
}

const endsOf = (text: string, pattern: RegExp): number[] => [...text.matchAll(pattern)].map((match) => match.index + match[0].length);

/**
 * Consecutive slices of at most `limit` characters, so joined they are the script. While the rest is too long, it is
 * cut as near as possible to an equal share: at a paragraph break, else a sentence end, else whitespace.
 */
export function splitScript(script: string, language: string, limit: number = MAX_REQUEST_CHARACTERS): string[] {
  const parts: string[] = [];
  let rest = script;
  while (rest.length > limit) {
    const target = rest.length / Math.ceil(rest.length / limit);
    const window = rest.slice(0, limit);
    const sentenceEnds = findSentences(rest.slice(0, limit + 1), language).map((sentence) => {
      let end = sentence.end;
      while (end < window.length && /\s/u.test(window[end]!)) end++;
      return end;
    });
    const nearest = (ends: number[]): number | undefined =>
      ends.filter((end) => end >= target * 0.8 && end <= limit).sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
    // the last "sentence" of the window is only whatever was cut off at the limit.
    const cut = nearest(endsOf(window, /\n[^\S\n]*\n\s*/gu)) ?? nearest(sentenceEnds.slice(0, -1)) ?? nearest(endsOf(window, /\s+/gu)) ?? limit;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  parts.push(rest);
  return parts;
}

export interface VoicePart {
  audio: Uint8Array;
  nativeTimestamps?: unknown;
}

/**
 * One MP3 from the parts' MP3s, with each part's timestamps moved by the decoded length of the parts before it. No
 * timestamps unless every part has them. Throws when ffmpeg cannot read or join the audio.
 */
export async function joinVoiceParts(parts: readonly VoicePart[], outputFormat: string): Promise<VoicePart> {
  const folder = mkdtempSync(join(tmpdir(), "vid4you-voice-parts-"));
  try {
    const files = parts.map((part, index) => {
      const file = join(folder, `part-${index}.mp3`);
      writeFileSync(file, part.audio);
      return file;
    });

    const characters: TimestampCharacter[] = [];
    let offset = 0;
    let timed = true;
    for (const [index, part] of parts.entries()) {
      const { sampleRate, totalSamples } = await decodedShape(files[index]!);
      const seconds = totalSamples / sampleRate;
      // A part's last times can run a little past its decoded audio; capped, so the next part never starts "before" them.
      const at = (time: number): number => offset + Math.min(time, seconds);
      const parsed = parseNativeTimestamps(part.nativeTimestamps);
      if (parsed.ok) characters.push(...parsed.characters.map(({ text, start, end }) => ({ text, start: at(start), end: at(end) })));
      else timed = false;
      offset += seconds;
    }

    const output = join(folder, "joined.mp3");
    const bitrate = /_(\d+)$/.exec(outputFormat)?.[1] ?? "128";
    const graph = `${files.map((_, index) => `[${index}:a]`).join("")}concat=n=${files.length}:v=0:a=1[out]`;
    await promisify(execFile)(FFMPEG, ["-v", "error", "-y", ...files.flatMap((file) => ["-i", file]), "-filter_complex", graph, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", `${bitrate}k`, output]);

    return {
      audio: readFileSync(output),
      ...(timed
        ? {
            nativeTimestamps: {
              characters: characters.map((character) => character.text),
              character_start_times_seconds: characters.map((character) => character.start),
              character_end_times_seconds: characters.map((character) => character.end),
            },
          }
        : {}),
    };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
