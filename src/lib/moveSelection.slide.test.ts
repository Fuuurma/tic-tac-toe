import { describe, expect, it } from "vitest";
import { Color, GameModes, GameVariants } from "@/game/constants";
import { createInitialGameState, makeMove, type GameState } from "@/game/logic";
import { selectionClick, selectionInteraction, shiftTargets } from "./moveSelection";

const slideState = (): GameState =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    variant: GameVariants.SLIDE,
  });

const fillThree = (): GameState => {
  let s = slideState();
  for (const cell of [0, 3, 1, 6, 5, 8]) s = makeMove(s, cell)!;
  return s;
};

describe("selectionInteraction in SLIDE", () => {
  it("is inactive before the player has 3 marks", () => {
    expect(selectionInteraction(slideState())).toBe(false);
  });

  it("is active once the player has 3 marks", () => {
    expect(selectionInteraction(fillThree())).toBe(true);
  });

  it("is inactive in VANISH", () => {
    let s = createInitialGameState({
      gameMode: GameModes.VS_FRIEND,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
    });
    for (const cell of [0, 3, 1, 6, 5, 8]) s = makeMove(s, cell)!;
    expect(selectionInteraction(s)).toBe(false);
  });
});

describe("shiftTargets in SLIDE", () => {
  it("lists only adjacent empty cells", () => {
    const s = fillThree();
    expect(shiftTargets(s, 0)).toEqual([4]);
    expect(shiftTargets(s, 5).sort()).toEqual([2, 4, 7].sort());
  });
});

describe("selectionClick in SLIDE", () => {
  it("places on an empty cell with nothing selected", () => {
    expect(selectionClick(fillThree(), 2, null)).toEqual({ kind: "place", to: 2 });
  });

  it("selects an own mark, deselects on repeat, switches on another", () => {
    const s = fillThree();
    expect(selectionClick(s, 0, null)).toEqual({ kind: "pick", from: 0 });
    expect(selectionClick(s, 0, 0)).toEqual({ kind: "pick", from: null });
    expect(selectionClick(s, 1, 0)).toEqual({ kind: "pick", from: 1 });
  });

  it("commits a slide onto an adjacent empty target", () => {
    expect(selectionClick(fillThree(), 4, 0)).toEqual({ kind: "commit", from: 0, to: 4 });
    expect(selectionClick(fillThree(), 2, 5)).toEqual({ kind: "commit", from: 5, to: 2 });
  });

  it("clears the selection on a non-adjacent empty cell without placing", () => {
    expect(selectionClick(fillThree(), 7, 0)).toEqual({ kind: "pick", from: null });
  });

  it("ignores opponent marks", () => {
    expect(selectionClick(fillThree(), 3, 0)).toEqual({ kind: "ignore" });
  });
});
