import { describe, expect, it } from "vitest";
import { composeImagePrompt as compose, type CastMember } from "../src/promptComposition.ts";

// character-consistency (JOS-283), design Decisions 2 and 4 — what is added to an image instruction before it is sent.

const warry: CastMember = { name: "Warry", description: "an elderly man in a navy suit", main: true };
const marcus: CastMember = { name: "Marcus", description: "a man in a coral shirt", main: false };
const maya: CastMember = { name: "Maya", description: "a woman in a teal blouse", main: false };
const cast = [warry, marcus, maya];

const HEADING = "Characters in this picture, drawn exactly like this:";
const TEXT_SENTENCE =
  "Write only the quoted words and numbers, large and bold, without the quotation marks, each fully visible, flat and horizontal. Do not write character names as tags. No other lettering anywhere.";

const composeImagePrompt = (instruction: string, members: readonly CastMember[] | null, hasReference: boolean): string =>
  compose(instruction, members, hasReference, false);

describe("composeImagePrompt", () => {
  it("sends the instruction unchanged without a cast", () => {
    expect(composeImagePrompt("Marcus waves.", null, true)).toBe("Marcus waves.");
    expect(composeImagePrompt("Marcus waves.", [], true)).toBe("Marcus waves.");
  });

  it("describes the named characters, in cast order", () => {
    expect(composeImagePrompt("Maya and Marcus compare notes.", cast, false)).toBe(
      `Maya and Marcus compare notes.\n\n${HEADING}\nMarcus: a man in a coral shirt\nMaya: a woman in a teal blouse`,
    );
  });

  it("matches a possessive but not part of a longer word", () => {
    expect(composeImagePrompt("Marcus’s timeline and Marcus's house.", cast, false)).toContain("Marcus: a man in a coral shirt");
    expect(composeImagePrompt("A Mayan calendar.", cast, false)).toBe("A Mayan calendar.");
  });

  it.each([
    "A sign reads 'Wealthy Warry'.",
    "A sign reads “Wealthy Warry”.",
    'A sign reads "Wealthy Warry".',
    "A sign reads ‘Wealthy Warry’.",
    "A card reads 'Warry’s tip: I’ve saved'.",
  ])("ignores a name that only appears in on-image text: %s", (instruction) => {
    expect(composeImagePrompt(instruction, cast, false)).toBe(instruction);
  });

  it("keeps a name between two possessives or contractions", () => {
    expect(composeImagePrompt("The parents' house where Maya isn't smiling.", cast, false)).toContain("Maya: a woman in a teal blouse");
  });

  it("lets the reference alone describe the main character", () => {
    expect(composeImagePrompt("Warry points at a chart.", cast, true)).toBe(
      "Warry points at a chart.\n\nThe reference image shows Warry only: draw Warry exactly like it.",
    );
    expect(composeImagePrompt("Warry points at a chart.", cast, false)).toContain("Warry: an elderly man in a navy suit");
  });

  it("keeps the others from taking the main character's looks", () => {
    const prompt = composeImagePrompt("Warry stands between Marcus and Maya.", cast, true);

    expect(prompt).not.toContain("an elderly man");
    expect(prompt).toContain("Marcus: a man in a coral shirt");
    expect(prompt).toContain(
      "The reference image shows Warry only: draw Warry exactly like it. Marcus and Maya are different people: never give them Warry's face, hair or clothing.",
    );
  });

  it("limits the reference to style when the main character is absent", () => {
    for (const instruction of ["Marcus buys a car.", "A calculator on a desk."]) {
      expect(composeImagePrompt(instruction, cast, true)).toContain(
        "The reference image shows Warry, who is not in this picture. Use it for illustration style only: do not draw Warry, and give nobody that face or clothing.",
      );
    }
  });

  it("says nothing about the reference without a main character or without a reference", () => {
    expect(composeImagePrompt("Marcus buys a car.", [marcus, maya], true)).not.toContain("reference");
    expect(composeImagePrompt("Warry points.", cast, false)).not.toContain("reference");
  });
});

// on-screen-text-control (JOS-284), design Decision 3 — a session decomposed under the text rules forbids other lettering.
describe("composeImagePrompt with quoted text", () => {
  it("ends with the text sentence, also without a cast", () => {
    for (const members of [null, []]) {
      expect(compose("A 'headline'.", members, true, true)).toBe(`A 'headline'.\n\n${TEXT_SENTENCE}`);
    }
  });

  it("puts it after the character and reference parts", () => {
    expect(compose("Marcus waves.", cast, true, true)).toBe(`${composeImagePrompt("Marcus waves.", cast, true)}\n\n${TEXT_SENTENCE}`);
  });
});
