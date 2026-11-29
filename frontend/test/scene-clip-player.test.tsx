import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SceneList } from "../src/components/SceneList";
import { SceneRow } from "../src/components/SceneRow";
import { API_BASE } from "../src/api/client";
import type { SceneEventPayload } from "../src/types";

// watch-scene-clips (JOS-281) — the scene card plays a stored clip with Play, Pause and Stop; one clip at a time;
// nothing is downloaded before Play (design Decisions 4-6).
// polish-scene-and-admin-ui, design Decisions 1-2 — Play and Pause are one icon button named after what it does next;
// Stop is shown only once the clip has left its start, and brings the poster back with load().

function makeScene(overrides: Partial<SceneEventPayload>): SceneEventPayload {
  return {
    type: "scene",
    sessionId: "s1",
    sceneId: overrides.sceneId ?? `scene-${overrides.index ?? 1}`,
    index: overrides.index ?? 1,
    state: "chunk-complete",
    stages: {},
    instruction: "",
    updatedAt: "2026-11-26T00:00:00.000Z",
    ...overrides,
  };
}

const imageUrl = (index: number) => `/sessions/s1/scenes/scene-${index}/image`;
const clipUrl = (index: number) => `/sessions/s1/scenes/scene-${index}/clip`;
const withClip = (index: number, overrides: Partial<SceneEventPayload> = {}) =>
  makeScene({ index, result: { imageUrl: imageUrl(index), videoUrl: clipUrl(index) }, ...overrides });
const noop = async () => {};
const props = { onRetry: noop, onCorrect: noop };

// jsdom has no media playback: play() and pause() fire the events a browser would, and currentTime is a plain value.
let playResult: () => Promise<void>;
let playSpy: ReturnType<typeof vi.spyOn>;
let pauseSpy: ReturnType<typeof vi.spyOn>;
let loadSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  playResult = () => Promise.resolve();
  playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    const result = playResult();
    result.then(() => this.dispatchEvent(new Event("play")), () => {});
    return result;
  });
  pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
  let time = 0;
  // A real load() rewinds and shows the poster again.
  loadSpy = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {
    time = 0;
  });
  Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
    configurable: true,
    get: () => time,
    set: (value: number) => {
      time = value;
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (HTMLMediaElement.prototype as Partial<HTMLMediaElement>).currentTime;
});

const clip = (index: number) => screen.getByLabelText<HTMLVideoElement>(`Scene ${index} clip`);
const button = (action: "Play" | "Pause" | "Stop", index: number) => screen.getByRole("button", { name: `${action} scene ${index} clip` });
const queryButton = (action: "Play" | "Pause" | "Stop", index: number) => screen.queryByRole("button", { name: `${action} scene ${index} clip` });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("The scene card shows a stored clip (JOS-281)", () => {
  it("shows the clip and an icon-only Play on the collapsed card, with no Pause or Stop, loading nothing before Play", () => {
    render(<SceneRow scene={withClip(2)} {...props} />);

    const video = clip(2);
    expect(video.tagName).toBe("VIDEO");
    expect(video).toHaveAttribute("src", `${API_BASE}${clipUrl(2)}`);
    expect(video).toHaveAttribute("poster", `${API_BASE}${imageUrl(2)}`);
    expect(video).toHaveAttribute("preload", "none");
    expect(video).not.toHaveAttribute("controls");
    expect(button("Play", 2)).toHaveAttribute("title", "Play");
    expect(button("Play", 2).textContent).toBe("");
    expect(queryButton("Pause", 2)).not.toBeInTheDocument();
    expect(queryButton("Stop", 2)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View scene 2 details" })).toHaveAttribute("aria-expanded", "false");
  });

  it("shows no player and no buttons for a scene without a stored clip", () => {
    render(<SceneRow scene={makeScene({ index: 2, state: "video-generating", result: { imageUrl: imageUrl(2) } })} {...props} />);

    expect(screen.queryByLabelText("Scene 2 clip")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /scene 2 clip/ })).not.toBeInTheDocument();
  });

  it("keeps exactly one player for the scene when its details are expanded", async () => {
    render(<SceneRow scene={withClip(2)} {...props} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "View scene 2 details" }));

    expect(screen.getAllByLabelText("Scene 2 clip")).toHaveLength(1);
    expect(button("Play", 2)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Scene 2 image" })).not.toBeInTheDocument(); // polish-scene-and-admin-ui: one picture
  });

  it("adds the player when a live update brings the clip, without a reload", () => {
    const { rerender } = render(<SceneList {...props} scenes={[makeScene({ index: 2, state: "video-generating", result: { imageUrl: imageUrl(2) } })]} />);
    expect(screen.queryByLabelText("Scene 2 clip")).not.toBeInTheDocument();

    rerender(<SceneList {...props} scenes={[withClip(2)]} />);

    expect(within(screen.getByRole("listitem", { name: "Scene 2" })).getByLabelText("Scene 2 clip")).toBeInTheDocument();
  });
});

