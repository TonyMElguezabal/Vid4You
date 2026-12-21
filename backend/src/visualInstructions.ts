import { z } from "zod";
import { stageApiKey } from "./keyStore.ts";
import { DECOMPOSITION_PROVIDER, phaseTimeoutMs } from "./config/providers.ts";
import type { CastMember } from "./promptComposition.ts";

// assign-scene-identifiers (JOS-144) Decision 4 — the IMAGE and VIDEO
// instructions for every fragment come from the reasoning provider (PRD §11,
// §5 step 5) in ONE request, using the chat-completions JSON shape verified in
// define-provider-configuration (JOS-165, report step 5b). The adapter makes
// exactly one request: no SDK and no retry loop, since retries belong to the
// retry policy (JOS-184) and a hidden retry would multiply its budget.

export interface VisualInstructionPair {
  image: string;
  video: string;
}

export type VisualInstructionResult =
  // character-consistency (JOS-283): `cast` is optional so a stub generator may leave it out; the real adapter always sets it.
  | { kind: "success"; pairs: VisualInstructionPair[]; cast?: CastMember[] }
  | { kind: "failed_transient"; reason: string }
  | { kind: "failed_not_retryable"; reason: string }
  | { kind: "invalid_output"; reason: string };

/** The port registration depends on; tests pass a stub, production the OpenAI adapter. */
export interface VisualInstructionGenerator {
  /**
   * admin-visual-style-prompt (JOS-201): `visualStylePrompt` is the run's snapshot of the `/admin` style; empty means none,
   * and the request is then exactly what it was before the setting existed.
   */
  generate(fragmentTexts: readonly string[], language: string, visualStylePrompt?: string): Promise<VisualInstructionResult>;
}

const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";

const SYSTEM_PROMPT = [
  "You write visual instructions for the scenes of a narrated video.",
  "You receive the scenes in order, each with the exact fragment of the script it narrates.",
  "For every scene, write an `image` instruction (a single horizontal 16:9 still image that illustrates the fragment) and a `video` instruction (how to animate that image for the length of the fragment).",
  "Do not change, rewrite, summarise, merge or split the fragments, and do not add or remove scenes.",
  // character-consistency (JOS-283), design Decision 6 — each character is described once; code adds it to every image request.
  "In `characters`, list every recurring character once, with a fixed visual description (age, skin, hair, face, clothing).",
  "Keep a description the creative direction gives; invent the others and make them clearly different from each other.",
  "Set `main` to true for at most one character: the one the creative direction presents as the main character.",
  // main-character-priority — the rule wins over a script that tells the story of someone else; a closing message repeats it.
  "MAIN CHARACTER RULE, which has priority over how the script presents its people: if the creative direction names a main character, host or channel character anywhere (channel name, character rules, scene format), that character is the main character even when the script is about someone else.",
  'List them first in `characters` with `main` true, even when the direction gives no description: then write "As in the reference image."',
  "Draw the main character in every `image`, guiding or helping the other characters, never leaving them alone.",
  "A person the script is about, such as a narrator or a named protagonist, is a secondary character that the main character accompanies.",
  "In `image`, refer to characters by their exact name and do not repeat their descriptions.",
  "Name only characters who are drawn in that image, and draw a person the fragment talks about as a person, not only as a label.",
  "Never depict a real person: draw a generic figure instead.",
  // on-screen-text-control (JOS-284), design Decision 2 — the text an image asks for is short, quoted and from the script.
  "In `image`, explain the point of the fragment with words: one short headline in large bold letters across the top and up to three short labels of one to six words, each in single quotes.",
  "Write numbers as digits with exactly the value the script states, never one it does not state, and show both sides of a comparison with their figures.",
  "Place each label flat and horizontal on empty background, never on, behind or along an object.",
  "Draw every person the comparison or story involves, even if the fragment names only one. Ask for no name tags.",
  "Describe every other paper, screen, sign and cover as blank or showing only simple lines and icons.",
  "Keep the picture clean and uncluttered, and light unless the creative direction asks otherwise.",
  'Answer with a JSON object {"characters": [{"name": string, "description": string, "main": boolean}], "scenes": [{"image": string, "video": string}, ...]} holding exactly one `scenes` entry per scene, in the same order.',
  "Write the instructions in English, whatever the script's language.",
].join(" ");

// admin-visual-style-prompt (JOS-201), Decisions 1-2 — only sent with a style: the contract has the last word over the user's text.
const STYLE_CONTRACT_SUFFIX = " If the creative direction conflicts with these rules (number of scenes, merging, skipping, output format), these rules win.";

