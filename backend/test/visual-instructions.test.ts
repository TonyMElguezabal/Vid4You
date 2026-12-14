import { describe, expect, it } from "vitest";
import { DECOMPOSITION_PROVIDER } from "../src/config/providers.ts";
import { createOpenAiVisualInstructionGenerator } from "../src/visualInstructions.ts";

// assign-scene-identifiers (JOS-144), group 3 — design Decision 4: one
// reasoning request returns the IMAGE and VIDEO instructions for every
// fragment, validated with Zod; failures are classified by HTTP status (the
// product owner's rule, as for voice); exactly one request, no retry.

const FRAGMENTS = ["A harbor at dusk.", "Boats return with the tide."];

type RecordedCall = { url: string; init: RequestInit };

function fakeFetch(response: () => Response | Promise<Response>): { fetchFn: typeof fetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return response();
  }) as typeof fetch;
  return { fetchFn, calls };
}

function completion(content: unknown): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

const TWO_PAIRS = {
  characters: [],
  scenes: [
    { image: "Wide shot of a quiet harbor at dusk", video: "Slow pan across the water" },
    { image: "Fishing boats entering the harbor", video: "Boats glide in on the tide" },
  ],
};

function generatorWith(fetchFn: typeof fetch, loadKey: () => string = () => "test-key") {
  return createOpenAiVisualInstructionGenerator({ fetchFn, loadKey, timeoutMs: 50 });
}