describe("Play, Pause and Stop (JOS-281)", () => {
  it("plays, pauses keeping the position, and resumes from it", async () => {
    const user = userEvent.setup();
    render(<SceneRow scene={withClip(2)} {...props} />);
    expect(queryButton("Stop", 2)).not.toBeInTheDocument();

    await user.click(button("Play", 2));
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(queryButton("Play", 2)).not.toBeInTheDocument();
    expect(button("Pause", 2)).toHaveAttribute("title", "Pause");
    expect(button("Stop", 2)).toHaveAttribute("title", "Stop");

    clip(2).currentTime = 3;
    fireEvent.timeUpdate(clip(2));
    await user.click(button("Pause", 2));
    expect(clip(2).currentTime).toBe(3);
    expect(queryButton("Pause", 2)).not.toBeInTheDocument();
    expect(button("Stop", 2)).toBeInTheDocument(); // paused away from the start

    await user.click(button("Play", 2));
    expect(playSpy).toHaveBeenCalledTimes(2);
    expect(clip(2).currentTime).toBe(3);
  });

  it("stops, returns to the start showing the poster, hides Stop and keeps the focus on Play", async () => {
    const user = userEvent.setup();
    render(<SceneRow scene={withClip(2)} {...props} />);
    await user.click(button("Play", 2));
    clip(2).currentTime = 4;
    fireEvent.timeUpdate(clip(2));

    await user.click(button("Stop", 2));

    expect(pauseSpy).toHaveBeenCalled();
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(clip(2).currentTime).toBe(0);
    expect(button("Play", 2)).toHaveFocus();
    expect(queryButton("Pause", 2)).not.toBeInTheDocument();
    expect(queryButton("Stop", 2)).not.toBeInTheDocument();
  });

  it("leaves the playing state on Stop even though load() drops the queued pause event, as a browser does", async () => {
    const user = userEvent.setup();
    render(<SceneRow scene={withClip(2)} {...props} />);
    await user.click(button("Play", 2));
    pauseSpy.mockImplementation(() => {}); // the "pause" event is queued, then discarded by load()

    await user.click(button("Stop", 2));

    expect(button("Play", 2)).toBeInTheDocument();
    expect(queryButton("Stop", 2)).not.toBeInTheDocument();
  });

  it("is ready to play again when the clip ends, keeping Stop until it is pressed", async () => {
    render(<SceneRow scene={withClip(2)} {...props} />);
    await userEvent.setup().click(button("Play", 2));

    fireEvent.ended(clip(2));

    expect(button("Play", 2)).toBeEnabled();
    expect(queryButton("Pause", 2)).not.toBeInTheDocument();
    expect(button("Stop", 2)).toBeInTheDocument();
  });

  it("works from the keyboard", async () => {
    const user = userEvent.setup();
    render(<SceneRow scene={withClip(2)} {...props} />);
    button("Play", 2).focus();

    await user.keyboard("{Enter}");

    expect(playSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Only one scene clip plays at a time (JOS-281)", () => {
  it("pauses the playing clip, keeping its position, when another one starts", async () => {
    const user = userEvent.setup();
    render(<SceneList {...props} scenes={[withClip(1), withClip(2)]} />);
    await user.click(button("Play", 1));
    const first = clip(1);
    const pauseFirst = vi.spyOn(first, "pause");

    await user.click(button("Play", 2));

    expect(pauseFirst).toHaveBeenCalledTimes(1);
    expect(button("Play", 1)).toBeInTheDocument();
    expect(button("Pause", 2)).toBeInTheDocument();
  });
});

describe("A clip that cannot be played (JOS-281)", () => {
  it("says so when the player reports an error, and Play stays available", async () => {
    render(<SceneRow scene={withClip(2)} {...props} />);

    fireEvent.error(clip(2));

    expect(screen.getByRole("status")).toHaveTextContent("Scene 2 clip could not be played.");
    expect(button("Play", 2)).toBeEnabled();
  });

  it("says so when the browser refuses to play, but not when a pause interrupts the start", async () => {
    const user = userEvent.setup();
    render(<SceneRow scene={withClip(2)} {...props} />);

    playResult = () => Promise.reject(new DOMException("interrupted", "AbortError"));
    await user.click(button("Play", 2));
    await settle();
    expect(screen.queryByText("Scene 2 clip could not be played.")).not.toBeInTheDocument();

    playResult = () => Promise.reject(new DOMException("blocked", "NotAllowedError"));
    await user.click(button("Play", 2));
    await settle();
    expect(screen.getByRole("status")).toHaveTextContent("Scene 2 clip could not be played.");
  });
});

describe("A rebuilt scene (JOS-281)", () => {
  it("loads the new clip from the start, not playing", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SceneRow scene={withClip(2)} {...props} />);
    await user.click(button("Play", 2));
    clip(2).currentTime = 3;
    fireEvent.timeUpdate(clip(2));
    await user.click(button("Pause", 2));

    rerender(<SceneRow scene={withClip(2, { result: { imageUrl: `${imageUrl(2)}?r=1`, videoUrl: `${clipUrl(2)}?r=1` } })} {...props} />);

    expect(clip(2)).toHaveAttribute("src", `${API_BASE}${clipUrl(2)}?r=1`);
    expect(button("Play", 2)).toBeEnabled();
    expect(queryButton("Pause", 2)).not.toBeInTheDocument();
    expect(queryButton("Stop", 2)).not.toBeInTheDocument();
  });
});

describe("Two quick Plays (JOS-281)", () => {
  it("pauses the first clip even if it has not started playing yet", async () => {
    const user = userEvent.setup();
    render(<SceneList {...props} scenes={[withClip(1), withClip(2)]} />);
    playResult = () => new Promise(() => {}); // still loading
    await user.click(button("Play", 1));
    const pauseFirst = vi.spyOn(clip(1), "pause");

    await user.click(button("Play", 2));

    expect(pauseFirst).toHaveBeenCalledTimes(1);
  });
});

// watch-scene-clips, spec "Every scene card shows its scene number" — the number no longer lives on the thumbnail,
// which the clip player replaces.
describe("the scene number on the card", () => {
  it.each([
    ["before its image", makeScene({ index: 4, state: "image-generating" })],
    ["with its image", makeScene({ index: 4, state: "image-complete", result: { imageUrl: imageUrl(4) } })],
    ["with its clip", withClip(4)],
  ])("shows Scene 4 %s", (_label, scene) => {
    render(<SceneRow scene={scene} {...props} />);
    expect(within(screen.getByRole("listitem", { name: "Scene 4" })).getByText("Scene 4")).toBeInTheDocument();
  });

  it("still shows Scene 4 once the card is expanded", async () => {
    render(<SceneRow scene={withClip(4)} {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "View scene 4 details" }));
    expect(within(screen.getByRole("listitem", { name: "Scene 4" })).getByText("Scene 4")).toBeInTheDocument();
  });
});

