import { describe, expect, it } from "vitest";
import {
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import {
  createInitialGameState,
  isAdjacent,
  isValidShift,
  legalMoves,
  makeMove,
  makeShift,
  type GameState,
} from "@/game/logic";

const slideState = (): GameState =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    variant: GameVariants.SLIDE,
  });

const fillThree = (xCells: number[], oCells: number[]): GameState => {
  let s = slideState();
  for (let i = 0; i < 3; i += 1) {
    s = makeMove(s, xCells[i])!;
    s = makeMove(s, oCells[i])!;
  }
  return s;
};

describe("isAdjacent", () => {
  it("gives corners exactly 3 neighbours, edges 5 and the centre 8", () => {
    const count = (cell: number) => {
      let n = 0;
      for (let other = 0; other < 9; other += 1) {
        if (other !== cell && isAdjacent(cell, other)) n += 1;
      }
      return n;
    };
    for (const corner of [0, 2, 6, 8]) expect(count(corner)).toBe(3);
    for (const edge of [1, 3, 5, 7]) expect(count(edge)).toBe(5);
    expect(count(4)).toBe(8);
  });

  it("is symmetric and never reflexive", () => {
    for (let a = 0; a < 9; a += 1) {
      expect(isAdjacent(a, a)).toBe(false);
      for (let b = 0; b < 9; b += 1) {
        expect(isAdjacent(a, b)).toBe(isAdjacent(b, a));
      }
    }
  });

  it("treats diagonals as adjacent", () => {
    expect(isAdjacent(0, 4)).toBe(true);
    expect(isAdjacent(2, 4)).toBe(true);
    expect(isAdjacent(0, 8)).toBe(false);
    expect(isAdjacent(0, 2)).toBe(false);
  });
});

describe("SLIDE placements", () => {
  it("allows a placement at 3 marks and evicts the oldest, like VANISH", () => {
    const s = fillThree([0, 1, 5], [3, 6, 8]);
    expect(s.moves[PlayerSymbol.X]).toEqual([0, 1, 5]);
    const next = makeMove(s, 4)!;
    expect(next).not.toBeNull();
    expect(next.board[0]).toBeNull();
    expect(next.board[4]).toBe(PlayerSymbol.X);
    expect(next.moves[PlayerSymbol.X]).toEqual([1, 5, 4]);
  });

  it("keeps nextToRemove on the ledger head while the ledger is full", () => {
    const s = fillThree([0, 1, 5], [3, 6, 8]);
    expect(s.nextToRemove[PlayerSymbol.X]).toBe(0);
    const next = makeMove(s, 4)!;
    expect(next.nextToRemove[PlayerSymbol.X]).toBe(1);
  });
});

describe("SLIDE slides", () => {
  it("slides a mark to an adjacent empty cell and makes it the newest", () => {
    const s = fillThree([0, 3, 8], [2, 5, 6]);
    expect(isValidShift(s, 0, 1, PlayerSymbol.X)).toBe(true);
    const next = makeShift(s, 0, 1)!;
    expect(next).not.toBeNull();
    expect(next.board[0]).toBeNull();
    expect(next.board[1]).toBe(PlayerSymbol.X);
    expect(next.moves[PlayerSymbol.X]).toEqual([3, 8, 1]);
    expect(next.nextToRemove[PlayerSymbol.X]).toBe(3);
  });

  it("slides diagonally", () => {
    const s = fillThree([0, 3, 8], [2, 5, 6]);
    const next = makeShift(s, 0, 4)!;
    expect(next).not.toBeNull();
    expect(next.board[4]).toBe(PlayerSymbol.X);
  });

  it("rejects a slide to a non-adjacent cell", () => {
    const s = fillThree([0, 3, 8], [2, 5, 6]);
    expect(isValidShift(s, 0, 7, PlayerSymbol.X)).toBe(false);
    expect(makeShift(s, 0, 7)).toBeNull();
  });

  it("rejects a slide onto an occupied cell", () => {
    const s = fillThree([0, 3, 8], [2, 5, 6]);
    expect(isValidShift(s, 0, 3, PlayerSymbol.X)).toBe(false);
    expect(makeShift(s, 0, 3)).toBeNull();
  });

  it("rejects a slide of an opponent mark or from an empty cell", () => {
    const s = fillThree([0, 3, 8], [2, 5, 6]);
    expect(isValidShift(s, 2, 1, PlayerSymbol.X)).toBe(false);
    expect(isValidShift(s, 1, 4, PlayerSymbol.X)).toBe(false);
  });

  it("rejects slides while the mover has fewer than 3 marks", () => {
    let s = slideState();
    s = makeMove(s, 0)!;
    s = makeMove(s, 8)!;
    expect(isValidShift(s, 0, 1, PlayerSymbol.X)).toBe(false);
    expect(makeShift(s, 0, 1)).toBeNull();
  });

  it("completes a line for the win", () => {
    let g = slideState();
    g = makeMove(g, 0)!;
    g = makeMove(g, 3)!;
    g = makeMove(g, 1)!;
    g = makeMove(g, 6)!;
    g = makeMove(g, 5)!;
    g = makeMove(g, 8)!;
    expect(g.winner).toBeNull();
    const next = makeShift(g, 5, 2)!;
    expect(next).not.toBeNull();
    expect(next.winner).toBe(PlayerSymbol.X);
    expect(next.winningCombination).toEqual([0, 1, 2]);
  });
});

describe("SLIDE legalMoves", () => {
  it("offers placements only before 3 marks", () => {
    let s = slideState();
    s = makeMove(s, 0)!;
    s = makeMove(s, 8)!;
    const moves = legalMoves(s);
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((m) => m.from === null)).toBe(true);
  });

  it("offers placements plus adjacent shifts at 3 marks", () => {
    const s = fillThree([0, 3, 8], [2, 5, 6]);
    const moves = legalMoves(s);
    const placements = moves.filter((m) => m.from === null);
    const shifts = moves.filter((m) => m.from !== null);
    expect(placements.length).toBe(3);
    const shiftKeys = shifts.map((m) => `${m.from}->${m.to}`).sort();
    expect(shiftKeys).toEqual(["0->1", "0->4", "3->1", "3->4", "3->7", "8->4", "8->7"].sort());
  });
});