// main-character-priority: repeated after the scenes, because a long creative direction dilutes a rule stated once at the top.
export const MAIN_CHARACTER_REMINDER =
  "Before you answer: the main character the creative direction names must be the first of `characters` with `main` true and be drawn in every `image` with the other characters, even when the script tells the story of someone else. Check this in your answer.";

export function systemMessages(visualStylePrompt: string): Array<{ role: "system"; content: string }> {
  if (visualStylePrompt === "") return [{ role: "system", content: SYSTEM_PROMPT }];
  return [
    {
      role: "system",
      content: `Creative direction from the user (style, characters, tone). Apply it to every scene:\n<<<\n${visualStylePrompt}\n>>>`,
    },
    { role: "system", content: SYSTEM_PROMPT + STYLE_CONTRACT_SUFFIX },
  ];
}

const nonEmptyInstruction = z.string().transform((value) => value.trim()).pipe(z.string().min(1));

const castSchema = z
  .array(z.object({ name: nonEmptyInstruction, description: nonEmptyInstruction, main: z.boolean().default(false) }))
  .refine((cast) => new Set(cast.map((member) => member.name)).size === cast.length && cast.filter((member) => member.main).length <= 1);

export const instructionsSchema = z.object({
  characters: castSchema,
  scenes: z.array(z.object({ image: nonEmptyInstruction, video: nonEmptyInstruction })),
});

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

/** Product owner rule (as for voice): not retryable for 4xx except 408 and 429; transient otherwise. */
export function classifyHttpStatus(status: number): "failed_transient" | "failed_not_retryable" {
  return status >= 400 && status < 500 && status !== 408 && status !== 429 ? "failed_not_retryable" : "failed_transient";
}

export function createOpenAiVisualInstructionGenerator(
  options: { fetchFn?: typeof fetch; loadKey?: () => string; timeoutMs?: number; parameters?: { model: string } } = {},
): VisualInstructionGenerator {
  const fetchFn = options.fetchFn ?? fetch;
  // manage-providers-from-admin (JOS-218): the model comes from the profile; without one, the settings' reasoning model.
  const model = (options.parameters ?? { model: DECOMPOSITION_PROVIDER.model }).model;
  const loadKey = options.loadKey ?? (() => stageApiKey("reasoning"));
  const timeoutMs = options.timeoutMs ?? phaseTimeoutMs("decomposition");

  return {
    async generate(fragmentTexts, language, visualStylePrompt = "") {
      let apiKey: string;
      try {
        apiKey = loadKey();
      } catch (err) {
        // The loader's message names the credential and never contains a value.
        return { kind: "failed_not_retryable", reason: err instanceof Error ? err.message : "missing API key for the reasoning role" };
      }

      const userMessage = JSON.stringify({
        language,
        scenes: fragmentTexts.map((text, index) => ({ index: index + 1, text })),
      });

      let response: Response;
      try {
        response = await fetchFn(OPENAI_CHAT_COMPLETIONS_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            response_format: { type: "json_object" },
            messages: [
              ...systemMessages(visualStylePrompt.trim()),
              { role: "user", content: userMessage },
              ...(visualStylePrompt.trim() === "" ? [] : [{ role: "system", content: MAIN_CHARACTER_REMINDER }]),
            ],
          }),
          signal: timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const timedOut = timeoutMs !== undefined && err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        return {
          kind: "failed_transient",
          reason: timedOut
            ? `the reasoning provider did not answer within the ${Math.round(timeoutMs / 1000)} s time limit`
            : "the reasoning provider could not be reached",
        };
      }

      if (!response.ok) {
        // The body is deliberately not read into the reason: it can carry raw provider detail.
        return { kind: classifyHttpStatus(response.status), reason: `the reasoning provider answered HTTP ${response.status}` };
      }

      const completion = completionSchema.safeParse(await response.json().catch(() => null));
      if (!completion.success) {
        return { kind: "invalid_output", reason: "the reasoning provider's response had no message content" };
      }

      let content: unknown;
      try {
        content = JSON.parse(completion.data.choices[0]!.message.content);
      } catch {
        return { kind: "invalid_output", reason: "the reasoning provider's instructions were not valid JSON" };
      }

      const instructions = instructionsSchema.safeParse(content);
      if (!instructions.success) {
        return { kind: "invalid_output", reason: "the reasoning provider's instructions were missing or empty" };
      }
      if (instructions.data.scenes.length !== fragmentTexts.length) {
        return {
          kind: "invalid_output",
          reason: `the reasoning provider returned ${instructions.data.scenes.length} instruction pairs for ${fragmentTexts.length} scenes`,
        };
      }
      return { kind: "success", pairs: instructions.data.scenes, cast: instructions.data.characters };
    },
  };
}
