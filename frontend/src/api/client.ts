import type { AdapterTypeInfo, AppSettings, AppUpdate, AppVersion, ConnectionTestResult, EstimatedCostReport, FailedStageRow, FrontendErrorKind, FrontendErrorReport, FailuresReport, PipelineTimeReport, ProfileProblem, ProviderChangesReport, ProfileView, ProviderStage, ProviderUsageReport, ProviderView, ReportPeriod, SceneEventPayload, SessionScenesReport, SessionSnapshot, SessionsReport, TakeQuote, TelemetryChoices, TelemetryConsent } from "../types";

// Points at the `define-backend-stack` harness (JOS-179) directly — no
// third mock server (Decision 7 / task 4.2). Overridable for other harness
// ports via an env var, but defaults to the skeleton's documented port.
import type { NarrationTakeHandlers } from "../components/NarrationTakePanel";

export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? "http://127.0.0.1:3100";

async function asJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { reason?: string; message?: string; error?: string };
    // `reason` (this app's own {ok:false, reason} shape) first, then Zod's
    // validation `message` (the actual cause — start-video-project, JOS-134,
    // Decision 6/§4.1 requires the cause named, not swallowed by Fastify's
    // generic `error: "Bad Request"` field), then that generic field last.
    throw new Error(body.reason ?? body.message ?? body.error ?? `request failed with ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export interface SupportedLanguage {
  code: string;
  label: string;
}

/** start-video-project (JOS-134) Decision 5 — fetched, never a second
 * hardcoded copy of the backend's list. */
export function fetchLanguages(): Promise<SupportedLanguage[]> {
  return fetch(`${API_BASE}/languages`).then(asJson<SupportedLanguage[]>);
}

/** script-brief-draft (JOS-285) — the tones and the duration bounds, fetched from the backend. */
export interface ScriptDraftOptions {
  tones: { id: string; label: string }[];
  minMinutes: number;
  maxMinutes: number;
  maxTones: number;
}

export interface ScriptDraftBrief {
  title: string;
  topic: string;
  tones: string[];
  toneNote: string;
  durationMinutes: number;
  hook: string;
  language: string;
}

export interface ScriptDraft {
  draft: string;
  words: number;
  estimatedSeconds: number;
}

export function fetchScriptDraftOptions(): Promise<ScriptDraftOptions> {
  return fetch(`${API_BASE}/script-drafts/options`).then(asJson<ScriptDraftOptions>);
}

export function writeScriptDraft(brief: ScriptDraftBrief): Promise<ScriptDraft> {
  return fetch(`${API_BASE}/script-drafts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(brief),
  }).then(asJson<ScriptDraft>);
}

export function createSession(input: { title: string; script: string; language: string }): Promise<SessionSnapshot> {
  return fetch(`${API_BASE}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  }).then(asJson<SessionSnapshot>);
}

export function fetchSnapshot(sessionId: string): Promise<SessionSnapshot> {
  return fetch(`${API_BASE}/sessions/${sessionId}`).then(asJson<SessionSnapshot>);
}

export function pauseSession(sessionId: string): Promise<{ ok: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/pause`, { method: "POST" }).then(asJson<{ ok: boolean }>);
}

export function continueSession(sessionId: string): Promise<{ ok: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/continue`, { method: "POST" }).then(asJson<{ ok: boolean }>);
}

export function retryVoiceOver(sessionId: string): Promise<{ ok: true; held: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/voice-over/retry`, { method: "POST" }).then(asJson<{ ok: true; held: boolean }>);
}

export function retryDecomposition(sessionId: string): Promise<{ ok: true; held: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/decomposition/retry`, { method: "POST" }).then(asJson<{ ok: true; held: boolean }>);
}

export function retryAssembly(sessionId: string): Promise<{ ok: true; held: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/assembly/retry`, { method: "POST" }).then(asJson<{ ok: true; held: boolean }>);
}

