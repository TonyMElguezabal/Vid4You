import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadCredential } from "../src/config/credentials.ts";
import { SETTINGS } from "../src/config/providers.ts";
import { resetAll } from "../src/db.ts";
import { getReasoningProviderRegistry, resetDecompositionDependencies } from "../src/decompositionDependencies.ts";
import { keyFor, keyStatusOf, resetKeyStoreCache, setLegacyCredentialLoader, storeProfileKey } from "../src/keyStore.ts";
import { insertProfile, seedProviderProfiles } from "../src/providerProfiles.ts";

// anthropic-reasoning-provider (JOS-286), group 4 — the registry builds the generator by adapter type, and the key falls back
// to ANTHROPIC_KEY for a profile of this type.

const PROFILE = "claude-sonnet";
const FRAGMENTS = ["A harbor at dusk."];
let folder: string;
let secretsPath: string;
const environmentBefore = process.env.ANTHROPIC_KEY;

beforeEach(() => {
  resetAll();
  resetDecompositionDependencies();
  folder = mkdtempSync(join(tmpdir(), "vid4you-anthropic-wiring-"));
  process.env.PROVIDER_KEY_PATH = join(folder, "provider-keys.key");
  secretsPath = join(folder, "secrets.json");
  setLegacyCredentialLoader((name) => loadCredential(name, { secretsPath }));
  delete process.env.ANTHROPIC_KEY;
  delete process.env.OPENAI_KEY;
  resetKeyStoreCache();
  seedProviderProfiles(SETTINGS);
  insertProfile({ id: PROFILE, stage: "reasoning", adapterType: "anthropic-reasoning", label: "Claude Sonnet", parameters: { model: "claude-sonnet-5-5" } }, "2026-12-17T10:00:00.000Z");
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(folder, { recursive: true, force: true });
  delete process.env.PROVIDER_KEY_PATH;
  if (environmentBefore === undefined) delete process.env.ANTHROPIC_KEY;
  else process.env.ANTHROPIC_KEY = environmentBefore;
  setLegacyCredentialLoader(loadCredential);
  resetKeyStoreCache();
});

/** A fetch that records where each request went and answers an error, so no real provider is reached. */
function recordingFetch() {
  const calls: Array<{ url: string; headers: Headers }> = [];
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers) });
    return new Response("{}", { status: 400 });
  });
  return calls;
}

describe("The registry", () => {
  it("builds the Anthropic generator for a profile of this type and the OpenAI one for the others", async () => {
    storeProfileKey(PROFILE, "sk-ant-stored-key-123456");
    storeProfileKey("openai-decomposition", "sk-openai-stored-key-123456");
    const calls = recordingFetch();
    const registry = getReasoningProviderRegistry();

    await registry.adapters[PROFILE]!.generate(FRAGMENTS, "en");
    await registry.adapters["openai-decomposition"]!.generate(FRAGMENTS, "en");

    expect(calls.map((call) => new URL(call.url).host)).toEqual(["api.anthropic.com", "api.openai.com"]);
  });

  it("uses the model of the profile, read at each registry build so an edit applies to the next request", async () => {
    storeProfileKey(PROFILE, "sk-ant-stored-key-123456");
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response("{}", { status: 400 });
    });
    await getReasoningProviderRegistry().adapters[PROFILE]!.generate(FRAGMENTS, "en");

    expect(JSON.parse(bodies[0]!).model).toBe("claude-sonnet-5-5");
  });
});

describe("The key", () => {
  it("is the stored key when the profile has one", async () => {
    storeProfileKey(PROFILE, "sk-ant-stored-key-123456");
    process.env.ANTHROPIC_KEY = "sk-ant-environment-key";
    expect(keyFor(PROFILE)).toBe("sk-ant-stored-key-123456");
    expect(keyStatusOf(PROFILE).keyStatus).toBe("stored");
  });

  it("falls back to ANTHROPIC_KEY in the environment and shows it as environment", () => {
    process.env.ANTHROPIC_KEY = "sk-ant-environment-key";
    expect(keyFor(PROFILE)).toBe("sk-ant-environment-key");
    expect(keyStatusOf(PROFILE)).toEqual({ keyStatus: "environment", keyHint: null });
  });

  it("falls back to ANTHROPIC_KEY in the secrets file", async () => {
    writeFileSync(secretsPath, JSON.stringify({ ANTHROPIC_KEY: "sk-ant-secrets-file-key" }));
    expect(keyFor(PROFILE)).toBe("sk-ant-secrets-file-key");
  });

  it("is sent to Anthropic's host with the fallback key", async () => {
    process.env.ANTHROPIC_KEY = "sk-ant-environment-key";
    const calls = recordingFetch();
    await getReasoningProviderRegistry().adapters[PROFILE]!.generate(FRAGMENTS, "en");
    expect(calls[0]!.headers.get("x-api-key")).toBe("sk-ant-environment-key");
  });

  it("is missing, naming ANTHROPIC_KEY and no value, when there is none", async () => {
    expect(() => keyFor(PROFILE)).toThrow(/ANTHROPIC_KEY/);
    expect(keyStatusOf(PROFILE).keyStatus).toBe("missing");
    const calls = recordingFetch();
    const result = await getReasoningProviderRegistry().adapters[PROFILE]!.generate(FRAGMENTS, "en");
    expect(result).toMatchObject({ kind: "failed_not_retryable" });
    expect(JSON.stringify(result)).toContain("ANTHROPIC_KEY");
    expect(calls).toHaveLength(0);
  });

  it("is not used for the OpenAI profile, which keeps OPENAI_KEY", () => {
    process.env.ANTHROPIC_KEY = "sk-ant-environment-key";
    expect(() => keyFor("openai-decomposition")).toThrow();
    process.env.OPENAI_KEY = "sk-openai-environment-key";
    expect(keyFor("openai-decomposition")).toBe("sk-openai-environment-key");
  });
});
