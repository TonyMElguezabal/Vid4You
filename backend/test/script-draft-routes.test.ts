import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, configureProviderStubs } from "../src/server.ts";
import { db, resetAll } from "../src/db.ts";
import { createAppLogger } from "../src/telemetry/logFile.ts";
import { resetScriptWriter, setScriptWriter, type ScriptDraftResult } from "../src/scriptWriter.ts";
import type { ScriptBrief } from "../src/scriptDraftPrompt.ts";

// script-brief-draft (JOS-285), group 3 — POST /script-drafts and GET /script-drafts/options.

let app: FastifyInstance;
let briefs: ScriptBrief[];

const VALID = {
  title: "Why retiring early can backfire",
  topic: "People who lose purpose after retiring",
  tones: ["calm-teacher", "humorous"],
  toneNote: "",
  durationMinutes: 8,
  hook: "",
  language: "en",
};

function writerAnswering(result: ScriptDraftResult) {
  setScriptWriter({ write: (brief) => { briefs.push(brief); return Promise.resolve(result); } });
}
const post = (payload: unknown) => app.inject({ method: "POST", url: "/script-drafts", payload: payload as object });
const runCount = () => (db.prepare("SELECT COUNT(*) c FROM runs").get() as { c: number }).c;

beforeEach(async () => {
  resetAll();
  briefs = [];
  app = await buildApp();
});
afterEach(() => resetScriptWriter());

describe("A valid brief", () => {
  it("answers 200 with the draft, its words and its estimated seconds, and creates no session", async () => {
    writerAnswering({ kind: "draft", text: Array.from({ length: 300 }, () => "word").join(" ") });

    const res = await post(VALID);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ words: 300, estimatedSeconds: 120 });
    expect(res.json().draft.split(" ")).toHaveLength(300);
    expect(briefs).toEqual([VALID]);
    expect(runCount()).toBe(0);
  });
});

describe("An invalid brief is refused before the writer", () => {
  it.each([
    ["title", { title: "  " }],
    ["title", { title: "x".repeat(201) }],
    ["topic", { topic: "" }],
    ["topic", { topic: "x".repeat(1001) }],
    ["hook", { hook: "x".repeat(1001) }],
    ["toneNote", { toneNote: "x".repeat(301) }],
    ["tones", { tones: [] }],
    ["tones", { tones: ["calm-teacher", "storyteller", "humorous", "motivational"] }],
    ["tones", { tones: ["humorous", "humorous"] }],
    ["tones", { tones: ["sarcastic"] }],
    ["durationMinutes", { durationMinutes: 25 }],
    ["durationMinutes", { durationMinutes: 1 }],
    ["durationMinutes", { durationMinutes: 7.5 }],
    ["language", { language: "xx" }],
  ])("answers 422 naming %s", async (field, change) => {
    writerAnswering({ kind: "draft", text: "never" });

    const res = await post({ ...VALID, ...change });

    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ ok: false, field });
    expect(briefs).toHaveLength(0);
  });

  it("accepts the bounds: 2 and 20 minutes, three tones", async () => {
    writerAnswering({ kind: "draft", text: "A draft." });
    expect((await post({ ...VALID, durationMinutes: 2 })).statusCode).toBe(200);
    expect((await post({ ...VALID, durationMinutes: 20, tones: ["calm-teacher", "storyteller", "humorous"] })).statusCode).toBe(200);
  });
});

describe("The writer is not available", () => {
  it("answers 503 naming the credential when the key is missing", async () => {
    writerAnswering({ kind: "no-key", credential: "ANTHROPIC_KEY" });

    const res = await post(VALID);

    expect(res.statusCode).toBe(503);
    expect(res.json().reason).toContain("ANTHROPIC_KEY");
  });

  it("answers 502 with a plain message for a writer failure and creates nothing", async () => {
    writerAnswering({ kind: "failed", reason: "the script writer answered HTTP 529" });
    const before = readdirSync(process.env.PROJECTS_ROOT ?? "data/projects").length;

    const res = await post(VALID);

    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ ok: false });
    expect(runCount()).toBe(0);
    expect(readdirSync(process.env.PROJECTS_ROOT ?? "data/projects")).toHaveLength(before);
  });
});

describe("The brief and the draft are not logged", () => {
  it("leaves no text of either in the output or the log file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vid4you-draft-log-"));
    try {
      const stdout: string[] = [];
      app = await buildApp({ logger: createAppLogger({ dir, stdout: { write: (chunk: string) => stdout.push(chunk) } }) });
      writerAnswering({ kind: "draft", text: "ZEBRA-DRAFT-TEXT and more words" });

      await post({ ...VALID, title: "ZEBRA-TITLE", topic: "ZEBRA-TOPIC", hook: "ZEBRA-HOOK", toneNote: "ZEBRA-NOTE" });
      await app.close();

      const output = stdout.join("") + readFileSync(join(dir, "vid4you.log"), "utf8");
      expect(output).toContain("/script-drafts");
      expect(output).not.toContain("ZEBRA");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("GET /script-drafts/options", () => {
  it("answers the tones and the duration bounds", async () => {
    const res = await app.inject({ method: "GET", url: "/script-drafts/options" });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.tones.map((tone: { id: string }) => tone.id)).toEqual(["calm-teacher", "storyteller", "urgent-direct", "humorous", "motivational"]);
    expect(body.tones[2]).toEqual({ id: "urgent-direct", label: "urgent and direct" });
    expect(body).toMatchObject({ minMinutes: 2, maxMinutes: 20, maxTones: 3 });
  });
});

describe("The manual-testing stub", () => {
  it("USE_STUB_SCRIPT_WRITER=success answers a fixed draft with no provider request", async () => {
    expect(configureProviderStubs({ USE_STUB_SCRIPT_WRITER: "success" })).toEqual([]);

    const res = await post(VALID);

    expect(res.statusCode).toBe(200);
    expect(res.json().words).toBeGreaterThan(0);
  });

  it("warns for an unknown value", () => {
    expect(configureProviderStubs({ USE_STUB_SCRIPT_WRITER: "fail" })[0]).toContain("USE_STUB_SCRIPT_WRITER");
  });
});
