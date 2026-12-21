import { describe, expect, it } from "vitest";
import { createAnthropicVisualInstructionGenerator } from "../src/anthropicVisualInstructions.ts";

// anthropic-reasoning-provider (JOS-286), group 3 — one streamed request, the same output as the OpenAI generator, failures
// classified the same way, and neither a body nor the key in any reason.

const KEY = "sk-ant-test-secret-value";
const FRAGMENTS = ["A harbor at dusk.", "Boats return with the tide."];
const ANSWER = { characters: [{ name: "Warry", description: "As in the reference image.", main: true }], scenes: [{ image: "A quiet harbor", video: "A slow pan" }, { image: "Boats on water", video: "Gentle drift" }] };

type Recorded = { url: string; init: RequestInit };

const sse = (events: unknown[]): string => events.map((event) => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
const textStream = (text: string, stopReason = "end_turn", chunk = 17): string => {
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += chunk) pieces.push(text.slice(i, i + chunk));
  return sse([
    { type: "message_start", message: { id: "msg_1", role: "assistant", content: [] } },
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "ignored" } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "ping" },
    ...pieces.map((piece) => ({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: piece } })),
    { type: "content_block_stop", index: 1 },
    { type: "message_delta", delta: { stop_reason: stopReason }, usage: { output_tokens: 10 } },
    { type: "message_stop" },
  ]);
};
const streamResponse = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/event-stream" } });
const okStream = (answer: unknown = ANSWER) => streamResponse(textStream(JSON.stringify(answer)));

function respondingWith(response: () => Response | Promise<Response>) {
  const requests: Recorded[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init ?? {} });
    return response();
  }) as typeof fetch;
  return { fetchFn, requests };
}

const generator = (fetchFn: typeof fetch, loadKey: () => string = () => KEY, extra: { timeoutMs?: number } = {}) =>
  createAnthropicVisualInstructionGenerator({ fetchFn, loadKey, parameters: { model: "claude-sonnet-5-5" }, ...extra });
const bodyOf = (recorded: Recorded) => JSON.parse(String(recorded.init.body)) as Record<string, any>;

describe("The request", () => {
  it("goes once to the vendor's host with the key, the version, the model and a stream", async () => {
    const { fetchFn, requests } = respondingWith(() => okStream());
    await generator(fetchFn).generate(FRAGMENTS, "en");

    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe("https://api.anthropic.com/v1/messages");
    const headers = new Headers(requests[0]!.init.headers);
    expect(headers.get("x-api-key")).toBe(KEY);
    expect(headers.get("anthropic-version")).toBe("2026-10-21");
    const body = bodyOf(requests[0]!);
    expect(body).toMatchObject({ model: "claude-sonnet-5-5", stream: true });
    expect(body.max_tokens).toBeGreaterThanOrEqual(32000);
  });

  it("asks for the answer's JSON schema and high effort, and sends none of the rejected parameters", async () => {
    const { fetchFn, requests } = respondingWith(() => okStream());
    await generator(fetchFn).generate(FRAGMENTS, "en");

    const body = bodyOf(requests[0]!);
    expect(body.output_config.effort).toBe("high");
    expect(body.output_config.format.type).toBe("json_schema");
    const schema = body.output_config.format.schema;
    expect(schema.required).toEqual(["characters", "scenes"]);
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.scenes.items.required).toEqual(["image", "video"]);
    for (const rejected of ["temperature", "top_p", "top_k", "thinking", "tool_choice"]) expect(body).not.toHaveProperty(rejected);
    expect(body.messages.at(-1).role).toBe("user");
  });

  it("carries the rules in `system` and the numbered scenes in the user message", async () => {
    const { fetchFn, requests } = respondingWith(() => okStream());
    await generator(fetchFn).generate(FRAGMENTS, "en");

    const body = bodyOf(requests[0]!);
    expect(body.system.map((block: { type: string }) => block.type)).toEqual(["text"]);
    expect(body.system[0].text).toContain("visual instructions");
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].content).toHaveLength(1);
    expect(JSON.parse(body.messages[0].content[0].text)).toEqual({
      language: "en",
      scenes: [{ index: 1, text: FRAGMENTS[0] }, { index: 2, text: FRAGMENTS[1] }],
    });
  });

  it("puts the creative direction first and the closing reminder last, only with a direction", async () => {
    const { fetchFn, requests } = respondingWith(() => okStream());
    await generator(fetchFn).generate(FRAGMENTS, "en", "Wealthy Warry hosts every video.");

    const body = bodyOf(requests[0]!);
    expect(body.system).toHaveLength(2);
    expect(body.system[0].text).toContain("Wealthy Warry hosts every video.");
    expect(body.system[1].text).toContain("these rules win");
    const blocks = body.messages[0].content;
    expect(blocks).toHaveLength(2);
    expect(blocks[1].text).toMatch(/Before you answer: the main character/);
  });
});

