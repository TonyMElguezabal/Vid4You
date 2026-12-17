// Compares video APIs (Viggle, Boreal, Pika) on the same scene image and VIDEO instruction, against the MiniMax H3 clip the
// project already has. Standalone: the app is not changed. Request times are deliberately not recorded.
//
//   node scripts/videoApiComparison.ts              free: shows the plan; with keys, checks them and Boreal's image link
//   node scripts/videoApiComparison.ts --generate   PAID: submits the missing videos, waits, downloads, writes report.md
//   node scripts/videoApiComparison.ts --trial      PAID: the same, only take 1 of scene 8 for each model
// Add --ten to any of these for the Viggle-only test of ten more scenes (data/video-api-test-viggle10).
// `--ten --boreal` or `--ten --pika` runs the same ten scenes on that model (data/video-api-test-<model>10).
// Add --retry for the six failed scenes with the revised instructions in data/video-api-test-viggle10/retry-instructions.md.
//
// Keys: ~/.vid4you-test-keys.env. Results: backend/data/video-api-test (git-ignored).
// A video with a record file is never submitted again (its task is only followed): delete the record to pay for a new one.
// Boreal needs a public image URL: Pika's upload link by default, or `boreal-image-urls.json` ({"52": "https://..."}).

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";

export type Vendor = "viggle" | "boreal" | "pika";

const PROJECT_TITLE = "How Parents Get Time Freedom Without Full FIRE";