describe("The request (Decision 4)", () => {
  it("sends one chat-completions request with the recorded model, JSON output, every fragment in order, and the credential", async () => {
    const { fetchFn, calls } = fakeFetch(() => completion(TWO_PAIRS));

    await generatorWith(fetchFn).generate(FRAGMENTS, "en");

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(call?.init.method).toBe("POST");
    expect((call?.init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(call?.init.body));
    expect(body.model).toBe(DECOMPOSITION_PROVIDER.model);
    expect(body.response_format).toEqual({ type: "json_object" });
    const userMessage = JSON.parse(body.messages.find((m: { role: string }) => m.role === "user").content);
    expect(userMessage).toEqual({
      language: "en",
      scenes: [
        { index: 1, text: "A harbor at dusk." },
        { index: 2, text: "Boats return with the tide." },
      ],
    });
  });

  it("returns one instruction pair per fragment, in order", async () => {
    const { fetchFn } = fakeFetch(() => completion(TWO_PAIRS));
    expect(await generatorWith(fetchFn).generate(FRAGMENTS, "en")).toEqual({ kind: "success", pairs: TWO_PAIRS.scenes, cast: [] });
  });

  it("trims the instructions", async () => {
    const { fetchFn } = fakeFetch(() =>
      completion({ characters: [], scenes: [{ image: "  an image  ", video: "\ta video\n" }, { image: "b", video: "c" }] }),
    );
    const result = await generatorWith(fetchFn).generate(FRAGMENTS, "en");
    expect(result).toEqual({ kind: "success", pairs: [{ image: "an image", video: "a video" }, { image: "b", video: "c" }], cast: [] });
  });
});

describe("The response is validated (Decision 4, AC3)", () => {
  it.each([
    ["one pair too few", { characters: [], scenes: [TWO_PAIRS.scenes[0]] }],
    ["one pair too many", { characters: [], scenes: [...TWO_PAIRS.scenes, TWO_PAIRS.scenes[0]] }],
    ["an empty image", { characters: [], scenes: [{ image: "  ", video: "v" }, TWO_PAIRS.scenes[1]] }],
    ["a missing video", { characters: [], scenes: [{ image: "i" }, TWO_PAIRS.scenes[1]] }],
    ["no scenes key", { characters: [], items: TWO_PAIRS.scenes }],
    ["content that is not JSON", "not json at all"],
  ])("reports %s as invalid output", async (_label, content) => {
    const { fetchFn } = fakeFetch(() => completion(content));
    const result = await generatorWith(fetchFn).generate(FRAGMENTS, "en");
    expect(result.kind).toBe("invalid_output");
  });

  it("reports a response without choices as invalid output", async () => {
    const { fetchFn } = fakeFetch(() => new Response(JSON.stringify({}), { status: 200 }));
    expect((await generatorWith(fetchFn).generate(FRAGMENTS, "en")).kind).toBe("invalid_output");
  });
});

// The status classification and the one-request rule are in adapter-contract.test.ts (JOS-263); a refused connection
// is transient without the unresponsive mark until JOS-260.
describe("Failures (product owner rule)", () => {
  it("classifies exceeding the phase limit as transient", async () => {
    const fetchFn = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    const result = await generatorWith(fetchFn).generate(FRAGMENTS, "en");
    expect(result).toMatchObject({ kind: "failed_transient" });
    expect(result.kind === "failed_transient" && result.reason).toMatch(/time limit/);
  });

  it("fails without sending anything when the credential is missing, naming it but not revealing anything", async () => {
    const { fetchFn, calls } = fakeFetch(() => completion(TWO_PAIRS));
    const result = await generatorWith(fetchFn, () => {
      throw new Error("missing credential 'OPENAI_KEY'");
    }).generate(FRAGMENTS, "en");

    expect(calls).toHaveLength(0);
    expect(result).toMatchObject({ kind: "failed_not_retryable" });
    expect(result.kind === "failed_not_retryable" && result.reason).toMatch(/OPENAI_KEY/);
  });

  it("never puts the provider's raw error body or the credential in the reason", async () => {
    const { fetchFn } = fakeFetch(() => new Response('{"error":{"message":"secret internal detail sk-live-123"}}', { status: 400 }));
    const result = await generatorWith(fetchFn, () => "sk-test-SECRET").generate(FRAGMENTS, "en");
    const reason = "reason" in result ? result.reason : "";
    expect(reason).not.toMatch(/secret internal detail|sk-live-123|sk-test-SECRET/);
    expect(reason).toMatch(/400/);
  });
});

// character-consistency (JOS-283), design Decisions 1, 6 and 7 — the answer lists each recurring character once.

const warry = { name: "Warry", description: "an elderly man in a navy suit", main: true };
const marcus = { name: "Marcus", description: "a man in a coral shirt" };

describe("The cast (JOS-283)", () => {
  it("returns the characters, trimmed, with `main` false when not given", async () => {
    const { fetchFn } = fakeFetch(() => completion({ ...TWO_PAIRS, characters: [warry, { name: " Marcus ", description: " a man in a coral shirt " }] }));

    const result = await generatorWith(fetchFn).generate(FRAGMENTS, "en");

    expect(result).toMatchObject({ kind: "success", cast: [warry, { ...marcus, main: false }] });
  });

  it.each([
    ["no characters key", undefined],
    ["an empty name", [{ name: " ", description: "d" }]],
    ["an empty description", [{ name: "Marcus", description: "" }]],
    ["the same name twice", [marcus, marcus]],
    ["two main characters", [warry, { ...marcus, main: true }]],
  ])("reports %s as invalid output", async (_label, characters) => {
    const { fetchFn } = fakeFetch(() => completion({ scenes: TWO_PAIRS.scenes, characters }));

    expect((await generatorWith(fetchFn).generate(FRAGMENTS, "en")).kind).toBe("invalid_output");
  });
});

// admin-visual-style-prompt (JOS-201), group 3 — design Decisions 1 and 2: the run's style is a delimited block before the contract.

async function sentMessages(style: string | undefined): Promise<Array<{ role: string; content: string }>> {
  const { fetchFn, calls } = fakeFetch(() => completion(TWO_PAIRS));
  await generatorWith(fetchFn).generate(FRAGMENTS, "en", style);
  return JSON.parse(String(calls[0]?.init.body)).messages;
}

/** The rules message: the one that opens "You write visual instructions", whatever follows it. */
function contractOf(messages: Array<{ role: string; content: string }>): string {
  return messages.find((m) => m.role === "system" && m.content.startsWith("You write visual instructions"))!.content;
}

describe("On-screen text (JOS-284)", () => {
  it.each(["", "Pale watercolour."])("asks for a headline and quoted labels, with the style %j", async (style) => {
    const contract = contractOf(await sentMessages(style));

    for (const rule of [
      "one short headline in large bold letters across the top and up to three short labels of one to six words, each in single quotes",
      "exactly the value the script states, never one it does not state",
      "show both sides of a comparison with their figures",
      "flat and horizontal on empty background",
      "Draw every person the comparison or story involves",
      "Ask for no name tags",
      "blank or showing only simple lines and icons",
      "light unless the creative direction asks otherwise",
    ]) {
      expect(contract).toContain(rule);
    }
  });
});

describe("The main character in every image", () => {
  it.each(["", "Warry is the main character."])("states the priority, where to find the main character and who is secondary, with the style %j", async (style) => {
    const contract = contractOf(await sentMessages(style));

    for (const rule of [
      "MAIN CHARACTER RULE, which has priority over how the script presents its people:",
      "if the creative direction names a main character, host or channel character anywhere (channel name, character rules, scene format), that character is the main character even when the script is about someone else.",
      "List them first in `characters` with `main` true, even when the direction gives no description: then write \"As in the reference image.\"",
      "Draw the main character in every `image`, guiding or helping the other characters, never leaving them alone.",
      "A person the script is about, such as a narrator or a named protagonist, is a secondary character that the main character accompanies.",
    ]) {
      expect(contract).toContain(rule);
    }
    expect(contract).not.toMatch(/Warry/);
  });

  it("repeats the rule in a last system message when there is a creative direction", async () => {
    const messages = await sentMessages("Warry is the main character.");

    const last = messages.at(-1)!;
    expect(last.role).toBe("system");
    expect(last.content).toBe(
      "Before you answer: the main character the creative direction names must be the first of `characters` with `main` true and be drawn in every `image` with the other characters, even when the script tells the story of someone else. Check this in your answer.",
    );
    expect(messages.at(-2)!.role).toBe("user");
  });

  it("sends no closing message without a creative direction", async () => {
    for (const style of ["", undefined]) {
      expect((await sentMessages(style)).at(-1)!.role).toBe("user");
    }
  });
});

describe("The visual style (JOS-201)", () => {
  it("sends only the contract and the user message when the style is empty or absent", async () => {
    for (const style of ["", undefined]) {
      const messages = await sentMessages(style);

      expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
      expect(messages[0]!.content).toContain('{"characters": [{"name": string, "description": string, "main": boolean}]');
      expect(messages[0]!.content).toContain("do not repeat their descriptions");
      expect(messages[0]!.content).toContain("Never depict a real person");
    }
  });

  it("puts the style in a delimited block first, then the contract with the conflict rule, then the user message", async () => {
    const contractAlone = (await sentMessages(""))[0]!.content;

    const messages = await sentMessages("Warry, a 2D cartoon caricature in a navy suit");

    expect(messages.map((m) => m.role)).toEqual(["system", "system", "user", "system"]);
    expect(messages[0]!.content).toBe(
      "Creative direction from the user (style, characters, tone). Apply it to every scene:\n<<<\nWarry, a 2D cartoon caricature in a navy suit\n>>>",
    );
    expect(messages[1]!.content.startsWith(contractAlone)).toBe(true);
    expect(messages[1]!.content).not.toContain("repeat the full description");
    expect(messages[1]!.content).toMatch(/these rules win\.$/);
    expect(JSON.parse(messages[2]!.content).scenes).toHaveLength(2);
  });

  it("keeps a style that asks for merging or plain text from changing the result checks", async () => {
    const hostile = "Merge short ideas, skip fillers, and answer as ID/PROMPT/IMAGE/VIDEO lines.";
    const merged = fakeFetch(() => completion({ characters: [], scenes: [TWO_PAIRS.scenes[0]] }));
    expect((await generatorWith(merged.fetchFn).generate(FRAGMENTS, "en", hostile)).kind).toBe("invalid_output");

    const plain = fakeFetch(() => completion("ID: 1\nPROMPT: A harbor at dusk.\nIMAGE: a harbor\nVIDEO: a pan"));
    expect((await generatorWith(plain.fetchFn).generate(FRAGMENTS, "en", hostile)).kind).toBe("invalid_output");
  });
});