// open-scene-from-card — the whole scene card opens and closes its details; its controls and forms keep their meaning.
describe("Clicking the scene card opens and closes its details", () => {
  const toggle = (index: number) => screen.getByRole("button", { name: new RegExp(`scene ${index} details`) });

  it("opens the details from anywhere on the collapsed card, and closes them from anywhere on the open card", async () => {
    const user = userEvent.setup();
    render(<SceneRow scene={withClip(2, { prompt: "A lighthouse at dawn" })} {...props} />);

    await user.click(clip(2));
    expect(toggle(2)).toHaveAttribute("aria-expanded", "true");

    await user.click(screen.getByText("A lighthouse at dawn"));
    expect(toggle(2)).toHaveAttribute("aria-expanded", "false");
  });

  it("plays the clip without opening the details when Play is clicked on the card", async () => {
    render(<SceneRow scene={withClip(2)} {...props} />);

    await userEvent.setup().click(button("Play", 2));

    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(toggle(2)).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps the details open while the User works in a form inside them", async () => {
    const user = userEvent.setup();
    render(<SceneRow scene={withClip(2)} {...props} onRebuild={noop} />);
    await user.click(toggle(2));
    await user.click(screen.getByRole("button", { name: "Rebuild scene 2" }));

    await user.click(screen.getByRole("form", { name: "Rebuild scene 2" }));
    await user.click(screen.getByLabelText("IMAGE instruction for scene 2"));

    expect(toggle(2)).toHaveAttribute("aria-expanded", "true");
  });

  it("shows no visible Details link on the card", () => {
    render(<SceneRow scene={withClip(2)} {...props} />);

    expect(toggle(2)).toHaveClass("visually-hidden");
  });
});
