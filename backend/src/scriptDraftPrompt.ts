import { NARRATION_WORDS_PER_MINUTE, SCRIPT_DRAFT_TONES } from "./config/providers.ts";

// script-brief-draft (JOS-285), design Decision 7 — what the writer is told, as one pure module.

export interface ScriptBrief {
  title: string;
  topic: string;
  /** One to three ids from `SCRIPT_DRAFT_TONES`. */
  tones: readonly string[];
  toneNote: string;
  durationMinutes: number;
  hook: string;
  language: string;
}

export interface ScriptDraftRequest {
  system: string;
  user: string;
}

const SYSTEM_PROMPT = [
  "You write the narration script of a YouTube video. The text is read aloud exactly as you write it.",
  "Open with a hook in the first lines that makes a stranger keep watching. No greeting: no \"hey guys\", no \"welcome back\", no channel introduction.",
  "Plant an open loop about every 45 seconds: a question or promise the script answers only later, so the viewer keeps watching.",
  "Give each main point a named, relatable fictional person and a short story, and keep that person consistent.",
  "Write plain spoken prose in paragraphs. No markdown, no headings, no lists, no stage directions, no scene labels, no emojis and no music cues.",
  "Never invent statistics, studies, quotes or news. A number that only illustrates a point is framed as an example.",
  "Make no claims about real, named people.",
  "Answer with only the script: no title, no notes, no comment before or after it.",
].join("\n");

const toneLabel = (id: string): string => SCRIPT_DRAFT_TONES.find((tone) => tone.id === id)?.label ?? id;

export function buildScriptDraftRequest(brief: ScriptBrief): ScriptDraftRequest {
  const words = brief.durationMinutes * NARRATION_WORDS_PER_MINUTE;
  const labels = brief.tones.map(toneLabel).join(", ");
  const lines = [
    `Title: ${brief.title}`,
    `Topic: ${brief.topic}`,
    `Language of the script: ${brief.language}`,
    `Length: about ${words} words (${brief.durationMinutes} minutes of narration).`,
    brief.tones.length > 1
      ? `Tone: ${labels}. Blend them into one consistent voice.`
      : `Tone: ${labels}.`,
  ];
  if (brief.toneNote.trim()) lines.push(`Tone note: ${brief.toneNote.trim()}`);
  lines.push(
    brief.hook.trim()
      ? `Use this as the opening idea, polished only lightly: ${brief.hook.trim()}`
      : "No hook was given: invent a hook that fits the topic.",
  );
  return { system: SYSTEM_PROMPT, user: lines.join("\n") };
}
