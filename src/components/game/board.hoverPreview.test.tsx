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

const renderBoard = () =>
  render(
    <Board
      board={Array(9).fill(null) as (PlayerSymbolType | null)[]}
      colors={{ [PlayerSymbol.X]: Color.BLUE, [PlayerSymbol.O]: Color.RED }}
      shapes={{ [PlayerSymbol.X]: SymbolShape.X, [PlayerSymbol.O]: SymbolShape.O }}
      winningCombination={null}
      nextToRemove={{ [PlayerSymbol.X]: null, [PlayerSymbol.O]: null }}
      previewPlayer={PlayerSymbol.X}
      previewColor={Color.BLUE}
      previewShape={SymbolShape.X}
      disabled={false}
      onCellClick={vi.fn()}
    />,
  );

const firstCell = () =>
  screen.getByRole("button", { name: "Row 1 column 1, empty" });

const hasPreviewMark = (cell: HTMLElement) => cell.querySelector("svg") !== null;

describe("Board hover preview is a mouse capability", () => {
  it("a mouse pointer entering a cell shows the preview mark", () => {
    renderBoard();
    const cell = firstCell();
    expect(hasPreviewMark(cell)).toBe(false);
    fireEvent.pointerOver(cell, { pointerType: "mouse" });
    expect(hasPreviewMark(cell)).toBe(true);
    fireEvent.pointerOut(cell, { pointerType: "mouse" });
    expect(hasPreviewMark(cell)).toBe(false);
  });

  it("a touch pointer entering a cell never shows the preview", () => {
    renderBoard();
    const cell = firstCell();
    fireEvent.pointerOver(cell, { pointerType: "touch" });
    expect(hasPreviewMark(cell)).toBe(false);
  });

  it("a synthetic mouseover from a tap shows nothing", () => {
    renderBoard();
    const cell = firstCell();
    fireEvent.mouseOver(cell);
    fireEvent.mouseEnter(cell);
    expect(hasPreviewMark(cell)).toBe(false);
  });

  it("focus from a pointer press shows no preview", () => {
    renderBoard();
    const cell = firstCell();
    fireEvent.focus(cell);
    expect(hasPreviewMark(cell)).toBe(false);
  });

  it("keyboard focus shows the preview", () => {
    const original = Element.prototype.matches;
    const matchesSpy = vi
      .spyOn(Element.prototype, "matches")
      .mockImplementation(function (this: Element, selector: string) {
        if (selector === ":focus-visible") return true;
        return original.call(this, selector);
      });
    renderBoard();
    const cell = firstCell();
    fireEvent.focus(cell);
    expect(hasPreviewMark(cell)).toBe(true);
    matchesSpy.mockRestore();
  });
});