/** adjust-scene-pause (JOS-190) — sets the silence after a scene; resolves with the updated scene, rejects with the sentence or reason. */
export function setScenePause(sessionId: string, sceneId: string, seconds: number): Promise<SceneEventPayload> {
  return fetch(`${API_BASE}/sessions/${sessionId}/scenes/${sceneId}/pause`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds }),
  }).then(asJson<SceneEventPayload>);
}

/** adjust-scene-pause (JOS-190) — assembles a new version of the final video with the stored pause edits. */
export function rebuildFinalVideo(sessionId: string): Promise<{ ok: true; held: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/final-video/rebuild`, { method: "POST" }).then(asJson<{ ok: true; held: boolean }>);
}

/** rebuild-scene (JOS-235) — regenerates a generated scene's image and clip; omitted instructions keep the stored ones. `scope: "clip"` keeps the image (rebuild-scene-clip-only). Rejects with the refusal reason. */
export function rebuildScene(
  sessionId: string,
  sceneId: string,
  instructions: { imageInstruction?: string; videoInstruction?: string; scope?: "clip" },
): Promise<{ ok: true; held: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/scenes/${sceneId}/rebuild`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(instructions),
  }).then(asJson<{ ok: true; held: boolean }>);
}

/** redo-scene-narration (JOS-282) — what reading scenes first to last again would send and cost. Rejects with the refusal reason. */
export function quoteNarrationTake(sessionId: string, firstSceneId: string, lastSceneId: string): Promise<TakeQuote> {
  const query = new URLSearchParams({ firstSceneId, lastSceneId });
  return fetch(`${API_BASE}/sessions/${sessionId}/narration-takes/quote?${query.toString()}`).then(asJson<TakeQuote>);
}

/** Reads scenes first to last again, once, from the session's voice provider. Rejects with the refusal reason. */
export function createNarrationTake(sessionId: string, firstSceneId: string, lastSceneId: string): Promise<{ ok: true; takeId: string }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/narration-takes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ firstSceneId, lastSceneId }),
  }).then(asJson<{ ok: true; takeId: string }>);
}

export function keepNarrationTake(sessionId: string, takeId: string): Promise<{ ok: true }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/narration-takes/${takeId}/keep`, { method: "POST" }).then(asJson<{ ok: true }>);
}

export function discardNarrationTake(sessionId: string, takeId: string): Promise<{ ok: true }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/narration-takes/${takeId}/discard`, { method: "POST" }).then(asJson<{ ok: true }>);
}

/** The four take commands bound to one session, for the session page (redo-scene-narration, JOS-282). */
export function narrationTakeHandlersFor(sessionId: string): NarrationTakeHandlers {
  return {
    quote: (first, last) => quoteNarrationTake(sessionId, first, last),
    create: (first, last) => createNarrationTake(sessionId, first, last),
    keep: (takeId) => keepNarrationTake(sessionId, takeId),
    discard: (takeId) => discardNarrationTake(sessionId, takeId),
  };
}

