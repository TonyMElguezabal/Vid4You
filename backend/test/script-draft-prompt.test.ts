import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { NARRATION_WORDS_PER_MINUTE } from "../src/config/providers.ts";
import { buildScriptDraftRequest, type ScriptBrief } from "../src/scriptDraftPrompt.ts";

// script-brief-draft (JOS-285), group 1 — the writer's rules are one pure module, tested by what it says.

const BRIEF: ScriptBrief = {
  title: "Why retiring early can backfire",
  topic: "People who retire early and then run out of purpose",
  tones: ["calm-teacher"],
  toneNote: "",
  durationMinutes: 8,
  hook: "",
  language: "en",
};

const system = (brief: Partial<ScriptBrief> = {}) => buildScriptDraftRequest({ ...BRIEF, ...brief }).system;
const user = (brief: Partial<ScriptBrief> = {}) => buildScriptDraftRequest({ ...BRIEF, ...brief }).user;

describe("The rules the writer reads", () => {
  it.each([
    ["a hook in the first lines", /hook/i],
    ["no greeting", /greeting/i],
    ["an open loop about every 45 seconds", /open loop[^.]*45 seconds/i],
    ["a named, relatable fictional person and story", /named[^.]*fictional/i],
    ["plain spoken prose", /spoken/i],
    ["no markdown", /markdown/i],
    ["no stage directions", /stage directions/i],
    ["no invented statistics, studies, quotes or news", /invent[^.]*statistics[^.]*studies[^.]*quotes[^.]*news/i],
    ["no claims about real named people", /real[^.]*people/i],
    ["only the script as the answer", /only the script/i],
  ])("asks for %s", (_name, pattern) => {
    expect(system()).toMatch(pattern);
  });
});

describe("The brief in the user message", () => {
  it("carries the title and the topic", () => {
    expect(user()).toContain(BRIEF.title);
    expect(user()).toContain(BRIEF.topic);
  });

  it("uses the user's hook as the opening idea when given", () => {
    const hook = "What if retiring early cost you the thing you retired for?";
    expect(user({ hook })).toContain(hook);
  });

  it("asks for a hook the writer invents, with no hook text, when none is given", () => {
    const text = user({ hook: "" });
    expect(text).toMatch(/invent a hook/i);
    expect(text).not.toMatch(/opening idea/i);
  });

  it.each([[2, 300], [8, 1200], [20, 3000]])("asks for about %i minutes x rate words (%i)", (minutes, words) => {
    expect(user({ durationMinutes: minutes })).toContain(`${words} words`);
  });

  it("names the language of the brief", () => {
    expect(user({ language: "es" })).toContain("es");
  });

  it("shows the label of one tone without a blend instruction", () => {
    expect(user({ tones: ["urgent-direct"] })).toContain("urgent and direct");
    expect(user({ tones: ["urgent-direct"] })).not.toMatch(/blend/i);
  });

  it("shows the labels of two and three tones and asks to blend them into one voice", () => {
    const two = user({ tones: ["calm-teacher", "humorous"] });
    expect(two).toContain("calm teacher");
    expect(two).toContain("humorous");
    expect(two).toMatch(/blend[^.]*one[^.]*voice/i);
    expect(user({ tones: ["calm-teacher", "humorous", "storyteller"] })).toContain("storyteller");
  });

  it("carries the tone note only when given", () => {
    expect(user({ toneNote: "dry wit, like a retired economist" })).toContain("dry wit, like a retired economist");
    expect(user({ toneNote: "" })).not.toMatch(/note/i);
  });
});

describe("The narration rate", () => {
  it("is the one the frontend's word count uses", () => {
    const frontend = readFileSync(new URL("../../frontend/src/scriptEstimate.ts", import.meta.url), "utf8");
    expect(frontend).toContain(`NARRATION_WORDS_PER_MINUTE = ${NARRATION_WORDS_PER_MINUTE};`);
  });
});
