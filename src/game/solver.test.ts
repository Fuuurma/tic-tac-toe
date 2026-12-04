import { describe, expect, it } from "vitest";
import { Color, GameModes, GameVariants } from "./constants";
import { applyMove, createInitialGameState } from "./logic";
import { lookup, solve } from "./solver";

const startState = (variant: (typeof GameVariants)[keyof typeof GameVariants]) =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    variant,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.RED,
    opponentColor: Color.BLUE,
  });

solve(GameVariants.VANISH);
solve(GameVariants.MOVE);
solve(GameVariants.SLIDE);

describe("solver", () => {
  it("solves VANISH: start is a win in exactly 13 plies", () => {
    const start = startState(GameVariants.VANISH);
    expect(lookup(start)).toEqual({ outcome: "win", plies: 13 });
  });

  it("solves VANISH: the winning openings are exactly the edges", () => {
    const start = startState(GameVariants.VANISH);
    for (let cell = 0; cell < 9; cell += 1) {
      const child = applyMove(start, { from: null, to: cell });
      expect(child).not.toBeNull();
      const entry = lookup(child!);
      if ([1, 3, 5, 7].includes(cell)) {
        expect(entry, `edge opening ${cell}`).toEqual({ outcome: "loss", plies: 12 });
      } else {
        expect(entry?.outcome, `non-edge opening ${cell}`).toBe("undecided");
      }
    }
  });

  it("solves MOVE: start is undecided", () => {
    const start = startState(GameVariants.MOVE);
    expect(lookup(start)?.outcome).toBe("undecided");
  });

  it("reaches 128,170 states in VANISH", () => {
    expect(solve(GameVariants.VANISH).stateCount).toBe(128_170);
  });

  it("reaches 5,390 states in MOVE", () => {
    expect(solve(GameVariants.MOVE).stateCount).toBe(5_390);
  });

  it("solves SLIDE: start is undecided and no opening wins", () => {
    const start = startState(GameVariants.SLIDE);
    expect(lookup(start)?.outcome).toBe("undecided");
    for (let cell = 0; cell < 9; cell += 1) {
      const child = applyMove(start, { from: null, to: cell });
      expect(lookup(child!)?.outcome, `opening ${cell}`).not.toBe("loss");
    }
  });

  it("reaches 128,170 states in SLIDE", () => {
    expect(solve(GameVariants.SLIDE).stateCount).toBe(128_170);
  });

  it("returns null for unsupported states", () => {
    const start = startState(GameVariants.VANISH);
    expect(lookup({ ...start, maxMoves: 4 })).toBeNull();
    expect(lookup({ ...start, board: [...start.board, null] })).toBeNull();
  });
});
