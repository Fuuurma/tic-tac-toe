import { describe, expect, it } from "vitest";
import { AI_Difficulty, GameModes, GameVariants, Color, PlayerSymbol } from "@/game/constants";
import { getAIMove } from "@/game/ai";
import { applyMove, createInitialGameState, getValidMoves, legalMoves, makeMove } from "@/game/logic";
import { solve } from "./solver";

solve(GameVariants.VANISH);
solve(GameVariants.MOVE);
solve(GameVariants.SLIDE);

const moveVariantState = () =>
  createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    variant: GameVariants.MOVE,
  });

const moveRelocateState = () => {
  let s = moveVariantState();
  for (const cell of [4, 2, 8, 3, 1, 5]) s = makeMove(s, cell)!;
  return s;
};

const slideVariantState = () =>
  createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    variant: GameVariants.SLIDE,
  });

const onlineState = () =>
  createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });

describe("AI behavior regressions", () => {
  it("HARD produces a legal move after X plays a corner (corner-trap regression)", () => {
    const s = makeMove(onlineState(), 0)!;
    const move = getAIMove(s, AI_Difficulty.HARD, PlayerSymbol.O);
    expect(move).not.toBeNull();
    expect(getValidMoves(s.board)).toContain(move!.to);
  }, 30_000);

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD])(
    "%s blocks an immediate top-row loss",
    (difficulty) => {
      let s = onlineState();
      s = makeMove(s, 0)!; // X
      s = makeMove(s, 3)!; // O
      s = makeMove(s, 1)!; // X threatens 2

      expect(getAIMove(s, difficulty, PlayerSymbol.O)?.to).toBe(2);
    },
    30_000,
  );

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD])(
    "%s takes an immediate win instead of blocking",
    (difficulty) => {
      let s = onlineState();
      s = makeMove(s, 0)!; // X
      s = makeMove(s, 3)!; // O
      s = makeMove(s, 1)!; // X threatens 2
      s = makeMove(s, 4)!; // O threatens 5
      s = makeMove(s, 8)!; // X

      expect(getAIMove(s, difficulty, PlayerSymbol.O)?.to).toBe(5);
    },
    30_000,
  );

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD])(
    "%s finds a win created by oldest-piece eviction",
    (difficulty) => {
      let s = onlineState();
      for (const move of [0, 1, 4, 3, 6, 5]) {
        s = makeMove(s, move)!;
      }

      // X moves at 2, evicting oldest piece 0 and completing [2, 4, 6].
      expect(s.moves[PlayerSymbol.X]).toEqual([0, 4, 6]);
      expect(getAIMove(s, difficulty, PlayerSymbol.X)?.to).toBe(2);
    },
    30_000,
  );

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD])(
    "%s prefers an immediate eviction-cycle win over a delayed line",
    (difficulty) => {
      let s = onlineState();
      for (const move of [
        4, 8, 1, 2, 6, 7, 0, 5, 4, 8, 2, 1, 3, 6, 0, 5, 8, 2,
      ]) {
        s = makeMove(s, move)!;
      }

      expect(s.currentPlayer).toBe(PlayerSymbol.X);
      expect(makeMove(s, 4)?.winner).toBe(PlayerSymbol.X);
      expect(getAIMove(s, difficulty, PlayerSymbol.X)?.to).toBe(4);
    },
    30_000,
  );

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD])(
    "%s takes an immediate winning shift in MOVE",
    (difficulty) => {
      const s = moveRelocateState();
      expect(s.currentPlayer).toBe(PlayerSymbol.X);
      const move = getAIMove(s, difficulty, PlayerSymbol.X);
      expect(move).not.toBeNull();
      expect(move!.from).not.toBeNull();
      expect(applyMove(s, move!)?.winner).toBe(PlayerSymbol.X);
    },
    30_000,
  );

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD])(
    "%s blocks an immediate opponent winning shift in MOVE",
    (difficulty) => {
      let m = moveVariantState();
      for (const cell of [3, 0, 4, 1, 7, 5]) m = makeMove(m, cell)!;
      expect(m.currentPlayer).toBe(PlayerSymbol.X);
      expect(m.moves[PlayerSymbol.O]).toEqual([0, 1, 5]);
      const move = getAIMove(m, difficulty, PlayerSymbol.X);
      expect(move).not.toBeNull();
      expect(move!.to).toBe(2);
    },
    30_000,
  );

  it.each(Object.values(AI_Difficulty))(
    "%s never returns an illegal move across a MOVE self-play game",
    (difficulty) => {
      let s = moveVariantState();
      for (let ply = 0; ply < 40 && s.winner === null; ply += 1) {
        const move = getAIMove(s, difficulty, s.currentPlayer);
        if (move === null) break;
        const legal = legalMoves(s);
        expect(
          legal.some((m) => m.from === move.from && m.to === move.to),
          `ply ${ply}: ${JSON.stringify(move)}`,
        ).toBe(true);
        const next = applyMove(s, move);
        expect(next).not.toBeNull();
        s = next!;
      }
    },
    30_000,
  );

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD, AI_Difficulty.MASTER])(
    "%s takes an immediate winning slide in SLIDE",
    (difficulty) => {
      let s = slideVariantState();
      for (const cell of [0, 3, 1, 6, 5, 8]) s = makeMove(s, cell)!;
      expect(s.currentPlayer).toBe(PlayerSymbol.X);
      expect(s.moves[PlayerSymbol.X]).toEqual([0, 1, 5]);
      const move = getAIMove(s, difficulty, PlayerSymbol.X);
      expect(move).not.toBeNull();
      expect(applyMove(s, move!)?.winner).toBe(PlayerSymbol.X);
    },
    30_000,
  );

  it.each([AI_Difficulty.NORMAL, AI_Difficulty.HARD])(
    "%s blocks an immediate opponent winning slide in SLIDE",
    (difficulty) => {
      let m = slideVariantState();
      for (const cell of [3, 0, 4, 1, 8, 5]) m = makeMove(m, cell)!;
      expect(m.currentPlayer).toBe(PlayerSymbol.X);
      expect(m.moves[PlayerSymbol.O]).toEqual([0, 1, 5]);
      const move = getAIMove(m, difficulty, PlayerSymbol.X);
      expect(move).not.toBeNull();
      expect(move!.to).toBe(2);
    },
    30_000,
  );

  it.each(Object.values(AI_Difficulty))(
    "%s never returns an illegal move across a SLIDE self-play game",
    (difficulty) => {
      let s = slideVariantState();
      for (let ply = 0; ply < 40 && s.winner === null; ply += 1) {
        const move = getAIMove(s, difficulty, s.currentPlayer);
        if (move === null) break;
        const legal = legalMoves(s);
        expect(
          legal.some((m) => m.from === move.from && m.to === move.to),
          `ply ${ply}: ${JSON.stringify(move)}`,
        ).toBe(true);
        const next = applyMove(s, move);
        expect(next).not.toBeNull();
        s = next!;
      }
    },
    30_000,
  );

  it("NORMAL produces a legal move when no immediate tactic exists", () => {
    let s = onlineState();
    s = makeMove(s, 0)!; // X
    s = makeMove(s, 4)!; // O
    s = makeMove(s, 7)!; // X
    const move = getAIMove(s, AI_Difficulty.NORMAL, PlayerSymbol.O);
    expect(move).not.toBeNull();
    expect(getValidMoves(s.board)).toContain(move!.to);
  }, 30_000);

  it("all levels produce a legal move when a threat appears after oldest-piece removal", () => {
    let s = onlineState();
    s = makeMove(s, 0)!; // X, oldest X piece
    s = makeMove(s, 1)!; // O
    s = makeMove(s, 4)!; // X
    s = makeMove(s, 3)!; // O
    s = makeMove(s, 6)!; // X, next X move removes 0 and can win at 2

    expect(s.currentPlayer).toBe(PlayerSymbol.O);
    for (const difficulty of Object.values(AI_Difficulty)) {
      const move = getAIMove(s, difficulty, PlayerSymbol.O);
      expect(move, difficulty).not.toBeNull();
      expect(getValidMoves(s.board), difficulty).toContain(move!.to);
    }
  }, 30_000);
});
