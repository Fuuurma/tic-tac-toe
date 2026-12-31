"@vitest-environment jsdom";

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GameStatus, GameVariants } from "@/game/constants";
import type { GameState, Move } from "@/game/logic";
import { encodeReplayCode } from "@/lib/replayCode";
import { projectReplayStates, readReplayLink } from "@/lib/replayLink";
import { ReplayTheater } from "./replayTheater";

afterEach(cleanup);

const place = (to: number) => ({ from: null as number | null, to });

const VANISH_EVICTION = [
  place(0),
  place(4),
  place(8),
  place(2),
  place(6),
  place(3),
  place(7),
];

const cellLabel = (index: number) => {
  const cells = screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-label")?.startsWith("Row "));
  return cells[index]?.getAttribute("aria-label");
};

const statesFor = (moves: readonly Move[]): GameState[] => {
  const states = projectReplayStates(GameVariants.VANISH, moves);
  if (states === null) throw new Error("expected replay states");
  return states;
};

const setup = (states: GameState[] = statesFor(VANISH_EVICTION)) => {
  const onExit = vi.fn();
  render(
    <ReplayTheater variant={GameVariants.VANISH} states={states} onExit={onExit} />,
  );
  return { onExit };
};

describe("ReplayTheater", () => {
  it("starts at ply 0 with previous disabled and next enabled", () => {
    setup();

    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous step" })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByRole("button", { name: "Next step" })).toHaveProperty(
      "disabled",
      false,
    );
    expect(cellLabel(0)).toContain("Row 1 column 1, empty");
  });

  it("steps forward through the eviction ply and back", () => {
    setup();
    const next = screen.getByRole("button", { name: "Next step" });
    const previous = screen.getByRole("button", { name: "Previous step" });

    for (let ply = 1; ply <= 6; ply += 1) {
      fireEvent.click(next);
      expect(screen.getByText(`Step ${ply} of 7`)).toBeTruthy();
    }
    expect(cellLabel(0)).toContain("occupied by X");
    expect(cellLabel(7)).toContain("empty");

    fireEvent.click(next);
    expect(screen.getByText("Step 7 of 7")).toBeTruthy();
    expect(cellLabel(0)).toContain("empty");
    expect(cellLabel(7)).toContain("occupied by X");
    expect(next).toHaveProperty("disabled", true);
    expect(previous).toHaveProperty("disabled", false);

    fireEvent.click(previous);
    expect(screen.getByText("Step 6 of 7")).toBeTruthy();
    expect(cellLabel(0)).toContain("occupied by X");
    expect(cellLabel(7)).toContain("empty");
    expect(next).toHaveProperty("disabled", false);
  });

  it("returns to the lobby from the exit control", () => {
    const { onExit } = setup();

    fireEvent.click(screen.getByRole("button", { name: "Back to lobby" }));

    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("jumps to the last ply and back to the first", () => {
    setup();
    const first = screen.getByRole("button", { name: "First step" });
    const last = screen.getByRole("button", { name: "Last step" });

    expect(first).toHaveProperty("disabled", true);
    expect(last).toHaveProperty("disabled", false);

    fireEvent.click(last);
    expect(screen.getByText("Step 7 of 7")).toBeTruthy();
    expect(last).toHaveProperty("disabled", true);
    expect(first).toHaveProperty("disabled", false);

    fireEvent.click(first);
    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    expect(first).toHaveProperty("disabled", true);
    expect(last).toHaveProperty("disabled", false);
    expect(cellLabel(0)).toContain("Row 1 column 1, empty");
  });

  it("exposes first and last as native buttons a keyboard can reach and activate", () => {
    setup();
    const first = screen.getByRole("button", { name: "First step" });
    const last = screen.getByRole("button", { name: "Last step" });

    expect(first.tagName).toBe("BUTTON");
    expect(last.tagName).toBe("BUTTON");

    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    last.focus();
    expect(document.activeElement).toBe(last);
    fireEvent.click(last);
    expect(screen.getByText("Step 7 of 7")).toBeTruthy();

    first.focus();
    expect(document.activeElement).toBe(first);
    fireEvent.click(first);
    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
  });

  it("announces the winner only while the final ply is shown", () => {
    setup();

    expect(screen.queryByText("Player X wins!")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.queryByText("Player X wins!")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Last step" }));
    expect(screen.getByText("Player X wins!")).toBeTruthy();
    expect(screen.getByText("Step 7 of 7").getAttribute("aria-live")).toBe("polite");

    fireEvent.click(screen.getByRole("button", { name: "Previous step" }));
    expect(screen.queryByText("Player X wins!")).toBeNull();
  });

  it("announces a draw on the final ply of a completed game without a winner", () => {
    const states = statesFor(VANISH_EVICTION).map((state, index, all) =>
      index === all.length - 1
        ? {
            ...state,
            winner: null,
            winningCombination: null,
            gameStatus: GameStatus.COMPLETED,
          }
        : state,
    );
    setup(states);

    fireEvent.click(screen.getByRole("button", { name: "Last step" }));

    expect(screen.getByText("It's a draw.")).toBeTruthy();
    expect(screen.queryByText(/wins!/)).toBeNull();
  });

  it("shows no result line while the replay is still in progress", () => {
    setup(statesFor(VANISH_EVICTION.slice(0, 3)));

    fireEvent.click(screen.getByRole("button", { name: "Last step" }));

    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    expect(screen.queryByText(/wins!/)).toBeNull();
    expect(screen.queryByText("It's a draw.")).toBeNull();
  });

  it("steps one ply per arrow key and clamps at the first and last ply", () => {
    setup();
    const next = screen.getByRole("button", { name: "Next step" });
    const previous = screen.getByRole("button", { name: "Previous step" });

    expect(fireEvent.keyDown(window, { key: "ArrowLeft" })).toBe(false);
    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    expect(previous).toHaveProperty("disabled", true);

    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(false);
    expect(screen.getByText("Step 1 of 7")).toBeTruthy();
    expect(cellLabel(0)).toContain("occupied by X");
    expect(next).toHaveProperty("disabled", false);

    for (let ply = 2; ply <= 7; ply += 1) {
      fireEvent.keyDown(window, { key: "ArrowRight" });
      expect(screen.getByText(`Step ${ply} of 7`)).toBeTruthy();
    }
    expect(next).toHaveProperty("disabled", true);
    expect(cellLabel(0)).toContain("empty");
    expect(cellLabel(7)).toContain("occupied by X");

    expect(fireEvent.keyDown(window, { key: "ArrowRight" })).toBe(false);
    expect(screen.getByText("Step 7 of 7")).toBeTruthy();

    expect(fireEvent.keyDown(window, { key: "ArrowLeft" })).toBe(false);
    expect(screen.getByText("Step 6 of 7")).toBeTruthy();
    expect(cellLabel(0)).toContain("occupied by X");
    expect(cellLabel(7)).toContain("empty");
    expect(next).toHaveProperty("disabled", false);
  });

  it("jumps to the first and last ply with Home and End", () => {
    setup();
    const first = screen.getByRole("button", { name: "First step" });
    const last = screen.getByRole("button", { name: "Last step" });

    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 1 of 7")).toBeTruthy();

    fireEvent.keyDown(window, { key: "End" });
    expect(screen.getByText("Step 7 of 7")).toBeTruthy();
    expect(screen.getByText("Player X wins!")).toBeTruthy();
    expect(last).toHaveProperty("disabled", true);
    expect(first).toHaveProperty("disabled", false);
    expect(cellLabel(7)).toContain("occupied by X");

    fireEvent.keyDown(window, { key: "Home" });
    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    expect(screen.queryByText("Player X wins!")).toBeNull();
    expect(first).toHaveProperty("disabled", true);
    expect(last).toHaveProperty("disabled", false);
    expect(cellLabel(0)).toContain("Row 1 column 1, empty");
  });

  it("ignores transport keys while a text field has focus", () => {
    setup();
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();

    expect(fireEvent.keyDown(field, { key: "ArrowRight" })).toBe(true);
    fireEvent.keyDown(field, { key: "End" });
    fireEvent.keyDown(field, { key: "Home" });

    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    field.remove();
  });

  it("ignores transport keys while a modifier key is held", () => {
    setup();

    fireEvent.keyDown(window, { key: "ArrowRight", ctrlKey: true });
    fireEvent.keyDown(window, { key: "ArrowRight", metaKey: true });
    fireEvent.keyDown(window, { key: "ArrowRight", altKey: true });
    fireEvent.keyDown(window, { key: "End", ctrlKey: true });

    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
  });

  it("renders the replay title in sentence case without uppercase tracking", () => {
    setup();

    const title = screen.getByText("Replay");
    expect(title.classList.contains("uppercase")).toBe(false);
    expect(title.classList.contains("tracking-wide")).toBe(false);
  });
});

describe("ReplayTheater play action", () => {
  const readyReplayLink = () => {
    const link = readReplayLink(
      `?replay=${encodeReplayCode({
        variant: GameVariants.VANISH,
        moves: VANISH_EVICTION,
      })}`,
    );
    if (link.kind !== "ready") throw new Error("expected a ready replay link");
    return link;
  };

  it("offers one Play vs Computer action that reports the tap", () => {
    const link = readyReplayLink();
    const onExit = vi.fn();
    const onPlayVsComputer = vi.fn();
    render(
      <ReplayTheater
        variant={link.variant}
        states={link.states}
        onExit={onExit}
        onPlayVsComputer={onPlayVsComputer}
      />,
    );

    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Play vs Computer" }));

    expect(onPlayVsComputer).toHaveBeenCalledTimes(1);
    expect(onExit).not.toHaveBeenCalled();
  });

  it("opens the landing on the final ply with the play action before the board", () => {
    const link = readyReplayLink();
    render(
      <ReplayTheater
        variant={link.variant}
        states={link.states}
        onExit={vi.fn()}
        onPlayVsComputer={vi.fn()}
        startAtFinalPly
      />,
    );

    expect(screen.getByText("Step 7 of 7")).toBeTruthy();
    expect(screen.getByText("Player X wins!")).toBeTruthy();
    expect(cellLabel(7)).toContain("occupied by X");

    const playButtons = screen.getAllByRole("button", {
      name: "Play vs Computer",
    });
    expect(playButtons).toHaveLength(1);
    const board = screen.getByRole("group", {
      name: "Tic Tac Toe game board",
    });
    expect(
      playButtons[0]!.compareDocumentPosition(board) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("keeps the default opening at ply 0 with no play action", () => {
    const onExit = vi.fn();
    render(
      <ReplayTheater
        variant={GameVariants.VANISH}
        states={statesFor(VANISH_EVICTION)}
        onExit={onExit}
        exitLabel="replay.backToGame"
      />,
    );

    expect(screen.getByText("Step 0 of 7")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Play vs Computer" }),
    ).toBeNull();
  });

  it("shows no play action when the caller does not offer one", () => {
    setup();

    expect(
      screen.queryByRole("button", { name: "Play vs Computer" }),
    ).toBeNull();
  });
});
