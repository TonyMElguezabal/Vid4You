// character-consistency (JOS-283) — the image request's prompt is the scene's instruction plus the session's own character
// descriptions, added by code so every request describes a character identically. Pure: the stored instruction never changes.

/** One recurring character of a session; `main` is the one the reference image shows. */
export interface CastMember {
  name: string;
  description: string;
  main: boolean;
}

/**
 * Text written in the picture, which names nobody who is drawn. A single quote opens only after a non-letter and closes only
 * before one, so apostrophes ("Marcus's", "parents'", "I've") do not count.
 */
const QUOTED_TEXT = /(?<![\p{L}\p{N}])'.*?'(?![\p{L}\p{N}])|‘.*?’(?![\p{L}\p{N}])|“[^”]*”|"[^"]*"/gu;

function namesWholeWord(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(text);
}

function referenceSentence(main: CastMember, present: readonly CastMember[]): string {
  if (!present.includes(main)) {
    return `The reference image shows ${main.name}, who is not in this picture. Use it for illustration style only: do not draw ${main.name}, and give nobody that face or clothing.`;
  }
  const others = present.filter((member) => member !== main).map((member) => member.name);
  const only = `The reference image shows ${main.name} only: draw ${main.name} exactly like it.`;
  if (others.length === 0) return only;
  const list = new Intl.ListFormat("en-GB").format(others);
  const verb = others.length === 1 ? "is a different person: never give them" : "are different people: never give them";
  return `${only} ${list} ${verb} ${main.name}'s face, hair or clothing.`;
}

// on-screen-text-control (JOS-284): the image model adds lettering of its own unless told that the quoted text is all there is.
export const TEXT_SENTENCE =
  "Write only the quoted words and numbers, large and bold, without the quotation marks, each fully visible, flat and horizontal. Do not write character names as tags. No other lettering anywhere.";

function characterParts(instruction: string, cast: readonly CastMember[], hasReference: boolean): string[] {
  const drawnText = instruction.replace(QUOTED_TEXT, " ");
  const present = cast.filter((member) => namesWholeWord(drawnText, member.name));
  const main = cast.find((member) => member.main);
  // With a reference, the image is the main character's only description: the reasoning model never sees it, so its text can contradict it.
  const described = present.filter((member) => !(hasReference && member === main));
  const parts: string[] = [];
  if (described.length > 0) {
    parts.push(["Characters in this picture, drawn exactly like this:", ...described.map((member) => `${member.name}: ${member.description}`)].join("\n"));
  }
  if (hasReference && main) parts.push(referenceSentence(main, present));
  return parts;
}

/** `quotedText` is true for a session whose instructions quote every text they want written. */
export function composeImagePrompt(instruction: string, cast: readonly CastMember[] | null, hasReference: boolean, quotedText: boolean): string {
  const parts = [instruction, ...(cast?.length ? characterParts(instruction, cast, hasReference) : [])];
  if (quotedText) parts.push(TEXT_SENTENCE);
  return parts.join("\n\n");
}
