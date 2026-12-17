import { describe, expect, it } from "vitest";
import { buildBody, parseInstructions, planFor, readStatus } from "../scripts/videoApiComparison.ts";

const input = { prompt: "Gently push in.", duration: 6, seed: 1001, imageUrl: "https://img.example/a.png" };

describe("video API comparison requests", () => {
  it("sends the exact text and duration at 768p with prompt rewriting off", () => {
    expect(buildBody("viggle", input)).toEqual({ prompt: input.prompt, duration_s: 6, resolution: "768p", aspect_ratio: "16:9", quality: "high", enhance: false, watermark: false, seed: 1001 });
    expect(buildBody("boreal", input)).toEqual({ model: "boreal-h3", prompt: input.prompt, duration: 6, resolution: "768p", aspect_ratio: "auto", prompt_enhancement: "none", image_url: input.imageUrl });
    expect(buildBody("pika", input)).toEqual({ prompt: input.prompt, duration: 6, resolution: "768p", rewrite: false, seed: 1001, image: input.imageUrl });
  });
});

describe("video API comparison status answers", () => {
  it("reads each vendor's finished video URL", () => {
    expect(readStatus("viggle", { status: "ready", video_url: "https://v" })).toMatchObject({ state: "done", videoUrl: "https://v" });
    expect(readStatus("boreal", { status: "done", video_output: "https://b", credits_used: 0.78 })).toMatchObject({ state: "done", videoUrl: "https://b", charged: "0.78 credits" });
    expect(readStatus("pika", { status: "completed", output: { video: { url: "https://p" } }, billing: { state: "settled", charge_micro_usd: 120000 } })).toMatchObject({ state: "done", videoUrl: "https://p", charged: "$0.12" });
  });

  it("reads failures, and keeps unknown statuses pending", () => {
    expect(readStatus("viggle", { status: "failed", error: { code: "TASK_FAILED" } })).toMatchObject({ state: "failed", error: '{"code":"TASK_FAILED"}' });
    expect(readStatus("boreal", { status: "rejected", failed_reason: "policy" })).toMatchObject({ state: "failed", error: '"policy"' });
    expect(readStatus("pika", { status: "cancelled" })).toMatchObject({ state: "failed" });
    for (const vendor of ["viggle", "boreal", "pika"] as const) expect(readStatus(vendor, { status: "something_new" }).state).toBe("pending");
  });
});

describe("video API comparison plans", () => {
  it("runs only Viggle, once per scene, in its own folder for the ten scene test", () => {
    expect(planFor(["--ten"])).toEqual({ scenes: [1, 38, 54, 15, 18, 24, 23, 33, 34, 10], vendors: ["viggle"], seeds: [1001], folder: "video-api-test-viggle10" });
    expect(planFor([])).toEqual({ scenes: [52, 27, 8], vendors: ["viggle", "boreal", "pika"], seeds: [1001, 1002], folder: "video-api-test" });
  });
});

describe("video API comparison retries", () => {
  it("runs the six failed scenes on Viggle with the same seed, in their own folder", () => {
    expect(planFor(["--retry"])).toEqual({ scenes: [38, 54, 18, 23, 33, 10], vendors: ["viggle"], seeds: [1001], folder: "video-api-test-viggle-retry" });
  });

  it("runs Boreal on the same ten scenes, once, in its own folder", () => {
    expect(planFor(["--ten", "--boreal"])).toEqual({ scenes: planFor(["--ten"]).scenes, vendors: ["boreal"], seeds: [1001], folder: "video-api-test-boreal10" });
  });

  it("runs Pika on the same ten scenes, once, in its own folder", () => {
    expect(planFor(["--ten", "--pika"])).toEqual({ scenes: planFor(["--ten"]).scenes, vendors: ["pika"], seeds: [1001], folder: "video-api-test-pika10" });
  });

  it("reads each scene's approved instruction exactly", () => {
    expect(parseInstructions("# Title\n\nNote.\n\n## Scene 38 (11 s)\nDrift slightly.\n\n## Scene 54 (9 s)\nPush in.\n")).toEqual({ 38: "Drift slightly.", 54: "Push in." });
  });
});
