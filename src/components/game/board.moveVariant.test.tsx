// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Board } from "./board";
import {
  Color,
  PlayerSymbol,
  SymbolShape,
  type PlayerSymbol as PlayerSymbolType,
} from "@/game/constants";

afterEach(cleanup);

const renderBoard = (props: {
  board: (PlayerSymbolType | null)[];
  selectableIndices?: readonly number[];
  selectedIndex?: number | null;
  onCancelSelection?: () => void;
  onCellClick?: (index: number) => void;
  targetIndices?: readonly number[];
  targetsAreSlides?: boolean;
}) => (
  render(
    <Board
      board={props.board}
      colors={{ [PlayerSymbol.X]: Color.BLUE, [PlayerSymbol.O]: Color.RED }}
      shapes={{ [PlayerSymbol.X]: SymbolShape.X, [PlayerSymbol.O]: SymbolShape.O }}
      winningCombination={null}
      nextToRemove={{ [PlayerSymbol.X]: null, [PlayerSymbol.O]: null }}
      disabled={false}
      selectableIndices={props.selectableIndices}
      selectedIndex={props.selectedIndex}
      targetIndices={props.targetIndices}
      targetsAreSlides={props.targetsAreSlides}
      onCancelSelection={props.onCancelSelection}
      onCellClick={props.onCellClick ?? vi.fn()}
    />,
  )
);

const xBoard = (...cells: number[]): (PlayerSymbolType | null)[] => {
  const board: (PlayerSymbolType | null)[] = Array(9).fill(null);
  for (const cell of cells) board[cell] = PlayerSymbol.X;
  return board;
};

describe("Board MOVE-variant selection", () => {
  it("makes a selectable occupied cell clickable and announces the pick-up", () => {
    const onCellClick = vi.fn();
    renderBoard({ board: xBoard(0, 4, 8), selectableIndices: [0, 4, 8], onCellClick });

    const cell = screen.getByRole("button", {
      name: "Row 1 column 1, occupied by X, pick up",
    });
    expect(cell.getAttribute("aria-disabled")).toBe("false");
    expect(cell.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(cell);
    expect(onCellClick).toHaveBeenCalledWith(0);
  });

  it("keeps a non-selectable occupied cell dead", () => {
    const onCellClick = vi.fn();
    renderBoard({ board: xBoard(0, 4, 8), selectableIndices: [4, 8], onCellClick });

    const cell = screen.getByRole("button", {
      name: "Row 1 column 1, occupied by X",
    });
    expect(cell.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(cell);
    expect(onCellClick).not.toHaveBeenCalled();
  });

  it("marks the selected cell aria-pressed with the picked-up name", () => {
    renderBoard({ board: xBoard(0, 4, 8), selectableIndices: [0, 4, 8], selectedIndex: 4 });

    const cell = screen.getByRole("button", {
      name: "Row 2 column 2, occupied by X, picked up",
    });
    expect(cell.getAttribute("aria-pressed")).toBe("true");
  });

  it("says move here on empty cells while a mark is picked up", () => {
    renderBoard({ board: xBoard(0, 4, 8), selectableIndices: [0, 4, 8], selectedIndex: 4 });

    expect(
      screen.getByRole("button", { name: "Row 1 column 2, empty, move here" }),
    ).toBeTruthy();
  });

  it("reaches selectable occupied cells with digit keys", () => {
    const onCellClick = vi.fn();
    renderBoard({ board: xBoard(0, 4, 8), selectableIndices: [0, 4, 8], onCellClick });

    fireEvent.keyDown(window, { key: "1" });
    expect(onCellClick).toHaveBeenCalledWith(0);
  });

  it("still ignores digit keys on non-selectable occupied cells", () => {
    const onCellClick = vi.fn();
    renderBoard({ board: xBoard(0), selectableIndices: [4], onCellClick });

    fireEvent.keyDown(window, { key: "1" });
    expect(onCellClick).not.toHaveBeenCalled();
  });

  it("calls onCancelSelection on Escape while a mark is picked up", () => {
    const onCancelSelection = vi.fn();
    renderBoard({
      board: xBoard(0, 4, 8),
      selectableIndices: [0, 4, 8],
      selectedIndex: 4,
      onCancelSelection,
    });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancelSelection).toHaveBeenCalledTimes(1);
  });

  it("ignores Escape when nothing is picked up", () => {
    const onCancelSelection = vi.fn();
    renderBoard({
      board: xBoard(0, 4, 8),
      selectableIndices: [0, 4, 8],
      selectedIndex: null,
      onCancelSelection,
    });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancelSelection).not.toHaveBeenCalled();
  });

  it("leaves an Escape aimed at a dialog outside the board alone", () => {
    const onCancelSelection = vi.fn();
    renderBoard({
      board: xBoard(0, 4, 8),
      selectableIndices: [0, 4, 8],
      selectedIndex: 4,
      onCancelSelection,
    });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const dialogButton = document.createElement("button");
    dialog.appendChild(dialogButton);
    document.body.appendChild(dialog);

    fireEvent.keyDown(dialogButton, { key: "Escape" });
    expect(onCancelSelection).not.toHaveBeenCalled();
    dialog.remove();
  });

  it("labels only the listed target cells as slide destinations", () => {
    renderBoard({
      board: xBoard(0, 1, 5),
      selectableIndices: [0, 1, 5],
      selectedIndex: 1,
      targetIndices: [2, 4],
      targetsAreSlides: true,
    });

    for (const [row, col] of [[1, 3], [2, 2]] as const) {
      expect(
        screen.getByRole("button", {
          name: new RegExp(`Row ${row} column ${col}, empty, slide here`),
        }),
      ).toBeDefined();
    }
    expect(
      screen.queryByRole("button", { name: /Row 3 column 2, empty, slide here/ }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: /Row 3 column 2, empty/ }),
    ).toBeDefined();
  });
});
