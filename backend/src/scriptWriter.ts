import { z } from "zod";
import { loadCredential } from "./config/credentials.ts";
import { SCRIPT_WRITER, SCRIPT_WRITER_MAX_TIME_SECONDS } from "./config/providers.ts";
import { buildScriptDraftRequest, type ScriptBrief } from "./scriptDraftPrompt.ts";

// script-brief-draft (JOS-285), design Decisions 1-4 and 13 — a standalone writer, like the script moderator: one
// request, no SDK and no retry (pressing the button again is the retry). A failure never carries the provider's
// body or the key.

export type ScriptDraftResult =
  | { kind: "draft"; text: string }
  | { kind: "no-key"; credential: string }
  | { kind: "failed"; reason: string };

/** The port `POST /script-drafts` depends on; tests install a stub, production the Anthropic adapter. */
export interface ScriptWriter {
  write(brief: ScriptBrief): Promise<ScriptDraftResult>;
}

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2026-10-21";
/** A 20-minute script is about 5,500 tokens; the rest is room for thinking. */
const MAX_TOKENS = 16000;

const answerSchema = z.object({
  stop_reason: z.string().nullable().optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

export function createAnthropicScriptWriter(
  options: { fetchFn?: typeof fetch; loadKey?: () => string; timeoutMs?: number } = {},
): ScriptWriter {
  const fetchFn = options.fetchFn ?? fetch;
  const loadKey = options.loadKey ?? (() => loadCredential(SCRIPT_WRITER.credential));
  const timeoutMs = options.timeoutMs ?? SCRIPT_WRITER_MAX_TIME_SECONDS * 1000;

  return {
    async write(brief) {
      let apiKey: string;
      try {
        apiKey = loadKey();
      } catch {
        return { kind: "no-key", credential: SCRIPT_WRITER.credential };
      }

      const { system, user } = buildScriptDraftRequest(brief);
      let response: Response;
      try {
        response = await fetchFn(ANTHROPIC_MESSAGES_URL, {
          method: "POST",
          headers: { "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json" },
          body: JSON.stringify({
            model: SCRIPT_WRITER.model,
            max_tokens: MAX_TOKENS,
            system,
            messages: [{ role: "user", content: user }],
            output_config: { effort: "medium" },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        return {
          kind: "failed",
          reason: timedOut
            ? `the script writer did not answer within the ${Math.round(timeoutMs / 1000)} s time limit`
            : "the script writer could not be reached",
        };
      }

      if (!response.ok) return { kind: "failed", reason: `the script writer answered HTTP ${response.status}` };

      const parsed = answerSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) return { kind: "failed", reason: "the script writer's response was not understood" };
      if (parsed.data.stop_reason === "refusal") return { kind: "failed", reason: "the script writer declined this brief" };

      const text = parsed.data.content
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("")
        .trim();
      if (!text) return { kind: "failed", reason: "the script writer returned no text" };
      return { kind: "draft", text };
    },
  };
}

let writer: ScriptWriter = createAnthropicScriptWriter();

export function getScriptWriter(): ScriptWriter {
  return writer;
}

export function setScriptWriter(next: ScriptWriter): void {
  writer = next;
}

export function resetScriptWriter(): void {
  writer = createAnthropicScriptWriter();
}
