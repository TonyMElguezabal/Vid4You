import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SceneRow } from "../src/components/SceneRow";
import type { SceneEventPayload } from "../src/types";

// show-scene-version, spec scene-rebuild "A rebuilt scene shows its version" — design Decision 3.

function makeScene(overrides: Partial<SceneEventPayload> = {}): SceneEventPayload {
  return {
    type: "scene",
    sessionId: "s1",
    sceneId: "scene-4",
    index: 4,
    state: "chunk-complete",
    stages: {},
    instruction: "",
    imageInstruction: "A lighthouse at dusk",
    videoInstruction: "Slow pan across the sea",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

const noop = async () => {};
const renderRow = (scene: SceneEventPayload) => render(<SceneRow scene={scene} onRetry={noop} onCorrect={noop} onRebuild={noop} />);
const card = () => screen.getByRole("listitem", { name: "Scene 4" });
const sceneNumber = () => card().querySelector(".scene-number")!;

describe("the scene version counter", () => {
  it("is not shown for a scene that was never rebuilt", () => {
    renderRow(makeScene());

    expect(card().querySelector(".scene-version")).toBeNull();
    expect(within(card()).queryByText(/Version/)).toBeNull();
  });

  it("shows (2) after Scene 4, in the same block as the scene number", () => {
    renderRow(makeScene({ version: 2 }));

    expect(sceneNumber().textContent).toBe("Scene 4(2)Version 2");
    expect(within(sceneNumber() as HTMLElement).getByText("(2)")).toBeInTheDocument();
  });

  it("is read as Version 2, and (2) is hidden from assistive technology", () => {
    renderRow(makeScene({ version: 2 }));

    expect(within(card()).getByText("(2)")).toHaveAttribute("aria-hidden", "true");
    expect(within(card()).getByText("Version 2")).toHaveClass("visually-hidden");
  });

  it("shows on a closed card, an open one, and a failed one", async () => {
    const { unmount } = renderRow(makeScene({ version: 3 }));
    expect(within(card()).getByText("(3)")).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("button", { name: "View scene 4 details" }));
    expect(within(card()).getByText("(3)")).toBeInTheDocument();
    unmount();

    renderRow(makeScene({ version: 3, state: "failed", affectedStage: "video", errorCause: "clip failed" }));
    expect(within(card()).getByText("(3)")).toBeInTheDocument();
  });

  it("appears when a live update adds the version, without a reload", () => {
    const { rerender } = renderRow(makeScene());
    expect(within(card()).queryByText("(2)")).toBeNull();

    rerender(<SceneRow scene={makeScene({ state: "submitted", version: 2 })} onRetry={noop} onCorrect={noop} onRebuild={noop} />);

    expect(within(card()).getByText("(2)")).toBeInTheDocument();
  });
});