export function retryScene(sessionId: string, sceneId: string): Promise<{ ok: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/scenes/${sceneId}/retry`, { method: "POST" }).then(asJson<{ ok: boolean }>);
}

export function correctScene(sessionId: string, sceneId: string, instruction: string): Promise<{ ok: boolean }> {
  return fetch(`${API_BASE}/sessions/${sessionId}/scenes/${sceneId}/correct`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ instruction }),
  }).then(asJson<{ ok: boolean }>);
}

/** A result URL in the session payload is a path relative to the API base. */
export function resolveResultUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function eventsUrl(sessionId: string): string {
  return `${API_BASE}/events?sessionId=${encodeURIComponent(sessionId)}`;
}

/** add-observability-telemetry (JOS-199) */
export function getTelemetryConsent(): Promise<TelemetryConsent> {
  return fetch(`${API_BASE}/telemetry/consent`).then(asJson<TelemetryConsent>);
}

export function saveTelemetryConsent(choices: TelemetryChoices): Promise<TelemetryConsent> {
  return fetch(`${API_BASE}/telemetry/consent`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(choices),
  }).then(asJson<TelemetryConsent>);
}

/**
 * cover-error-reporting (JOS-254), design D3 — cut to the backend's caps (so a long error is shortened, not refused) and
 * sent with `keepalive`, so it survives a reload from the fallback. Never throws, and a failed send is not reported:
 * reporting its own failure could loop.
 */
export async function reportFrontendError(kind: FrontendErrorKind, reason: unknown): Promise<void> {
  const error = reason instanceof Error ? reason : undefined;
  const report: FrontendErrorReport = { kind, message: (error ? error.message : String(reason)).slice(0, 1000) };
  if (error?.stack) report.stack = error.stack.slice(0, 8000);
  await fetch(`${API_BASE}/telemetry/frontend-errors`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(report),
    keepalive: true,
  }).then(
    () => undefined,
    () => undefined,
  );
}

export function getAppUpdate(): Promise<AppUpdate> {
  return fetch(`${API_BASE}/app/update`).then(asJson<AppUpdate>);
}

export function getAppVersion(): Promise<AppVersion> {
  return fetch(`${API_BASE}/app/version`).then(asJson<AppVersion>);
}

/** protect-admin-with-password (JOS-173) — why the backend refused an Administrator request (design Decision 3). */
export type AdminDenial = "not-configured" | "password-required" | "wrong-password";

export type AdminAccessResult = { kind: "granted" } | { kind: "denied"; reason: AdminDenial };

/**
 * protect-admin-with-password (JOS-173), design Decision 2 — every Administrator request carries the password as
 * `Authorization: Bearer <password>`; the backend keeps no login state. JOS-171 and JOS-172 call this too. The
 * caller holds the password in memory only; this never stores it.
 */
export function adminFetch(path: string, password: string | undefined, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (password) headers.set("Authorization", `Bearer ${password}`);
  return fetch(`${API_BASE}${path}`, { ...init, headers });
}

const ADMIN_DENIALS: readonly string[] = ["not-configured", "password-required", "wrong-password"];

/** `GET /admin/access`: granted, or the reason it was refused. Any other failure rejects. */
export async function getAdminAccess(password?: string): Promise<AdminAccessResult> {
  const response = await adminFetch("/admin/access", password);
  if (response.ok) return { kind: "granted" };
  const body = (await response.json().catch(() => ({}))) as { reason?: string };
  if (response.status === 401 && body.reason && ADMIN_DENIALS.includes(body.reason)) return { kind: "denied", reason: body.reason as AdminDenial };
  throw new Error(`request failed with ${response.status}`);
}

export type AdminProvidersResult = { kind: "ok"; providers: ProviderView[] } | { kind: "denied" };
export type AdminProviderChangeResult = { kind: "ok"; view: ProviderView } | { kind: "denied" } | { kind: "refused"; selectable: string[] };

/** change-active-provider-from-admin (JOS-171): `GET /admin/providers`. A 401 is `denied`; any other failure rejects. */
export async function getAdminProviders(password: string): Promise<AdminProvidersResult> {
  const response = await adminFetch("/admin/providers", password);
  if (response.status === 401) return { kind: "denied" };
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "ok", providers: ((await response.json()) as { providers: ProviderView[] }).providers };
}

/** `PUT /admin/providers/{stage}`: the stage's new view, a 401 (`denied`), or a 400 naming the selectable ids (`refused`). */
export async function putAdminProvider(password: string, stage: ProviderStage, providerId: string): Promise<AdminProviderChangeResult> {
  const response = await adminFetch(`/admin/providers/${stage}`, password, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerId }),
  });
  if (response.status === 401) return { kind: "denied" };
  if (response.status === 400) {
    const body = (await response.json().catch(() => ({}))) as { selectable?: unknown };
    return { kind: "refused", selectable: Array.isArray(body.selectable) ? (body.selectable as string[]) : [] };
  }
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "ok", view: (await response.json()) as ProviderView };
}

export type ProfilesResult = { kind: "ok"; types: AdapterTypeInfo[]; profiles: ProfileView[] } | { kind: "denied" };
export type ProfileWriteResult =
  | { kind: "ok"; keyCleared?: boolean }
  | { kind: "denied" }
  | { kind: "invalid"; problems: ProfileProblem[] }
  | { kind: "not-found" }
  | { kind: "active"; stage: ProviderStage };
export type ProfileDeleteResult = { kind: "removed" } | { kind: "retired" } | Exclude<ProfileWriteResult, { kind: "ok" } | { kind: "invalid" }>;

/** manage-providers-from-admin (JOS-218): the adapter types and the profiles. A 401 is `denied`; any other failure rejects. */
export async function getProviderProfiles(password: string): Promise<ProfilesResult> {
  const [types, profiles] = await Promise.all([adminFetch("/admin/provider-types", password), adminFetch("/admin/provider-profiles", password)]);
  if (types.status === 401 || profiles.status === 401) return { kind: "denied" };
  if (!types.ok || !profiles.ok) throw new Error(`request failed with ${types.ok ? profiles.status : types.status}`);
  return { kind: "ok", types: ((await types.json()) as { types: AdapterTypeInfo[] }).types, profiles: ((await profiles.json()) as { profiles: ProfileView[] }).profiles };
}

async function writeProfile(response: Response): Promise<ProfileWriteResult> {
  if (response.status === 401) return { kind: "denied" };
  if (response.status === 404) return { kind: "not-found" };
  if (response.status === 400) {
    const body = (await response.json().catch(() => ({}))) as { problems?: unknown; message?: string };
    return { kind: "invalid", problems: Array.isArray(body.problems) ? (body.problems as ProfileProblem[]) : [{ field: "", message: body.message ?? "the request is not valid" }] };
  }
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  const saved = (await response.json().catch(() => ({}))) as { keyCleared?: boolean };
  return saved.keyCleared ? { kind: "ok", keyCleared: true } : { kind: "ok" };
}

export interface ProfileInput {
  label: string;
  parameters: Record<string, unknown>;
  /** Left out to keep the key a profile already has. */
  apiKey?: string;
  /** configurable-video-connector (JOS-219): a new connector reuses the stored key of this one, on the same host. */
  copyKeyFrom?: string;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export async function createProviderProfile(password: string, input: ProfileInput & { stage: ProviderStage; adapterType: string }): Promise<ProfileWriteResult> {
  return writeProfile(await adminFetch("/admin/provider-profiles", password, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(input) }));
}

export async function editProviderProfile(password: string, id: string, input: ProfileInput): Promise<ProfileWriteResult> {
  return writeProfile(await adminFetch(`/admin/provider-profiles/${encodeURIComponent(id)}`, password, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(input) }));
}

export async function deleteProviderProfile(password: string, id: string): Promise<ProfileDeleteResult> {
  const response = await adminFetch(`/admin/provider-profiles/${encodeURIComponent(id)}`, password, { method: "DELETE" });
  if (response.status === 401) return { kind: "denied" };
  if (response.status === 404) return { kind: "not-found" };
  if (response.status === 409) {
    const body = (await response.json().catch(() => ({}))) as { stage: ProviderStage };
    return { kind: "active", stage: body.stage };
  }
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return ((await response.json()) as { result: string }).result === "retired" ? { kind: "retired" } : { kind: "removed" };
}

export type ConnectionTestOutcome = { kind: "denied" } | { kind: "not-found" } | { kind: "charge-not-accepted" } | { kind: "result"; result: ConnectionTestResult };

/** test-provider-connection (JOS-220): `POST /admin/provider-profiles/:id/test`. A 401 is `denied`; any other failure rejects. */
export async function testProviderConnection(password: string, id: string, acceptCharge: boolean): Promise<ConnectionTestOutcome> {
  const response = await adminFetch(`/admin/provider-profiles/${encodeURIComponent(id)}/test`, password, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(acceptCharge ? { acceptCharge } : {}) });
  if (response.status === 401) return { kind: "denied" };
  if (response.status === 404) return { kind: "not-found" };
  if (response.status === 409) return { kind: "charge-not-accepted" };
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "result", result: (await response.json()) as ConnectionTestResult };
}

export type FailedStagesResult = { kind: "ok"; failedStages: FailedStageRow[] } | { kind: "denied" };
export type MoveRefusalReason = "not-found" | "not-failed" | "already-on-active" | "retry-in-progress" | "not-retryable" | "not-usable";
export type MoveStageResult = { kind: "moved" } | { kind: "denied" } | { kind: "refused"; reason: MoveRefusalReason };

/** move-failed-stage-to-active-provider (JOS-172): `GET /admin/failed-stages`. A 401 is `denied`; any other failure rejects. */
export async function getFailedStages(password: string): Promise<FailedStagesResult> {
  const response = await adminFetch("/admin/failed-stages", password);
  if (response.status === 401) return { kind: "denied" };
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "ok", failedStages: ((await response.json()) as { failedStages: FailedStageRow[] }).failedStages };
}

/** `POST /admin/failed-stages/to-active-provider`: moved, a 401 (`denied`), or a refusal with its reason. */
export async function moveFailedStage(password: string, row: Pick<FailedStageRow, "sessionId" | "stage" | "sceneId">): Promise<MoveStageResult> {
  const response = await adminFetch("/admin/failed-stages/to-active-provider", password, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ sessionId: row.sessionId, stage: row.stage, ...(row.sceneId ? { sceneId: row.sceneId } : {}) }),
  });
  if (response.status === 401) return { kind: "denied" };
  if (response.status === 404 || response.status === 409) {
    const body = (await response.json().catch(() => ({}))) as { reason?: MoveRefusalReason };
    return { kind: "refused", reason: body.reason ?? "not-found" };
  }
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "moved" };
}

export type ProviderUsageReportResult = { kind: "ok"; report: ProviderUsageReport } | { kind: "denied" };
export type SessionsReportResult = { kind: "ok"; report: SessionsReport } | { kind: "denied" };
export type SessionScenesReportResult = { kind: "ok"; report: SessionScenesReport } | { kind: "denied" };
export type FailuresReportResult = { kind: "ok"; report: FailuresReport } | { kind: "denied" };
export type ProviderChangesReportResult = { kind: "ok"; report: ProviderChangesReport } | { kind: "denied" };
export type PipelineTimeReportResult = { kind: "ok"; report: PipelineTimeReport } | { kind: "denied" };
export type EstimatedCostReportResult = { kind: "ok"; report: EstimatedCostReport } | { kind: "denied" };

/** A report of the Reports section for the period. A 401 is `denied`; any other failure rejects. */
async function getReport<T>(path: string, password: string, period: ReportPeriod): Promise<{ kind: "ok"; report: T } | { kind: "denied" }> {
  const query = new URLSearchParams();
  if (period.from) query.set("from", period.from);
  if (period.to) query.set("to", period.to);
  const response = await adminFetch(`${path}${query.size ? `?${query}` : ""}`, password);
  if (response.status === 401) return { kind: "denied" };
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "ok", report: (await response.json()) as T };
}

/** report-provider-usage (JOS-223): `GET /admin/reports/provider-usage` for the period. */
export const getProviderUsageReport = (password: string, period: ReportPeriod): Promise<ProviderUsageReportResult> => getReport<ProviderUsageReport>("/admin/reports/provider-usage", password, period);

/** record-phase-instants-and-pipeline-report (JOS-228): `GET /admin/reports/pipeline-time` for the period. */
export const getPipelineTimeReport = (password: string, period: ReportPeriod): Promise<PipelineTimeReportResult> => getReport<PipelineTimeReport>("/admin/reports/pipeline-time", password, period);

/** report-sessions (JOS-225): `GET /admin/reports/sessions` for the period. */
export const getSessionsReport = (password: string, period: ReportPeriod): Promise<SessionsReportResult> => getReport<SessionsReport>("/admin/reports/sessions", password, period);

/** report-sessions (JOS-225): the scenes of one session, `GET /admin/reports/sessions/{sessionId}/scenes`. */
export const getSessionScenesReport = (password: string, sessionId: string): Promise<SessionScenesReportResult> =>
  getReport<SessionScenesReport>(`/admin/reports/sessions/${encodeURIComponent(sessionId)}/scenes`, password, {});
/** report-failures-and-retries (JOS-224): `GET /admin/reports/failures` for the period. */
export const getFailuresReport = (password: string, period: ReportPeriod): Promise<FailuresReportResult> => getReport<FailuresReport>("/admin/reports/failures", password, period);

/** admin-visual-style-prompt (JOS-201) */
export const MAX_VISUAL_STYLE_PROMPT_CHARS = 8000;
export const MAX_REFERENCE_IMAGE_BYTES = 5 * 1024 * 1024;
export const REFERENCE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** The settings, or `denied` for a 401 (the routes sit behind the Administrator gate, JOS-173). Any other failure rejects with the backend's reason. */
export type AppSettingsResult = { kind: "ok"; settings: AppSettings } | { kind: "denied" };

async function settingsAnswer(response: Response): Promise<AppSettingsResult> {
  if (response.status === 401) return { kind: "denied" };
  return { kind: "ok", settings: await asJson<AppSettings>(response) };
}

export async function getAppSettings(password: string): Promise<AppSettingsResult> {
  return settingsAnswer(await adminFetch("/admin/settings", password));
}

export async function saveVisualStylePrompt(password: string, visualStylePrompt: string): Promise<AppSettingsResult> {
  return settingsAnswer(
    await adminFetch("/admin/settings/visual-style-prompt", password, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ visualStylePrompt }) }),
  );
}

export async function uploadReferenceImage(password: string, file: File): Promise<AppSettingsResult> {
  return settingsAnswer(await adminFetch("/admin/settings/reference-image", password, { method: "PUT", headers: { "Content-Type": file.type }, body: file }));
}

export async function deleteReferenceImage(password: string): Promise<{ kind: "removed" } | { kind: "denied" }> {
  const response = await adminFetch("/admin/settings/reference-image", password, { method: "DELETE" });
  if (response.status === 401) return { kind: "denied" };
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "removed" };
}

/** The stored image's bytes: an `<img src>` cannot send the password, so the preview shows them as an object URL. */
export async function getReferenceImage(password: string): Promise<{ kind: "ok"; image: Blob } | { kind: "denied" }> {
  const response = await adminFetch("/admin/settings/reference-image", password);
  if (response.status === 401) return { kind: "denied" };
  if (!response.ok) throw new Error(`request failed with ${response.status}`);
  return { kind: "ok", image: await response.blob() };
}

/** record-provider-changes (JOS-229): `GET /admin/reports/provider-changes` for the period. */
export const getProviderChangesReport = (password: string, period: ReportPeriod): Promise<ProviderChangesReportResult> =>
  getReport<ProviderChangesReport>("/admin/reports/provider-changes", password, period);

/** report-estimated-cost (JOS-227): `GET /admin/reports/estimated-cost` for the period. */
export const getEstimatedCostReport = (password: string, period: ReportPeriod): Promise<EstimatedCostReportResult> =>
  getReport<EstimatedCostReport>("/admin/reports/estimated-cost", password, period);