describe("The answer", () => {
  it("is the pairs and the cast, whatever the size of the stream's chunks", async () => {
    for (const chunk of [1, 7, 4096]) {
      const { fetchFn } = respondingWith(() => streamResponse(textStream(JSON.stringify(ANSWER), "end_turn", chunk)));
      const result = await generator(fetchFn).generate(FRAGMENTS, "en");
      expect(result).toEqual({ kind: "success", pairs: ANSWER.scenes, cast: ANSWER.characters });
    }
  });

  it("is invalid output with both counts when the pairs differ from the fragments", async () => {
    const { fetchFn } = respondingWith(() => okStream({ characters: [], scenes: [ANSWER.scenes[0]] }));
    const result = await generator(fetchFn).generate(FRAGMENTS, "en");
    expect(result).toMatchObject({ kind: "invalid_output" });
    expect(JSON.stringify(result)).toContain("1 instruction pairs for 2 scenes");
  });

  it.each([
    ["not JSON", textStream("this is not json")],
    ["JSON without scenes", textStream(JSON.stringify({ characters: [] }))],
    ["an empty instruction", textStream(JSON.stringify({ characters: [], scenes: [{ image: " ", video: "x" }, { image: "y", video: "z" }] }))],
  ])("is invalid output for %s", async (_name, body) => {
    const { fetchFn } = respondingWith(() => streamResponse(body));
    expect((await generator(fetchFn).generate(FRAGMENTS, "en")).kind).toBe("invalid_output");
  });

  it("is invalid output saying the answer was cut off when the token limit ended it", async () => {
    const { fetchFn } = respondingWith(() => streamResponse(textStream(JSON.stringify(ANSWER).slice(0, 40), "max_tokens")));
    const result = await generator(fetchFn).generate(FRAGMENTS, "en");
    expect(result).toMatchObject({ kind: "invalid_output" });
    expect(JSON.stringify(result)).toContain("cut off");
  });

  it("is not retryable when the provider declined", async () => {
    const { fetchFn } = respondingWith(() => streamResponse(textStream("", "refusal")));
    const result = await generator(fetchFn).generate(FRAGMENTS, "en");
    expect(result).toMatchObject({ kind: "failed_not_retryable" });
    expect(JSON.stringify(result)).toContain("declined");
  });
});

describe("Failures", () => {
  it.each([
    [400, "failed_not_retryable"], [401, "failed_not_retryable"], [404, "failed_not_retryable"],
    [408, "failed_transient"], [429, "failed_transient"], [500, "failed_transient"], [529, "failed_transient"],
  ])("HTTP %i is %s, with the status and no body or key", async (status, kind) => {
    const { fetchFn, requests } = respondingWith(() => new Response(JSON.stringify({ error: { message: `secret detail ${KEY}` } }), { status }));
    const result = await generator(fetchFn).generate(FRAGMENTS, "en");

    expect(result.kind).toBe(kind);
    const text = JSON.stringify(result);
    expect(text).toContain(`HTTP ${status}`);
    expect(text).not.toContain("secret detail");
    expect(text).not.toContain(KEY);
    expect(requests).toHaveLength(1);
  });

  it("is transient when the provider cannot be reached, without the key", async () => {
    const fetchFn = (async () => { throw new TypeError(`fetch failed ${KEY}`); }) as typeof fetch;
    const result = await generator(fetchFn).generate(FRAGMENTS, "en");
    expect(result.kind).toBe("failed_transient");
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it("is transient and names the time limit when it passes", async () => {
    const fetchFn = (async () => { throw new DOMException("timed out", "TimeoutError"); }) as typeof fetch;
    const result = await generator(fetchFn, () => KEY, { timeoutMs: 5000 }).generate(FRAGMENTS, "en");
    expect(result).toMatchObject({ kind: "failed_transient" });
    expect(JSON.stringify(result)).toContain("5 s time limit");
  });

  it("is transient, naming only its type, for an error event inside the stream", async () => {
    const body = sse([
      { type: "message_start", message: { id: "m", role: "assistant", content: [] } },
      { type: "error", error: { type: "overloaded_error", message: `raw detail ${KEY}` } },
    ]);
    const { fetchFn } = respondingWith(() => streamResponse(body));
    const result = await generator(fetchFn).generate(FRAGMENTS, "en");

    expect(result.kind).toBe("failed_transient");
    expect(JSON.stringify(result)).toContain("overloaded_error");
    expect(JSON.stringify(result)).not.toContain("raw detail");
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it("is transient when the stream ends before message_stop", async () => {
    const cut = textStream(JSON.stringify(ANSWER)).replace(/event: message_stop[\s\S]*$/, "");
    const { fetchFn } = respondingWith(() => streamResponse(cut));
    expect((await generator(fetchFn).generate(FRAGMENTS, "en")).kind).toBe("failed_transient");
  });

  it("is not retryable and names the credential when there is no key, without calling the provider", async () => {
    const { fetchFn, requests } = respondingWith(() => okStream());
    const result = await generator(fetchFn, () => { throw new Error("missing API key for the reasoning role (ANTHROPIC_KEY)"); }).generate(FRAGMENTS, "en");

    expect(result).toMatchObject({ kind: "failed_not_retryable" });
    expect(JSON.stringify(result)).toContain("ANTHROPIC_KEY");
    expect(requests).toHaveLength(0);
  });
});
