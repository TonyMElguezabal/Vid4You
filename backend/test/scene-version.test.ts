import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import * as concurrency from "../src/concurrency.ts";
import { commitSceneResult, commitSceneVideoResult, db, getScene, resetAll } from "../src/db.ts";
import { events, resetAssemblyTool, resetVideoStageStartDelayMs, setAssemblyTool } from "../src/orchestrator.ts";
import type { SessionSnapshot } from "../src/types.ts";
import { createStubAssemblyTool } from "../src/stubAssemblyTool.ts";
import { resetDownloadFetch, resetImageProviderRegistry, setImageProviderRegistry } from "../src/imageProvider.ts";
import { createStubVideoProvider, resetVideoProviderRegistry, setVideoProviderRegistry } from "../src/videoProvider.ts";
import { buildApp } from "../src/server.ts";
import { imageProviderFromGenerate } from "./imageProviderFixtures.ts";

// show-scene-version, spec scene-rebuild "A rebuilt scene shows its version" — each scene in the session read and in
// the live snapshots carries `version` (rebuild number + 1) once it was rebuilt, and no `version` before.

function buildPng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(29);
  buf.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}
const ACCEPTED_PNG = buildPng(1920, 1088);
const MP4_BYTES = Buffer.concat([Buffer.from([0, 0, 0, 12]), Buffer.from("ftypmp42")]);
const IMAGE_PROVIDER = "image-provider-a";
const VIDEO_PROVIDER = "video-provider-a";

let app: FastifyInstance;

beforeEach(async () => {
  resetAll();
  concurrency.resetAll();
  resetVideoStageStartDelayMs();
  resetDownloadFetch();
  const image = imageProviderFromGenerate(() => Promise.resolve({ kind: "success", image: { source: "bytes", bytes: ACCEPTED_PNG, contentType: "image/png" } }));
  setImageProviderRegistry({ defaultIdentifier: IMAGE_PROVIDER, adapters: { [IMAGE_PROVIDER]: image } });
  setVideoProviderRegistry({ defaultIdentifier: VIDEO_PROVIDER, adapters: { [VIDEO_PROVIDER]: createStubVideoProvider("success-bytes", { bytes: MP4_BYTES }) } });
  setAssemblyTool(createStubAssemblyTool());
  app = await buildApp();
  await app.ready();
});

afterEach(async () => {
  await app.close();
  resetAssemblyTool();
  resetImageProviderRegistry();
  resetVideoProviderRegistry();
});

async function newSession(): Promise<string> {
  const res = await app.inject({ method: "POST", url: "/sessions", payload: { title: "Scene version", script: "A harbor at dusk.", language: "en" } });
  const sessionId = res.json().session.sessionId as string;
  await app.inject({ method: "POST", url: `/sessions/${sessionId}/pause` }); // nothing launches until the test continues it
  return sessionId;
}

/** A scene inserted directly, so a test controls its state. A failed scene has an image and failed at the clip stage. */
function insertScene(sessionId: string, status: "chunk-complete" | "failed", index = 1): string {
  const sceneId = randomUUID();
  db.prepare(
    `INSERT INTO scenes (id, run_id, idx, status, attempts, instruction, image_instruction, video_instruction, result, video_result, provider, video_provider,
       requested_duration_seconds, narration_start_seconds, narration_end_seconds, last_error, updated_at)
     VALUES (?, ?, ?, ?, 1, 'legacy', 'image instruction', 'video instruction', 'scene-1-attempt-1.png', ?, ?, ?, 8, 0, 8, ?, ?)`,
  ).run(sceneId, sessionId, index, status, status === "chunk-complete" ? "scene-1.mp4" : null, IMAGE_PROVIDER, VIDEO_PROVIDER, status === "failed" ? "clip failed" : null, new Date().toISOString());
  commitSceneResult(sceneId, "scene-1-attempt-1.png");
  if (status === "chunk-complete") commitSceneVideoResult(sceneId, "scene-1.mp4");
  return sceneId;
}

