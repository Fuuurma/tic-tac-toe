"@vitest-environment jsdom";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Color, PlayerSymbol, SymbolShape } from "@/game/constants";

vi.mock("@/lib/gameSound", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/gameSound")>();
  return { ...actual, playBoardCues: vi.fn() };
});

const { Board } = await import("./board");
const { playBoardCues } = await import("@/lib/gameSound");
const playCues = vi.mocked(playBoardCues);

const PREFERENCES_KEY = "tic-tac-toe:preferences";

const emptyBoard = (): (PlayerSymbol | null)[] => Array(9).fill(null);

const colors = { [PlayerSymbol.X]: Color.BLUE, [PlayerSymbol.O]: Color.RED };
const shapes = {
  [PlayerSymbol.X]: SymbolShape.X,
  [PlayerSymbol.O]: SymbolShape.O,
};
const nextToRemove = { [PlayerSymbol.X]: null, [PlayerSymbol.O]: null };
const onCellClick = () => {};

function boardElement(
  board: (PlayerSymbol | null)[],
  winningCombination: readonly [number, number, number] | null = null,
) {
  return (
    <Board
      board={board}
      colors={colors}
      shapes={shapes}
      winningCombination={winningCombination}
      nextToRemove={nextToRemove}
      disabled={false}
      onCellClick={onCellClick}
    />
  );
}

beforeEach(() => {
  window.localStorage.clear();
  playCues.mockClear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Board sound cues", () => {
  it("stays silent on mount", () => {
    render(boardElement(emptyBoard()));
    expect(playCues).not.toHaveBeenCalled();
  });

  it("cues a placement when a mark lands", () => {
    const view = render(boardElement(emptyBoard()));
    const moved = emptyBoard();
    moved[0] = PlayerSymbol.X;
    view.rerender(boardElement(moved));
    expect(playCues).toHaveBeenCalledWith(["place"]);
  });

  it("cues place and vanish when a mark is replaced", () => {
    const before = [PlayerSymbol.X, PlayerSymbol.X, PlayerSymbol.X, null, null, null, null, null, null];
    const view = render(boardElement(before));
    const after = [PlayerSymbol.X, PlayerSymbol.X, null, null, PlayerSymbol.X, null, null, null, null];
    view.rerender(boardElement(after));
    expect(playCues).toHaveBeenCalledWith(["place", "vanish"]);
  });

  it("cues the win when a line completes", () => {
    const before = [PlayerSymbol.X, PlayerSymbol.X, null, PlayerSymbol.O, PlayerSymbol.O, null, null, null, null];
    const view = render(boardElement(before));
    const after = [PlayerSymbol.X, PlayerSymbol.X, PlayerSymbol.X, PlayerSymbol.O, PlayerSymbol.O, null, null, null, null];
    view.rerender(boardElement(after, [0, 1, 2]));
    expect(playCues).toHaveBeenCalledWith(["win"]);
  });

  it("stays silent when the snapshot is unchanged", () => {
    const view = render(boardElement(emptyBoard()));
    view.rerender(boardElement(emptyBoard()));
    expect(playCues).not.toHaveBeenCalled();
  });

  it("stays silent on an unrelated re-render", () => {
    const board = emptyBoard();
    const view = render(boardElement(board));
    view.rerender(
      <Board
        board={board}
        colors={colors}
        shapes={shapes}
        winningCombination={null}
        nextToRemove={nextToRemove}
        disabled
        disabledReason="game is over"
        onCellClick={onCellClick}
      />,
    );
    expect(playCues).not.toHaveBeenCalled();
  });

  it("stays silent while the sound preference is off", () => {
    const view = render(boardElement(emptyBoard()));
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ sound: false }));
    const moved = emptyBoard();
    moved[0] = PlayerSymbol.X;
    view.rerender(boardElement(moved));
    expect(playCues).not.toHaveBeenCalled();
  });

  it("plays while an explicit on preference is stored", () => {
    const view = render(boardElement(emptyBoard()));
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ sound: true }));
    const moved = emptyBoard();
    moved[0] = PlayerSymbol.X;
    view.rerender(boardElement(moved));
    expect(playCues).toHaveBeenCalledWith(["place"]);
  });
});
