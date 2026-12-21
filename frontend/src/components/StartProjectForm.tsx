import { useEffect, useState, type FormEvent } from "react";
import type { ScriptDraft, ScriptDraftBrief, ScriptDraftOptions } from "../api/client";
import { estimateScript, formatEstimate } from "../scriptEstimate";

const SCRIPT_ESTIMATE_ID = "project-script-estimate";

export interface StartProjectValues {
  title: string;
  script: string;
  language: string;
}

export interface SupportedLanguage {
  code: string;
  label: string;
}

/** script-brief-draft (JOS-285) — the writer behind the optional brief; the form takes it as a prop, as the narration panel does. */
export interface ScriptDraftApi {
  loadOptions: () => Promise<ScriptDraftOptions>;
  write: (brief: ScriptDraftBrief) => Promise<ScriptDraft>;
}

interface Props {
  /** When given, the form offers the optional brief that writes a draft into the script box. */
  scriptDraft?: ScriptDraftApi;
  onStart: (values: StartProjectValues) => void;
  /** Fetched from the backend's `GET /languages` (App.tsx), never a second
   * hardcoded copy (start-video-project, JOS-134, Decision 5) — one source
   * of truth for the supported list, avoiding the two drifting apart. */
  languages: SupportedLanguage[];
  submitting?: boolean;
  /** A refused or failed submission, shown inside the card, above the button that submits it. */
  error?: string;
}

/** PRD §4.1, AC01 — title, script, and a language selector limited to the
 * hardcoded list; a project cannot start without a language.
 *
 * redesign-visual-design (JOS-198), Decision 4 — one card under a short heading; labels and the form's name
 * are unchanged. */
export function StartProjectForm({ onStart, languages, submitting, error, scriptDraft }: Props) {
  const [title, setTitle] = useState("");
  const [script, setScript] = useState("");
  const [language, setLanguage] = useState("");

  // script-brief-draft (JOS-285) — the brief is optional; the title, the language and the script box are the form's own.
  const [options, setOptions] = useState<ScriptDraftOptions | undefined>(undefined);
  const [topic, setTopic] = useState("");
  const [tones, setTones] = useState<string[]>([]);
  const [toneNote, setToneNote] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("8");
  const [hook, setHook] = useState("");
  const [writing, setWriting] = useState(false);
  const [confirmingReplace, setConfirmingReplace] = useState(false);
  const [draftError, setDraftError] = useState<string | undefined>(undefined);
  useEffect(() => {
    scriptDraft?.loadOptions().then(setOptions).catch(() => setOptions(undefined));
  }, [scriptDraft]);

  const minutes = Number(durationMinutes);
  const canWriteDraft =
    options !== undefined &&
    title.trim().length > 0 &&
    topic.trim().length > 0 &&
    language.length > 0 &&
    tones.length > 0 &&
    Number.isInteger(minutes) &&
    minutes >= options.minMinutes &&
    minutes <= options.maxMinutes;

  function toggleTone(id: string) {
    setTones((current) => (current.includes(id) ? current.filter((tone) => tone !== id) : [...current, id]));
  }

  async function handleWriteDraft() {
    if (!scriptDraft || !canWriteDraft) return;
    if (script.trim().length > 0 && !confirmingReplace) {
      setConfirmingReplace(true);
      return;
    }
    setConfirmingReplace(false);
    setWriting(true);
    setDraftError(undefined);
    try {
      const written = await scriptDraft.write({ title: title.trim(), topic: topic.trim(), tones, toneNote: toneNote.trim(), durationMinutes: minutes, hook: hook.trim(), language });
      setScript(written.draft);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : String(err));
    } finally {
      setWriting(false);
    }
  }

  // show-script-word-count (JOS-236) — derived on every render, so it is current while typing.
  const estimate = estimateScript(script);
  const canSubmit = title.trim().length > 0 && script.trim().length > 0 && language.length > 0;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    onStart({ title, script, language });
  }

  return (
    <div className="start">
      <div className="start-head pop">
        <h1>Turn a script into a narrated video</h1>
        <p>
          Paste your script and pick the narration language. Vid4You records the voice-over, splits it into scenes, and generates an image
          and a clip for each.
        </p>
      </div>
      <form onSubmit={handleSubmit} aria-label="Start a project" className="start-form card pop">
        <div className="field">
          <label htmlFor="project-title">Title</label>
          <input id="project-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        {scriptDraft && options && (
          <fieldset className="brief" aria-label="Brief">
            <legend>Describe the video (optional)</legend>
            <p className="field-hint">Fill this in and the AI writer drafts the script for you, or skip it and paste your own below.</p>
            <div className="field">
              <label htmlFor="brief-topic">Topic</label>
              <textarea id="brief-topic" value={topic} onChange={(e) => setTopic(e.target.value)} rows={2} maxLength={1000} />
            </div>
            <div className="field" role="group" aria-label="Tone">
              <span className="field-label">Tone (pick up to {options.maxTones})</span>
              {options.tones.map((tone) => (
                <label key={tone.id} className="check">
                  <input
                    type="checkbox"
                    checked={tones.includes(tone.id)}
                    disabled={!tones.includes(tone.id) && tones.length >= options.maxTones}
                    onChange={() => toggleTone(tone.id)}
                  />
                  {tone.label}
                </label>
              ))}
            </div>
            <div className="field">
              <label htmlFor="brief-tone-note">Tone note (optional)</label>
              <input id="brief-tone-note" value={toneNote} onChange={(e) => setToneNote(e.target.value)} maxLength={300} />
            </div>
            <div className="field">
              <label htmlFor="brief-duration">Duration (minutes)</label>
              <input
                id="brief-duration"
                type="number"
                min={options.minMinutes}
                max={options.maxMinutes}
                step={1}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="brief-hook">Hook (optional)</label>
              <textarea id="brief-hook" value={hook} onChange={(e) => setHook(e.target.value)} rows={2} maxLength={1000} />
              <p className="field-hint">Leave it empty and the writer invents one.</p>
            </div>
            {draftError && (
              <p role="alert" className="form-error">
                {draftError}
              </p>
            )}
            <div className="form-actions">
              <button type="button" disabled={!canWriteDraft || writing} onClick={() => void handleWriteDraft()}>
                {writing ? "Writing the draft…" : confirmingReplace ? "Replace the script with a new draft?" : "Write draft"}
              </button>
            </div>
            <p className="field-hint">A draft uses the AI writer and costs money.</p>
          </fieldset>
        )}
        <div className="field">
          <label htmlFor="project-script">Script</label>
          <textarea
            id="project-script"
            value={script}
            onChange={(e) => setScript(e.target.value)}
            rows={8}
            aria-describedby={estimate ? SCRIPT_ESTIMATE_ID : undefined}
          />
          {estimate && (
            <p id={SCRIPT_ESTIMATE_ID} className="field-hint">
              {formatEstimate(estimate)}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="project-language">Language</label>
          <select id="project-language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">Select a language</option>
            {languages.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="submit" className="primary large" disabled={!canSubmit || submitting}>
            Start project
          </button>
        </div>
      </form>
    </div>
  );
}