/** The rebuilt scene's generation finishing, written directly while the session stays paused. */
function completeScene(sceneId: string): void {
  db.prepare("UPDATE scenes SET status = 'chunk-complete', result = 'scene-1-r1-attempt-1.png', video_result = 'scene-1-r1.mp4' WHERE id = ?").run(sceneId);
}

const rebuild = (sessionId: string, sceneId: string, payload: object = {}) =>
  app.inject({ method: "POST", url: `/sessions/${sessionId}/scenes/${sceneId}/rebuild`, payload });

/** The scene as the session read (`GET /sessions/{id}`) returns it. */
async function readScene(sessionId: string, sceneId: string): Promise<Record<string, unknown>> {
  const res = await app.inject({ method: "GET", url: `/sessions/${sessionId}` });
  return (res.json().scenes as Array<Record<string, unknown>>).find((scene) => scene.sceneId === sceneId)!;
}

describe("a scene's version", () => {
  it("is absent for a scene that was never rebuilt", async () => {
    const sessionId = await newSession();
    const sceneId = insertScene(sessionId, "chunk-complete");

    expect(await readScene(sessionId, sceneId)).not.toHaveProperty("version");
  });

  it("is 2 after one image-and-clip rebuild, already in the live snapshot sent when the rebuild is accepted", async () => {
    const sessionId = await newSession();
    const sceneId = insertScene(sessionId, "chunk-complete");
    const snapshots: SessionSnapshot[] = [];
    const record = (snapshot: SessionSnapshot) => snapshots.push(snapshot);
    events.on("state", record);

    try {
      expect((await rebuild(sessionId, sceneId)).statusCode).toBe(202);
    } finally {
      events.off("state", record);
    }

    const accepted = snapshots.flatMap((snapshot) => snapshot.scenes).find((scene) => scene.sceneId === sceneId && scene.state === "submitted");
    expect(accepted?.version).toBe(2);
    expect(await readScene(sessionId, sceneId)).toMatchObject({ state: "submitted", version: 2 });
  });

  it("is 3 after an image-and-clip rebuild and then a clip-only rebuild", async () => {
    const sessionId = await newSession();
    const sceneId = insertScene(sessionId, "chunk-complete");
    await rebuild(sessionId, sceneId); // held: the session is paused
    completeScene(sceneId);
    expect((await rebuild(sessionId, sceneId, { scope: "clip" })).statusCode).toBe(202);
    expect(getScene(sceneId)!.rebuildCount).toBe(2);
    completeScene(sceneId);

    expect(await readScene(sessionId, sceneId)).toMatchObject({ state: "chunk-complete", version: 3 });
  });

  it("stays 2 when that rebuild fails at the clip stage", async () => {
    const sessionId = await newSession();
    const sceneId = insertScene(sessionId, "chunk-complete");
    await rebuild(sessionId, sceneId);
    db.prepare("UPDATE scenes SET status = 'failed', result = 'scene-1-r1-attempt-1.png', last_error = 'clip failed' WHERE id = ?").run(sceneId);

    expect(await readScene(sessionId, sceneId)).toMatchObject({ state: "failed", affectedStage: "video", version: 2 });
  });

  it("stays absent after a retry and after a saved correction of a scene that failed in its first generation", async () => {
    const sessionId = await newSession();
    const retried = insertScene(sessionId, "failed");
    const corrected = insertScene(sessionId, "failed", 2);

    expect((await app.inject({ method: "POST", url: `/sessions/${sessionId}/scenes/${retried}/retry` })).statusCode).toBe(200);
    const correction = await app.inject({ method: "POST", url: `/sessions/${sessionId}/scenes/${corrected}/correct`, payload: { instruction: "a slower camera" } });
    expect(correction.statusCode).toBe(200);

    expect(await readScene(sessionId, retried)).not.toHaveProperty("version");
    expect(await readScene(sessionId, corrected)).not.toHaveProperty("version");
  });
});
