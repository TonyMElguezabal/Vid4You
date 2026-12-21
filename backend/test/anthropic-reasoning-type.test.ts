import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activeProviderId } from "../src/activeProvider.ts";
import { resetAdminPasswordReader, setAdminPasswordReader } from "../src/adminAccess.ts";
import { loadCredential } from "../src/config/credentials.ts";
import { SETTINGS } from "../src/config/providers.ts";
import { resetAll } from "../src/db.ts";
import { resetKeyStoreCache, setLegacyCredentialLoader } from "../src/keyStore.ts";
import { ADAPTER_VENDORS, adapterTypesOf, getAdapterType, validateProviderParameters } from "../src/providerTypes.ts";
import { seedProviderProfiles } from "../src/providerProfiles.ts";
import { buildApp } from "../src/server.ts";

// anthropic-reasoning-provider (JOS-286), group 2 — the adapter type and its profile on /admin.

const PASSWORD = "correct-horse-battery-staple";
const admin = { authorization: `Bearer ${PASSWORD}` };
const body = { stage: "reasoning", adapterType: "anthropic-reasoning", label: "Claude Sonnet", parameters: { model: "claude-sonnet-5-5" }, apiKey: "sk-ant-example-1234567890ab" };

describe("The adapter type", () => {
  it("belongs to the reasoning stage, next to OpenAI", () => {
    expect(adapterTypesOf("reasoning").map((type) => type.id)).toEqual(["openai-reasoning", "anthropic-reasoning"]);
  });

  it("is reported to telemetry as Anthropic", () => {
    expect(ADAPTER_VENDORS["anthropic-reasoning"]).toBe("Anthropic");
  });

  it("describes the model field and the optional price", () => {
    const type = getAdapterType("anthropic-reasoning")!;
    expect(type.label).toBe("Anthropic");
    expect(type.fields.map((field) => field.path.join("."))).toEqual(["model", "pricePerUnit", "priceCurrency"]);
    expect(type.fields[0]).toMatchObject({ kind: "text", required: true });
    expect(type.fields[0]!.help).toContain("claude-sonnet-5-5");
  });

  it("accepts a model identifier", () => {
    expect(validateProviderParameters("anthropic-reasoning", { model: "claude-opus-5-5" })).toEqual({ ok: true, parameters: { model: "claude-opus-5-5" } });
  });

  it.each([["https://example.com/model"], [""]])("refuses the model %j naming model", (model) => {
    const result = validateProviderParameters("anthropic-reasoning", { model });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems[0]!.field).toBe("model");
  });

  it("refuses a field the type does not have, such as a host", () => {
    const result = validateProviderParameters("anthropic-reasoning", { model: "claude-sonnet-5-5", baseUrl: "https://evil.example" });
    expect(result.ok).toBe(false);
  });
});

describe("The profile on /admin", () => {
  let app: FastifyInstance;
  let folder: string;

  beforeEach(async () => {
    resetAll();
    folder = mkdtempSync(join(tmpdir(), "vid4you-anthropic-type-"));
    process.env.PROVIDER_KEY_PATH = join(folder, "provider-keys.key");
    resetKeyStoreCache();
    setLegacyCredentialLoader(() => { throw new Error("no key"); });
    seedProviderProfiles(SETTINGS);
    setAdminPasswordReader(() => PASSWORD);
    app = await buildApp();
  });
  afterEach(async () => {
    await app.close();
    resetAdminPasswordReader();
    rmSync(folder, { recursive: true, force: true });
    delete process.env.PROVIDER_KEY_PATH;
    setLegacyCredentialLoader(loadCredential);
    resetKeyStoreCache();
    resetAll();
  });

  const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
    app.inject({ method, url, headers: admin, ...(payload === undefined ? {} : { payload: payload as object }) });

  it("is created, listed with the type's form, and made the active reasoning provider", async () => {
    const created = await call("POST", "/admin/provider-profiles", body);
    expect(created.statusCode).toBe(201);
    const profile = created.json();
    expect(profile).toMatchObject({ stage: "reasoning", adapterType: "anthropic-reasoning", label: "Claude Sonnet", parameters: { model: "claude-sonnet-5-5" } });

    const types = (await call("GET", "/admin/provider-types")).json();
    expect(JSON.stringify(types)).toContain("anthropic-reasoning");

    expect((await call("PUT", "/admin/providers/reasoning", { providerId: profile.id })).statusCode).toBe(200);
    expect(activeProviderId("reasoning")).toBe(profile.id);
  });

  it("refuses a URL as the model naming the field and stores nothing", async () => {
    const response = await call("POST", "/admin/provider-profiles", { ...body, parameters: { model: "https://example.com/m" } });
    expect(response.statusCode).toBe(400);
    expect(response.json().problems[0].field).toBe("model");
    expect((await call("GET", "/admin/provider-profiles")).json().profiles).toHaveLength(5);
  });
});
