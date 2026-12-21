import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StartProjectForm, type ScriptDraftApi } from "../src/components/StartProjectForm";

// script-brief-draft (JOS-285), group 4 — the optional brief above the script box.

const LANGUAGES = [{ code: "en", label: "English" }, { code: "es", label: "Spanish" }];
const OPTIONS = {
  tones: [
    { id: "calm-teacher", label: "calm teacher" },
    { id: "storyteller", label: "storyteller" },
    { id: "urgent-direct", label: "urgent and direct" },
    { id: "humorous", label: "humorous" },
    { id: "motivational", label: "motivational" },
  ],
  minMinutes: 2,
  maxMinutes: 20,
  maxTones: 3,
};
const DRAFT = { draft: "A hook line.\n\nA second paragraph here.", words: 300, estimatedSeconds: 120 };

function setup(overrides: Partial<ScriptDraftApi> = {}) {
  const api: ScriptDraftApi = {
    loadOptions: vi.fn().mockResolvedValue(OPTIONS),
    write: vi.fn().mockResolvedValue(DRAFT),
    ...overrides,
  };
  const onStart = vi.fn();
  const user = userEvent.setup();
  render(<StartProjectForm onStart={onStart} languages={LANGUAGES} scriptDraft={api} />);
  return { api, onStart, user };
}

async function fillBrief(user: ReturnType<typeof userEvent.setup>, tones: string[] = ["calm teacher"]) {
  await user.type(screen.getByLabelText("Title"), "Why retiring early backfires");
  await user.selectOptions(screen.getByLabelText("Language"), "en");
  await user.type(await screen.findByLabelText("Topic"), "People who lose purpose after retiring");
  for (const tone of tones) await user.click(await screen.findByRole("checkbox", { name: tone }));
}

const writeButton = () => screen.getByRole("button", { name: /write draft|replace/i });

describe("The brief section", () => {
  it("offers the tones and the duration bounds from the backend", async () => {
    setup();

    expect(await screen.findByRole("checkbox", { name: "urgent and direct" })).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    const duration = screen.getByLabelText("Duration (minutes)");
    expect(duration).toHaveAttribute("min", "2");
    expect(duration).toHaveAttribute("max", "20");
  });

  it("states that a draft uses the AI writer and costs money", async () => {
    setup();
    expect(await screen.findByText(/uses the AI writer and costs money/i)).toBeInTheDocument();
  });

  it("lets the User mix up to three tones", async () => {
    const { user } = setup();
    await fillBrief(user, ["calm teacher", "humorous", "storyteller"]);

    expect(screen.getByRole("checkbox", { name: "calm teacher" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "humorous" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "motivational" })).toBeDisabled();
  });

  it("is absent when no writer is offered", () => {
    render(<StartProjectForm onStart={vi.fn()} languages={LANGUAGES} />);
    expect(screen.queryByRole("button", { name: /write draft/i })).not.toBeInTheDocument();
  });
});

describe("Write draft", () => {
  it("is disabled until the title, topic, language and a tone are filled in", async () => {
    const { user } = setup();
    await screen.findByLabelText("Topic");
    expect(writeButton()).toBeDisabled();

    await fillBrief(user);
    expect(writeButton()).toBeEnabled();
  });

  it("sends the brief and puts the draft in the script box with its estimate", async () => {
    const { api, user } = setup();
    await fillBrief(user, ["calm teacher", "humorous"]);
    await user.clear(screen.getByLabelText("Duration (minutes)"));
    await user.type(screen.getByLabelText("Duration (minutes)"), "8");
    await user.type(screen.getByLabelText("Hook (optional)"), "What if retiring cost you purpose?");
    await user.type(screen.getByLabelText("Tone note (optional)"), "dry wit");

    await user.click(writeButton());

    await waitFor(() => expect(screen.getByLabelText("Script")).toHaveValue(DRAFT.draft));
    expect(api.write).toHaveBeenCalledWith({
      title: "Why retiring early backfires",
      topic: "People who lose purpose after retiring",
      tones: ["calm-teacher", "humorous"],
      toneNote: "dry wit",
      durationMinutes: 8,
      hook: "What if retiring cost you purpose?",
      language: "en",
    });
    // The existing estimate is derived from the text now in the box (7 words).
    expect(screen.getByText(/7 words · Estimated video duration ~0:03/)).toBeInTheDocument();
  });

  it("is disabled while a draft is being written", async () => {
    let finish: (value: typeof DRAFT) => void = () => undefined;
    const { user } = setup({ write: vi.fn().mockReturnValue(new Promise((resolve) => { finish = resolve; })) });
    await fillBrief(user);

    await user.click(writeButton());
    expect(screen.getByRole("button", { name: /writing/i })).toBeDisabled();

    finish(DRAFT);
    await waitFor(() => expect(writeButton()).toBeEnabled());
  });

  it("asks for confirmation before replacing text, and replaces it on the second click", async () => {
    const { api, user } = setup();
    await fillBrief(user);
    await user.type(screen.getByLabelText("Script"), "My own script.");

    await user.click(writeButton());
    expect(api.write).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Script")).toHaveValue("My own script.");

    await user.click(screen.getByRole("button", { name: /replace.*script/i }));
    await waitFor(() => expect(screen.getByLabelText("Script")).toHaveValue(DRAFT.draft));
    expect(api.write).toHaveBeenCalledTimes(1);
  });

  it("shows a refusal and keeps the script box as it was", async () => {
    const { user } = setup({ write: vi.fn().mockRejectedValue(new Error("The script writer needs ANTHROPIC_KEY.")) });
    await fillBrief(user);
    await user.type(screen.getByLabelText("Script"), "My own script.");

    await user.click(writeButton());
    await user.click(screen.getByRole("button", { name: /replace.*script/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ANTHROPIC_KEY");
    expect(screen.getByLabelText("Script")).toHaveValue("My own script.");
  });
});

describe("Pasting without a brief", () => {
  it("starts the project with only the title, the script and the language", async () => {
    const { api, onStart, user } = setup();
    await user.type(screen.getByLabelText("Title"), "A title");
    await user.type(screen.getByLabelText("Script"), "A pasted script.");
    await user.selectOptions(screen.getByLabelText("Language"), "es");

    await user.click(screen.getByRole("button", { name: "Start project" }));

    expect(onStart).toHaveBeenCalledWith({ title: "A title", script: "A pasted script.", language: "es" });
    expect(api.write).not.toHaveBeenCalled();
  });
});
