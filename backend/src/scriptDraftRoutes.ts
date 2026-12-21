import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  NARRATION_WORDS_PER_MINUTE,
  SCRIPT_DRAFT_MAX_MINUTES,
  SCRIPT_DRAFT_MAX_TONES,
  SCRIPT_DRAFT_MIN_MINUTES,
  SCRIPT_DRAFT_TONES,
  SUPPORTED_LANGUAGE_CODES,
} from "./config/providers.ts";
import { getScriptWriter } from "./scriptWriter.ts";

// script-brief-draft (JOS-285) — a brief in, a draft script out. Nothing is stored and no session is created.

const toneIds = SCRIPT_DRAFT_TONES.map((tone) => tone.id) as [string, ...string[]];

const briefSchema = z.object({
  title: z.string().trim().min(1).max(200),
  topic: z.string().trim().min(1).max(1000),
  tones: z.array(z.enum(toneIds)).min(1).max(SCRIPT_DRAFT_MAX_TONES).refine((tones) => new Set(tones).size === tones.length),
  toneNote: z.string().trim().max(300).default(""),
  durationMinutes: z.number().int().min(SCRIPT_DRAFT_MIN_MINUTES).max(SCRIPT_DRAFT_MAX_MINUTES),
  hook: z.string().trim().max(1000).default(""),
  language: z.enum(SUPPORTED_LANGUAGE_CODES as readonly [string, ...string[]]),
});

const draftResponseSchema = z.object({
  draft: z.string(),
  words: z.number().int(),
  estimatedSeconds: z.number().int().describe("Narrated seconds at the app's one rate, 150 words per minute."),
});
const refusalSchema = z.object({ ok: z.literal(false), reason: z.string() });
const invalidBriefSchema = refusalSchema.extend({ field: z.string().describe("The brief field that was refused.") });
const optionsResponseSchema = z.object({
  tones: z.array(z.object({ id: z.string(), label: z.string() })),
  minMinutes: z.number().int(),
  maxMinutes: z.number().int(),
  maxTones: z.number().int(),
});

// eslint-disable-next-line @typescript-eslint/require-await -- a Fastify plugin must be async
export const scriptDraftRoutes: FastifyPluginAsync = async (app) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  // eslint-disable-next-line @typescript-eslint/require-await -- a Fastify handler is async by contract
  typed.get("/script-drafts/options", { schema: { response: { 200: optionsResponseSchema } } }, async () => ({
    tones: SCRIPT_DRAFT_TONES.map(({ id, label }) => ({ id, label })),
    minMinutes: SCRIPT_DRAFT_MIN_MINUTES,
    maxMinutes: SCRIPT_DRAFT_MAX_MINUTES,
    maxTones: SCRIPT_DRAFT_MAX_TONES,
  }));

  typed.post(
    "/script-drafts",
    {
      schema: {
        description:
          "Writes a draft script from a brief with the AI writer (one paid request, no retry). Creates no session and stores nothing. Refusals: 422 invalid brief (names the field); 503 the writer's key is missing; 502 the writer failed.",
        body: z.record(z.string(), z.unknown()),
        response: { 200: draftResponseSchema, 422: invalidBriefSchema, 502: refusalSchema, 503: refusalSchema },
      },
    },
    async (request, reply) => {
      const parsed = briefSchema.safeParse(request.body);
      if (!parsed.success) {
        const field = String(parsed.error.issues[0]?.path[0] ?? "brief");
        return reply.code(422).send({ ok: false, reason: `The brief's ${field} is not valid.`, field });
      }
      const brief = parsed.data;

      const result = await getScriptWriter().write(brief);
      if (result.kind === "no-key") {
        return reply.code(503).send({ ok: false, reason: `The script writer needs ${result.credential} in the environment or the secrets file.` });
      }
      if (result.kind === "failed") {
        return reply.code(502).send({ ok: false, reason: `The script writer is not available (${result.reason}). Try again in a moment.` });
      }

      const words = result.text.split(/\s+/).length;
      // Lengths only: the brief and the draft are never logged (spec: the brief and the draft are never logged).
      request.log.info(
        { titleLength: brief.title.length, topicLength: brief.topic.length, hookLength: brief.hook.length, draftLength: result.text.length, words },
        "script draft written",
      );
      return { draft: result.text, words, estimatedSeconds: Math.round((words * 60) / NARRATION_WORDS_PER_MINUTE) };
    },
  );
};
