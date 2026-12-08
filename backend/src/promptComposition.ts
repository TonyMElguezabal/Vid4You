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

export function composeImagePrompt(instruction: string, cast: readonly CastMember[] | null, hasReference: boolean): string {
  if (!cast?.length) return instruction;
  const drawnText = instruction.replace(QUOTED_TEXT, " ");
  const present = cast.filter((member) => namesWholeWord(drawnText, member.name));
  const main = cast.find((member) => member.main);
  // With a reference, the image is the main character's only description: the reasoning model never sees it, so its text can contradict it.
  const described = present.filter((member) => !(hasReference && member === main));
  const parts = [instruction];
  if (described.length > 0) {
    parts.push(["Characters in this picture, drawn exactly like this:", ...described.map((member) => `${member.name}: ${member.description}`)].join("\n"));
  }
  if (hasReference && main) parts.push(referenceSentence(main, present));
  return parts.join("\n\n");
}
