import { describe, expect, it } from "vitest";
import { Color, GameModes, GameVariants, PlayerSymbol } from "@/game/constants";
import { createInitialGameState, makeMove, type GameState } from "@/game/logic";
import { selectionClick, selectionInteraction, selectionKey } from "./moveSelection";

const relocateGame = (): GameState => {
  let state = createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant: GameVariants.MOVE,
    playerXName: "One",
    playerOName: "Two",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    humanSymbol: PlayerSymbol.X,
  });
  for (const index of [0, 3, 1, 4, 8, 7]) {
    const next = makeMove(state, index);
    if (!next) throw new Error("seed placements must be legal");
    state = next;
  }
  return state;
};

describe("moveSelection", () => {
  it("requires relocation exactly once the mover holds a full set", () => {
    const state = relocateGame();
    expect(selectionInteraction(state)).toBe(true);
    const vanish = { ...state, variant: GameVariants.VANISH } as GameState;
    expect(selectionInteraction({ ...vanish, nextToRemove: { X: 0, O: null } } as GameState)).toBe(false);
  });

  it("picks up an own mark, toggles the lifted one off, switches between marks", () => {
    const state = relocateGame();
    expect(selectionClick(state, 0, null)).toEqual({ kind: "pick", from: 0 });
    expect(selectionClick(state, 0, 0)).toEqual({ kind: "pick", from: null });
    expect(selectionClick(state, 1, 0)).toEqual({ kind: "pick", from: 1 });
  });

  it("commits only onto an empty cell with a mark lifted", () => {
    const state = relocateGame();
    expect(selectionClick(state, 2, null)).toEqual({ kind: "ignore" });
    expect(selectionClick(state, 2, 8)).toEqual({ kind: "commit", from: 8, to: 2 });
  });

  it("ignores clicks on the opponent's marks", () => {
    const state = relocateGame();
    expect(selectionClick(state, 3, 8)).toEqual({ kind: "ignore" });
  });

  it("the selection key moves with the turn and the pause flag", () => {
    const state = relocateGame();
    const a = selectionKey(state, false);
    expect(selectionKey(state, true)).not.toBe(a);
    expect(selectionKey({ ...state, moveCount: state.moveCount + 1 }, false)).not.toBe(a);
    expect(selectionKey(state, false)).toBe(a);
  });
});
