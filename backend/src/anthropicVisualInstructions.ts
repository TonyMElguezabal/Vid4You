import { phaseTimeoutMs } from "./config/providers.ts";
import { stageApiKey } from "./keyStore.ts";
import {
  MAIN_CHARACTER_REMINDER,
  classifyHttpStatus,
  instructionsSchema,
  systemMessages,
  type VisualInstructionGenerator,
  type VisualInstructionResult,
} from "./visualInstructions.ts";

// anthropic-reasoning-provider (JOS-286), design Decisions 3-6 — the reasoning stage on Anthropic Claude. The same prompt and
// the same answer as the OpenAI generator, in one streamed request (a long script can need tens of thousands of output
// tokens). No SDK and no retry, as every adapter: retries belong to the retry policy. A reason never carries the provider's
// body or the key.

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2026-10-21";
/** Streaming has no HTTP timeout concern; this leaves room for the thinking and a very long script. */
const MAX_TOKENS = 64000;

const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    characters: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, description: { type: "string" }, main: { type: "boolean" } },
        required: ["name", "description", "main"],
        additionalProperties: false,
      },
    },
    scenes: {
      type: "array",
      items: { type: "object", properties: { image: { type: "string" }, video: { type: "string" } }, required: ["image", "video"], additionalProperties: false },
    },
  },
  required: ["characters", "scenes"],
  additionalProperties: false,
} as const;

interface StreamOutcome {
  text: string;
  stopReason: string | undefined;
  /** `error.type` of an in-stream error event. */
  errorType: string | undefined;
  stopped: boolean;
}

/** Reads the server-sent events, keeping the answer's text, the stop reason and an in-stream error (design Decision 5). */
async function readStream(body: ReadableStream<Uint8Array>): Promise<StreamOutcome> {
  const outcome: StreamOutcome = { text: "", stopReason: undefined, errorType: undefined, stopped: false };
  const decoder = new TextDecoder();
  let pending = "";

  function handle(frame: string): void {
    const data = frame.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("");
    if (data === "") return;
    let event: { type?: string; delta?: { type?: string; text?: string; stop_reason?: string }; error?: { type?: string } };
    try {
      event = JSON.parse(data) as typeof event;
    } catch {
      return;
    }
    if (event.type === "content_block_delta" && event.delta?.type === "text_delta") outcome.text += event.delta.text ?? "";
    else if (event.type === "message_delta" && event.delta?.stop_reason) outcome.stopReason = event.delta.stop_reason;
    else if (event.type === "message_stop") outcome.stopped = true;
    else if (event.type === "error") outcome.errorType = event.error?.type ?? "error";
  }

  for await (const chunk of body) {
    pending += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, "\n");
    let boundary = pending.indexOf("\n\n");
    while (boundary !== -1) {
      handle(pending.slice(0, boundary));
      pending = pending.slice(boundary + 2);
      boundary = pending.indexOf("\n\n");
    }
  }
  if (pending.trim() !== "") handle(pending);
  return outcome;
}

export function createAnthropicVisualInstructionGenerator(
  options: { fetchFn?: typeof fetch; loadKey?: () => string; timeoutMs?: number; parameters: { model: string } },
): VisualInstructionGenerator {
  const fetchFn = options.fetchFn ?? fetch;
  const loadKey = options.loadKey ?? (() => stageApiKey("reasoning"));
  const timeoutMs = options.timeoutMs ?? phaseTimeoutMs("decomposition");

  return {
    async generate(fragmentTexts, language, visualStylePrompt = ""): Promise<VisualInstructionResult> {
      let apiKey: string;
      try {
        apiKey = loadKey();
      } catch (err) {
        // The loader's message names the credential and never contains a value.
        return { kind: "failed_not_retryable", reason: err instanceof Error ? err.message : "missing API key for the reasoning role" };
      }

      const style = visualStylePrompt.trim();
      const content: Array<{ type: "text"; text: string }> = [
        { type: "text", text: JSON.stringify({ language, scenes: fragmentTexts.map((text, index) => ({ index: index + 1, text })) }) },
      ];
      // The reminder is a trailing block of the user turn: a `system` message there is not supported on every Claude model.
      if (style !== "") content.push({ type: "text", text: MAIN_CHARACTER_REMINDER });

      const timedOutReason = `the reasoning provider did not answer within the ${Math.round((timeoutMs ?? 0) / 1000)} s time limit`;
      const isTimeout = (err: unknown) => timeoutMs !== undefined && err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");

      let response: Response;
      try {
        response = await fetchFn(ANTHROPIC_MESSAGES_URL, {
          method: "POST",
          headers: { "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json" },
          body: JSON.stringify({
            model: options.parameters.model,
            max_tokens: MAX_TOKENS,
            stream: true,
            system: systemMessages(style).map((message) => ({ type: "text", text: message.content })),
            messages: [{ role: "user", content }],
            output_config: { effort: "high", format: { type: "json_schema", schema: ANSWER_SCHEMA } },
          }),
          signal: timeoutMs === undefined ? undefined : AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        return { kind: "failed_transient", reason: isTimeout(err) ? timedOutReason : "the reasoning provider could not be reached" };
      }

      if (!response.ok) {
        // The body is deliberately not read into the reason: it can carry raw provider detail.
        return { kind: classifyHttpStatus(response.status), reason: `the reasoning provider answered HTTP ${response.status}` };
      }
      if (!response.body) return { kind: "failed_transient", reason: "the reasoning provider's answer had no body" };

      let outcome: StreamOutcome;
      try {
        outcome = await readStream(response.body);
      } catch (err) {
        return { kind: "failed_transient", reason: isTimeout(err) ? timedOutReason : "the reasoning provider's answer was interrupted" };
      }
      if (outcome.errorType) return { kind: "failed_transient", reason: `the reasoning provider reported an error (${outcome.errorType})` };
      if (!outcome.stopped) return { kind: "failed_transient", reason: "the reasoning provider's answer ended early" };
      if (outcome.stopReason === "refusal") return { kind: "failed_not_retryable", reason: "the reasoning provider declined this request" };
      if (outcome.stopReason === "max_tokens") return { kind: "invalid_output", reason: "the reasoning provider's answer was cut off by the token limit" };

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(outcome.text);
      } catch {
        return { kind: "invalid_output", reason: "the reasoning provider's instructions were not valid JSON" };
      }
      const instructions = instructionsSchema.safeParse(parsedJson);
      if (!instructions.success) return { kind: "invalid_output", reason: "the reasoning provider's instructions were missing or empty" };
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