/** `--ten`: the Viggle-only test of ten more scenes, kept apart so the first test's report is not touched. Seeds: one per take; Boreal documents none. */
export function planFor(argv: readonly string[]): { scenes: number[]; vendors: Vendor[]; seeds: number[]; folder: string } {
  if (argv.includes("--retry")) return { scenes: [38, 54, 18, 23, 33, 10], vendors: ["viggle"], seeds: [1001], folder: "video-api-test-viggle-retry" };
  if (argv.includes("--ten")) {
    const vendor: Vendor = argv.includes("--boreal") ? "boreal" : argv.includes("--pika") ? "pika" : "viggle";
    return { scenes: [1, 38, 54, 15, 18, 24, 23, 33, 34, 10], vendors: [vendor], seeds: [1001], folder: `video-api-test-${vendor}10` };
  }
  return { scenes: [52, 27, 8], vendors: ["viggle", "boreal", "pika"], seeds: [1001, 1002], folder: "video-api-test" };
}
/** `## Scene N (...)` followed by that scene's instruction on one line. */
export function parseInstructions(markdown: string): Record<number, string> {
  return Object.fromEntries([...markdown.matchAll(/^## Scene (\d+).*\n(.+)$/gm)].map((match) => [Number(match[1]), match[2]!.trim()]));
}
const PLAN = planFor(process.argv);
const RETRY = process.argv.includes("--retry");
const RETRY_INSTRUCTIONS = join(import.meta.dirname, "../data/video-api-test-viggle10/retry-instructions.md");
const { scenes: SCENES, seeds: SEEDS } = PLAN;
/** USD per second at 768p with prompt rewriting off, from each vendor's docs. Boreal: 0.13 credits, $99/500 credits. */
const LIST_USD_PER_SECOND: Record<Vendor, number> = { viggle: 0.01, boreal: 0.13 * (99 / 500), pika: 0.02 };

const APP_DATA = join(homedir(), "Library/Application Support/Vid4You");
const OUT = join(import.meta.dirname, "../data", PLAN.folder);
const KEYS_FILE = join(homedir(), ".vid4you-test-keys.env");
const PIKA = "https://api.dev.pika.art";
const VIGGLE = "https://apis.viggle.ai/v1";
const BOREAL = "https://api.creatify.ai/api";

export interface RequestInput {
  prompt: string;
  duration: number;
  seed: number;
  imageUrl?: string;
}

/** The text fields each vendor is sent. Viggle gets the image as a file part beside these. */
export function buildBody(vendor: Vendor, { prompt, duration, seed, imageUrl }: RequestInput): Record<string, unknown> {
  if (vendor === "viggle") return { prompt, duration_s: duration, resolution: "768p", aspect_ratio: "16:9", quality: "high", enhance: false, watermark: false, seed };
  if (vendor === "boreal") return { model: "boreal-h3", prompt, duration, resolution: "768p", aspect_ratio: "auto", prompt_enhancement: "none", image_url: imageUrl };
  // No aspect_ratio: with rewrite off, Pika takes it from the first frame.
  return { prompt, duration, resolution: "768p", rewrite: false, seed, image: imageUrl };
}

export interface Status {
  state: "pending" | "done" | "failed";
  videoUrl?: string;
  error?: string;
  charged?: string;
  seed?: number | string;
}

interface Answer {
  status?: string;
  video_url?: string;
  video_output?: string;
  output?: { video?: { url?: string } };
  error?: unknown;
  failed_reason?: unknown;
  credits_used?: number;
  billing?: { state?: string; charge_micro_usd?: number } | null;
  seed?: number | string;
  id?: string;
}

export function readStatus(vendor: Vendor, body: Answer): Status {
  const [done, failed, videoUrl, error] = {
    viggle: ["ready", ["failed", "cancelled"], body.video_url, body.error],
    boreal: ["done", ["failed", "rejected"], body.video_output, body.failed_reason],
    pika: ["completed", ["failed", "cancelled"], body.output?.video?.url, body.error],
  }[vendor] as [string, string[], string | undefined, unknown];
  const status = body.status ?? "";
  const result: Status = { state: status === done ? "done" : failed.includes(status) ? "failed" : "pending" };
  if (result.state === "done" && videoUrl) result.videoUrl = videoUrl;
  if (result.state === "failed") result.error = JSON.stringify(error ?? status);
  if (vendor === "boreal" && body.credits_used) result.charged = `${body.credits_used} credits`;
  if (vendor === "pika" && body.billing?.state === "settled") result.charged = `$${(body.billing.charge_micro_usd ?? 0) / 1e6}`;
  if (body.seed !== undefined) result.seed = body.seed;
  return result;
}

type Keys = Record<string, string | undefined>;

const REQUIRED_KEYS: Record<Vendor, string[]> = { viggle: ["VIGGLE_API_KEY"], boreal: ["BOREAL_API_ID", "BOREAL_API_KEY"], pika: ["PIKA_API_KEY"] };

function authHeaders(vendor: Vendor, keys: Keys): Record<string, string> {
  if (vendor === "boreal") return { "X-API-ID": keys.BOREAL_API_ID!, "X-API-KEY": keys.BOREAL_API_KEY! };
  // Pika's balance check refuses Bearer (HTTP 401, 2026-11-26).
  if (vendor === "pika") return { "X-API-Key": keys.PIKA_API_KEY! };
  return { Authorization: `Bearer ${keys.VIGGLE_API_KEY!}` };
}

async function call(url: string, init: RequestInit): Promise<{ status: number; body: Answer & Record<string, unknown> }> {
  const response = await fetch(url, init);
  const text = await response.text();
  let body: Answer & Record<string, unknown>;
  try {
    body = JSON.parse(text) as Answer & Record<string, unknown>;
  } catch {
    body = { raw: text.slice(0, 500) };
  }
  return { status: response.status, body };
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

interface Scene {
  idx: number;
  prompt: string;
  duration: number;
  image: string;
  bytes: Buffer;
  baseline: string;
}

function loadScenes(): Scene[] {
  const revised = RETRY ? parseInstructions(readFileSync(RETRY_INSTRUCTIONS, "utf8")) : undefined;
  const db = new DatabaseSync(join(APP_DATA, "vid4you.sqlite"), { readOnly: true });
  const query = db.prepare("select r.project_folder folder, s.result, s.video_result, s.video_request from scenes s join runs r on r.id = s.run_id where r.title = ? and s.idx = ?");
  const scenes = SCENES.map((idx) => {
    const row = query.get(PROJECT_TITLE, idx) as { folder: string; result: string; video_result: string; video_request: string } | undefined;
    if (!row) throw new Error(`scene ${idx} was not found`);
    // What the app actually sent to MiniMax, so the baseline had the same text and duration.
    const sent = JSON.parse(row.video_request) as { prompt: string; duration: number };
    const folder = join(APP_DATA, "projects", row.folder);
    const image = join(folder, row.result);
    const prompt = revised ? revised[idx] : sent.prompt;
    if (!prompt) throw new Error(`scene ${idx} has no revised instruction`);
    return { idx, prompt, duration: sent.duration, image, bytes: readFileSync(image), baseline: join(folder, row.video_result) };
  });
  db.close();
  return scenes;
}

/** Uploads the image to Pika (free) once and keeps its link. */
async function pikaImageUrl(scene: Scene, keys: Keys): Promise<string> {
  const cache = join(OUT, `scene-${scene.idx}.pika-url.txt`);
  if (existsSync(cache)) return readFileSync(cache, "utf8");
  const slot = await call(`${PIKA}/v1/media/uploads`, {
    method: "POST",
    headers: { ...authHeaders("pika", keys), "Content-Type": "application/json" },
    body: JSON.stringify({ content_type: "image/png", size_bytes: scene.bytes.length }),
  });
  const { upload_url, headers, url } = slot.body as { upload_url?: string; headers?: Record<string, string>; url?: string };
  if (!upload_url || !url) throw new Error(`Pika upload was refused (HTTP ${slot.status}): ${JSON.stringify(slot.body)}`);
  // The signed storage URL gets only the headers Pika returned, never the key.
  const put = await fetch(upload_url, { method: "PUT", headers: headers ?? {}, body: new Uint8Array(scene.bytes) });
  if (!put.ok) throw new Error(`Pika file upload answered HTTP ${put.status}`);
  writeFileSync(cache, url);
  return url;
}

/** Boreal's link must be readable without any key and return the very same bytes. */
async function borealImageUrl(scene: Scene, keys: Keys): Promise<string> {
  const overrides = join(OUT, "boreal-image-urls.json");
  const override = existsSync(overrides) ? (JSON.parse(readFileSync(overrides, "utf8")) as Record<string, string>)[scene.idx] : undefined;
  const url = override ?? (await pikaImageUrl(scene, keys));
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Boreal cannot use this link: it answered HTTP ${response.status} without a key`);
  if (sha256(Buffer.from(await response.arrayBuffer())) !== sha256(scene.bytes)) throw new Error("Boreal's image link does not return the same bytes as the scene image");
  return url;
}

interface VideoRecord {
  vendor: Vendor;
  scene: number;
  take: number;
  date: string;
  imageSha256: string;
  request: Record<string, unknown>;
  taskId?: string;
  state: "submitting" | "pending" | "done" | "failed";
  submitHttpStatus?: number;
  error?: string;
  charged?: string;
  seed?: number | string;
}

const stem = (r: { vendor: string; scene: number; take: number }) => join(OUT, `scene-${r.scene}-${r.vendor}-take-${r.take}`);
const save = (r: VideoRecord) => writeFileSync(`${stem(r)}.json`, `${JSON.stringify(r, null, 2)}\n`);

async function submit(record: VideoRecord, scene: Scene, input: RequestInput, keys: Keys): Promise<void> {
  const { vendor } = record;
  const headers = authHeaders(vendor, keys);
  const body = buildBody(vendor, input);
  let url: string;
  let init: RequestInit;
  if (vendor === "viggle") {
    const form = new FormData();
    for (const [name, value] of Object.entries(body)) form.append(name, String(value));
    form.append("first_frame_image", new Blob([new Uint8Array(scene.bytes)], { type: "image/png" }), "frame.png");
    url = `${VIGGLE}/videos`;
    init = { method: "POST", headers, body: form };
  } else {
    url = vendor === "boreal" ? `${BOREAL}/boreal/` : `${PIKA}/v1/media/pika/pika-h3-flex/image-to-video`;
    init = { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) };
  }
  record.request = body;
  save(record); // written before sending: if the answer is lost, the video is not paid for twice
  const answer = await call(url, init);
  record.submitHttpStatus = answer.status;
  if (typeof answer.body.id === "string" && answer.status < 300) {
    record.taskId = answer.body.id;
    record.state = "pending";
  }
  const status = readStatus(vendor, answer.body);
  if (!record.taskId || status.state === "failed") {
    record.state = "failed";
    record.error = JSON.stringify(answer.body).slice(0, 1000);
  }
  save(record);
}

async function follow(record: VideoRecord, keys: Keys): Promise<void> {
  const { vendor, taskId } = record;
  if (!taskId || record.state === "failed" || existsSync(`${stem(record)}.mp4`)) return;
  const url = { viggle: `${VIGGLE}/videos/${taskId}`, boreal: `${BOREAL}/boreal/${taskId}/`, pika: `${PIKA}/v1/media/jobs/${taskId}` }[vendor];
  // Viggle allows a job 2 hours. After that, run the script again to keep following.
  for (let poll = 0; poll < 720; poll++) {
    const answer = await call(url, { headers: authHeaders(vendor, keys) });
    if (answer.status >= 400 && answer.status < 500 && answer.status !== 429) throw new Error(`${vendor} status check answered HTTP ${answer.status}: ${JSON.stringify(answer.body)}`);
    const status = readStatus(vendor, answer.body);
    if (status.state === "failed") {
      Object.assign(record, status);
      return save(record);
    }
    if (status.videoUrl) {
      const sameHost = new URL(status.videoUrl).origin === PIKA;
      let video = await fetch(status.videoUrl, sameHost ? { headers: authHeaders("pika", keys), redirect: "manual" } : {});
      // fetch would carry X-API-Key across a redirect, so the redirect is followed here without it.
      const location = video.headers.get("location");
      if (video.status >= 300 && video.status < 400 && location) video = await fetch(new URL(location, status.videoUrl));
      if (!video.ok) throw new Error(`downloading the ${vendor} video answered HTTP ${video.status}`);
      writeFileSync(`${stem(record)}.mp4`, Buffer.from(await video.arrayBuffer()));
      delete status.videoUrl; // a signed link is not kept
      Object.assign(record, status);
      return save(record);
    }
    await sleep(10_000);
  }
}

function describeVideo(file: string): string {
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file], { encoding: "utf8" })) as {
    streams: { codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate: string }[];
    format: { duration: string; size: string };
  };
  const video = probe.streams.find((s) => s.codec_type === "video");
  const audio = probe.streams.find((s) => s.codec_type === "audio");
  return [`${video?.width}x${video?.height}`, video?.r_frame_rate, video?.codec_name, `${Number(probe.format.duration).toFixed(2)} s`, `${(Number(probe.format.size) / 1e6).toFixed(2)} MB`, audio?.codec_name ?? "none"].join(" | ");
}

function writeReport(scenes: Scene[], balances: string[]): void {
  const lines = [
    "# Video API comparison",
    "",
    "Same scene image for every model, 768p, prompt rewriting off. Request times are not recorded.",
    RETRY
      ? "Retry with REVISED instructions (quoted below). MiniMax H3 is the earlier clip, made from the ORIGINAL instruction, so its text differs."
      : "MiniMax H3 is the clip the project already had (no new cost), requested by the app at 768P with the same text and duration.",
    "",
    "Quality scores are 1 (poor) to 5 (excellent): follows the text, keeps the original image, natural motion, no visual defects, text stays readable.",
  ];
  for (const scene of scenes) {
    lines.push("", `## Scene ${scene.idx} (${scene.duration} s requested)`, "", `Image: \`scene-${scene.idx}-input.png\`, SHA-256 \`${sha256(scene.bytes)}\``, "", `> ${scene.prompt}`, "");
    lines.push("| Video | Resolution | FPS | Codec | Length | Size | Audio | List price | Charged | Seed | Follows text | Keeps image | Motion | Defects | Text | Notes |", `|${"---|".repeat(16)}`);
    lines.push(`| [MiniMax H3](scene-${scene.idx}-minimax.mp4) | ${describeVideo(scene.baseline)} | $${(0.08 * scene.duration).toFixed(2)} | earlier run | - | | | | | | |`);
    for (const vendor of PLAN.vendors) {
      for (let take = 1; take <= SEEDS.length; take++) {
        const base = stem({ vendor, scene: scene.idx, take });
        if (!existsSync(`${base}.json`)) continue;
        const record = JSON.parse(readFileSync(`${base}.json`, "utf8")) as VideoRecord;
        const name = `${vendor[0]!.toUpperCase()}${vendor.slice(1)} take ${take}`;
        const hasVideo = existsSync(`${base}.mp4`);
        const media = hasVideo ? describeVideo(`${base}.mp4`) : "- | - | - | - | - | -";
        const note = hasVideo ? "" : `${record.state}: ${(record.error ?? "").replaceAll("|", "/")}`;
        lines.push(`| ${hasVideo ? `[${name}](scene-${scene.idx}-${vendor}-take-${take}.mp4)` : name} | ${media} | $${(LIST_USD_PER_SECOND[vendor] * scene.duration).toFixed(2)} | ${record.charged ?? "not reported"} | ${vendor === "boreal" ? "none" : String(record.seed ?? SEEDS[take - 1])} | | | | | | ${note} |`);
      }
    }
  }
  lines.push("", "## Account balances", "", ...balances, "", "Exact request fields and task ids are in the `.json` file next to each video.");
  writeFileSync(join(OUT, "report.md"), `${lines.join("\n")}\n`);
}

async function balance(vendor: Vendor, keys: Keys): Promise<string> {
  const url = { viggle: `${VIGGLE}/credits`, boreal: `${BOREAL}/remaining_credits/`, pika: `${PIKA}/billing/balance` }[vendor];
  const answer = await call(url, { headers: authHeaders(vendor, keys) });
  if (answer.status !== 200) return `HTTP ${answer.status}`;
  // Only the amounts: these answers can also carry account names and ids.
  const { balance: viggle, remaining_credits, balance_micro_usd } = answer.body;
  return JSON.stringify({ balance: viggle, remaining_credits, balance_micro_usd });
}

async function main(): Promise<void> {
  const trial = process.argv.includes("--trial");
  const generate = trial || process.argv.includes("--generate");
  const keys: Keys = existsSync(KEYS_FILE) ? parseEnv(readFileSync(KEYS_FILE, "utf8")) : {};
  const ready = PLAN.vendors.filter((vendor) => REQUIRED_KEYS[vendor].every((name) => keys[name]));
  const scenes = loadScenes();
  mkdirSync(OUT, { recursive: true });
  for (const scene of scenes) {
    copyFileSync(scene.image, join(OUT, `scene-${scene.idx}-input.png`));
    copyFileSync(scene.baseline, join(OUT, `scene-${scene.idx}-minimax.mp4`));
    console.log(`scene ${scene.idx}: ${scene.duration} s, image ${sha256(scene.bytes).slice(0, 12)}, "${scene.prompt}"`);
  }
  const seconds = scenes.reduce((sum, scene) => sum + scene.duration, 0) * SEEDS.length;
  let total = 0;
  for (const vendor of PLAN.vendors) {
    total += LIST_USD_PER_SECOND[vendor] * seconds;
    console.log(`${vendor}: ${scenes.length * SEEDS.length} videos, ${seconds} s, about $${(LIST_USD_PER_SECOND[vendor] * seconds).toFixed(2)}; ${ready.includes(vendor) ? "key present" : `missing ${REQUIRED_KEYS[vendor].join(", ")}`}`);
  }
  console.log(`estimated total: $${total.toFixed(2)} (list prices)`);

  const balances: string[] = [];
  for (const vendor of ready) {
    balances.push(`- ${vendor}, before: ${await balance(vendor, keys)}`);
    console.log(balances.at(-1));
  }
  if (ready.includes("boreal")) {
    for (const scene of scenes) {
      try {
        await borealImageUrl(scene, keys);
        console.log(`Boreal image link for scene ${scene.idx}: readable, same bytes`);
      } catch (err) {
        console.log(`Boreal image link for scene ${scene.idx}: ${(err as Error).message}`);
      }
    }
  }

  if (generate) {
    // One video at a time. A failure is reported and the others continue; nothing is submitted again.
    for (const scene of trial ? scenes.filter((s) => s.idx === 8) : scenes) {
      for (const vendor of ready) {
        for (const [i, seed] of (trial ? SEEDS.slice(0, 1) : SEEDS).entries()) {
          const id = { vendor, scene: scene.idx, take: i + 1 };
          try {
            let record: VideoRecord;
            if (existsSync(`${stem(id)}.json`)) record = JSON.parse(readFileSync(`${stem(id)}.json`, "utf8")) as VideoRecord;
            else {
              const imageUrl = vendor === "boreal" ? await borealImageUrl(scene, keys) : vendor === "pika" ? await pikaImageUrl(scene, keys) : undefined;
              record = { ...id, date: new Date().toISOString().slice(0, 10), imageSha256: sha256(scene.bytes), request: {}, state: "submitting" };
              await submit(record, scene, { prompt: scene.prompt, duration: scene.duration, seed, ...(imageUrl ? { imageUrl } : {}) }, keys);
            }
            await follow(record, keys);
            console.log(`scene ${scene.idx} ${vendor} take ${id.take}: ${record.state}`);
          } catch (err) {
            console.log(`scene ${scene.idx} ${vendor} take ${id.take}: ${(err as Error).message}`);
          }
        }
      }
    }
    for (const vendor of ready) balances.push(`- ${vendor}, after: ${await balance(vendor, keys)}`);
  }

  writeReport(scenes, balances);
  console.log(`report: ${join(OUT, "report.md")}`);
}

if (process.argv[1] === import.meta.filename) await main();
