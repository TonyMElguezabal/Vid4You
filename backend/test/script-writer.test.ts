import { describe, expect, it } from "vitest";
import { SCRIPT_WRITER, SCRIPT_WRITER_MAX_TIME_SECONDS } from "../src/config/providers.ts";
import { createAnthropicScriptWriter } from "../src/scriptWriter.ts";
import type { ScriptBrief } from "../src/scriptDraftPrompt.ts";

// script-brief-draft (JOS-285), group 2 — the adapter sends one request, turns the answer into a draft or a plain failure,
// and never lets a raw body or the key reach a reason.

const KEY_VALUE = "sk-ant-test-secret-value";
const BRIEF: ScriptBrief = {
  title: "Why retiring early can backfire",
  topic: "People who lose purpose after retiring",
  tones: ["calm-teacher", "humorous"],
  toneNote: "",
  durationMinutes: 8,
  hook: "",
  language: "en",
};

function respondingWith(response: Response | (() => Response | Promise<Response>)) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init: init ?? {} });
    return typeof response === "function" ? response() : response;
  }) as typeof fetch;
  return { fetchFn, requests };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const answer = (text: string) => json({ stop_reason: "end_turn", content: [{ type: "text", text }] });

function writer(fetchFn: typeof fetch, loadKey: () => string = () => KEY_VALUE) {
  return createAnthropicScriptWriter({ fetchFn, loadKey });
}

describe("The request", () => {
  it("goes to the vendor's host with the key, the version, the model, the rules and the brief", async () => {
    const { fetchFn, requests } = respondingWith(answer("A draft."));
    await writer(fetchFn).write(BRIEF);

    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe("https://api.anthropic.com/v1/messages");
    const headers = new Headers(requests[0]!.init.headers);
    expect(headers.get("x-api-key")).toBe(KEY_VALUE);
    expect(headers.get("anthropic-version")).toBe("2026-10-21");
    const body = JSON.parse(String(requests[0]!.init.body));
    expect(body.model).toBe(SCRIPT_WRITER.model);
    expect(body.system).toMatch(/hook/i);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe("user");
    expect(body.messages[0].content).toContain(BRIEF.title);
    expect(body.max_tokens).toBeGreaterThanOrEqual(8000);
  });

  it("sends none of the parameters this model rejects", async () => {
    const { fetchFn, requests } = respondingWith(answer("A draft."));
    await writer(fetchFn).write(BRIEF);

    const body = JSON.parse(String(requests[0]!.init.body));
    for (const rejected of ["temperature", "top_p", "top_k", "thinking", "tool_choice"]) {
      expect(body).not.toHaveProperty(rejected);
    }
  });
});

describe("The answer", () => {
  it("is the text blocks joined, trimmed", async () => {
    const { fetchFn } = respondingWith(
      json({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: "  First. " }, { type: "text", text: "Second.\n" }] }),
    );

    expect(await writer(fetchFn).write(BRIEF)).toEqual({ kind: "draft", text: "First. Second." });
  });

  it.each([
    ["no text", json({ stop_reason: "end_turn", content: [] })],
    ["a refusal", json({ stop_reason: "refusal", content: [] })],
    ["an unreadable body", new Response("not json", { status: 200 })],
  ])("is a failure for %s", async (_name, response) => {
    const { fetchFn } = respondingWith(response);
    const result = await writer(fetchFn).write(BRIEF);
    expect(result.kind).toBe("failed");
  });
});

describe("Failures", () => {
  it.each([400, 401, 429, 500, 529])("HTTP %i is a failure without the provider's body", async (status) => {
    const { fetchFn } = respondingWith(json({ error: { message: `secret detail ${KEY_VALUE}` } }, status));
    const result = await writer(fetchFn).write(BRIEF);

    expect(result.kind).toBe("failed");
    expect(JSON.stringify(result)).toContain(String(status));
    expect(JSON.stringify(result)).not.toContain("secret detail");
    expect(JSON.stringify(result)).not.toContain(KEY_VALUE);
  });

  it("is a failure when the provider cannot be reached", async () => {
    const fetchFn = (async () => { throw new TypeError(`fetch failed for ${KEY_VALUE}`); }) as typeof fetch;
    const result = await writer(fetchFn).write(BRIEF);

    expect(result.kind).toBe("failed");
    expect(JSON.stringify(result)).not.toContain(KEY_VALUE);
  });

  it("names the time limit when the request times out", async () => {
    const fetchFn = (async () => { throw new DOMException("timed out", "TimeoutError"); }) as typeof fetch;
    const result = await writer(fetchFn).write(BRIEF);

    expect(result).toMatchObject({ kind: "failed" });
    expect(JSON.stringify(result)).toContain(`${SCRIPT_WRITER_MAX_TIME_SECONDS} s`);
  });

  it("does not retry", async () => {
    const { fetchFn, requests } = respondingWith(json({}, 529));
    await writer(fetchFn).write(BRIEF);
    expect(requests).toHaveLength(1);
  });
});

describe("The key", () => {
  it("a missing key is reported by name, without calling the provider", async () => {
    const { fetchFn, requests } = respondingWith(answer("never"));
    const result = await writer(fetchFn, () => { throw new Error("missing credential 'ANTHROPIC_KEY'"); }).write(BRIEF);

    expect(result).toEqual({ kind: "no-key", credential: SCRIPT_WRITER.credential });
    expect(requests).toHaveLength(0);
  });
});
