import { describe, expect, it } from "vitest";
import {
  Color,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  TURN_DURATION_MS,
} from "@/game/constants";
import {
  applyMove,
  createInitialGameState,
  freshGameState,
  isValidMove,
  isValidShift,
  legalMoves,
  makeMove,
  makeShift,
  randomLegalMove,
  variantOf,
  type GameState,
} from "@/game/logic";

const moveState = (): GameState =>
  createInitialGameState({
    gameMode: GameModes.VS_FRIEND,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
    variant: GameVariants.MOVE,
  });

const fillToRelocate = (xCells: number[], oCells: number[]): GameState => {
  let s = moveState();
  for (let i = 0; i < 3; i += 1) {
    s = makeMove(s, xCells[i])!;
    s = makeMove(s, oCells[i])!;
  }
  return s;
};

describe("variantOf", () => {
  it("reads an absent variant as VANISH (states relayed by older clients carry no field)", () => {
    expect(variantOf(freshGameState())).toBe(GameVariants.VANISH);
  });

  it("reads an explicit variant", () => {
    const s = moveState();
    expect(s.variant).toBe(GameVariants.MOVE);
    expect(variantOf(s)).toBe(GameVariants.MOVE);
  });

  it("createInitialGameState defaults to VANISH when no variant is given", () => {
    const s = createInitialGameState({
      gameMode: GameModes.VS_FRIEND,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
    });
    expect(variantOf(s)).toBe(GameVariants.VANISH);
  });
});

describe("MOVE variant placement phase", () => {
  it("plays identically to VANISH for the first 3 marks each", () => {
    let move = moveState();
    let vanish = createInitialGameState({
      gameMode: GameModes.VS_FRIEND,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
    });
    for (const cell of [4, 2, 8, 3, 1, 5]) {
      move = makeMove(move, cell)!;
      vanish = makeMove(vanish, cell)!;
      expect(move.board).toEqual(vanish.board);
      expect(move.moves).toEqual(vanish.moves);
      expect(move.currentPlayer).toBe(vanish.currentPlayer);
    }
  });

  it("rejects a 4th placement once the mover has maxMoves marks", () => {
    const s = fillToRelocate([4, 8, 1], [2, 3, 5]);
    expect(s.moves[PlayerSymbol.X]).toHaveLength(3);
    expect(s.currentPlayer).toBe(PlayerSymbol.X);
    expect(isValidMove(s, 3, PlayerSymbol.X)).toBe(false);
    expect(makeMove(s, 3)).toBeNull();
  });

  it("keeps nextToRemove null for both players at all times", () => {
    let s = moveState();
    for (const cell of [4, 2, 8, 3, 1, 5]) {
      s = makeMove(s, cell)!;
      expect(s.nextToRemove[PlayerSymbol.X]).toBeNull();
      expect(s.nextToRemove[PlayerSymbol.O]).toBeNull();
    }
    const shifted = makeShift(s, s.moves[PlayerSymbol.X][0], 6)!;
    expect(shifted.nextToRemove[PlayerSymbol.X]).toBeNull();
    expect(shifted.nextToRemove[PlayerSymbol.O]).toBeNull();
  });
});

describe("isValidShift / makeShift", () => {
  const relocatable = (): GameState => fillToRelocate([4, 8, 1], [2, 3, 5]);

  it("relocates a mark and keeps the ledger and board consistent", () => {
    const s = relocatable();
    const next = makeShift(s, 8, 6)!;
    expect(next).not.toBeNull();
    expect(next.board[8]).toBeNull();
    expect(next.board[6]).toBe(PlayerSymbol.X);
    expect(next.moves[PlayerSymbol.X]).toEqual([4, 1, 6]);
    expect(next.lastMoveIndex).toBe(6);
    expect(next.moveCount).toBe(s.moveCount + 1);
    expect(next.currentPlayer).toBe(PlayerSymbol.O);
    expect(next.turnTimeRemaining).toBe(TURN_DURATION_MS);
  });

  it("rejects a shift onto an occupied cell", () => {
    const s = relocatable();
    expect(isValidShift(s, 4, 8, PlayerSymbol.X)).toBe(false);
    expect(isValidShift(s, 4, 2, PlayerSymbol.X)).toBe(false);
    expect(makeShift(s, 4, 2)).toBeNull();
  });

  it("rejects a shift from an opponent mark or an empty cell", () => {
    const s = relocatable();
    expect(isValidShift(s, 2, 0, PlayerSymbol.X)).toBe(false);
    expect(isValidShift(s, 0, 6, PlayerSymbol.X)).toBe(false);
  });

  it("rejects non-integer and out-of-range indices", () => {
    const s = relocatable();
    expect(isValidShift(s, 4.5, 0, PlayerSymbol.X)).toBe(false);
    expect(isValidShift(s, 4, 0.5, PlayerSymbol.X)).toBe(false);
    expect(isValidShift(s, -1, 0, PlayerSymbol.X)).toBe(false);
    expect(isValidShift(s, 4, 9, PlayerSymbol.X)).toBe(false);
  });

  it("rejects a shift on the wrong turn", () => {
    const s = relocatable();
    expect(isValidShift(s, 2, 0, PlayerSymbol.O)).toBe(false);
    expect(makeShift(s, 2, 0)).toBeNull();
  });

  it("rejects shifts during the placement phase (fewer than maxMoves marks)", () => {
    const s = makeMove(moveState(), 0)!;
    expect(isValidShift(s, 0, 4, PlayerSymbol.O)).toBe(false);
    const s2 = makeMove(s, 3)!;
    expect(isValidShift(s2, 0, 4, PlayerSymbol.X)).toBe(false);
  });

  it("rejects shifts in the VANISH variant", () => {
    let s = createInitialGameState({
      gameMode: GameModes.VS_FRIEND,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
    });
    for (const cell of [4, 2, 8, 3, 1, 5]) s = makeMove(s, cell)!;
    expect(isValidShift(s, 0, 2, PlayerSymbol.X)).toBe(false);
    expect(makeShift(s, 0, 2)).toBeNull();
  });

  it("rejects shifts once the game is over", () => {
    const s = relocatable();
    const won = makeShift(s, 1, 0, 1_000)!;
    expect(won.winner).toBe(PlayerSymbol.X);
    expect(makeShift(won, 2, 6)).toBeNull();
  });

  it("completing a line wins and stops the clock exactly like makeMove", () => {
    const s = fillToRelocate([4, 8, 1], [2, 3, 5]);
    expect(s.winner).toBeNull();
    const won = makeShift(s, 1, 0, 1_000)!;
    expect(won.winner).toBe(PlayerSymbol.X);
    expect(won.winningCombination).toEqual([0, 4, 8]);
    expect(won.gameStatus).toBe(GameStatus.COMPLETED);
    expect(won.turnTimeRemaining).toBe(0);
    expect(won.turnDeadlineAt).toBeUndefined();
    expect(won.currentPlayer).toBe(PlayerSymbol.X);
  });
});

describe("legalMoves / applyMove", () => {
  it("lists placements during the placement phase", () => {
    const s = moveState();
    const moves = legalMoves(s);
    expect(moves).toHaveLength(9);
    expect(moves.every((m) => m.from === null)).toBe(true);
  });

  it("lists every own-mark x empty-cell shift in the relocation phase", () => {
    const s = fillToRelocate([4, 8, 1], [2, 3, 5]);
    const moves = legalMoves(s);
    expect(moves).toHaveLength(9);
    expect(moves.every((m) => m.from !== null)).toBe(true);
    expect(moves).toContainEqual({ from: 4, to: 0 });
    expect(moves).toContainEqual({ from: 8, to: 7 });
  });

  it("is empty when the game is not active", () => {
    expect(legalMoves(freshGameState())).toEqual([]);
    const s = fillToRelocate([1, 4, 8], [2, 3, 5]);
    const won = makeShift(s, 1, 0)!;
    expect(legalMoves(won)).toEqual([]);
  });

  it("applyMove dispatches placements to makeMove", () => {
    const s = moveState();
    const viaApply = applyMove(s, { from: null, to: 4 }, 1_000);
    const direct = makeMove(s, 4, 1_000);
    expect(viaApply).toEqual(direct);
  });

  it("applyMove dispatches relocations to makeShift", () => {
    const s = fillToRelocate([4, 8, 1], [2, 3, 5]);
    const viaApply = applyMove(s, { from: 8, to: 6 }, 1_000);
    const direct = makeShift(s, 8, 6, 1_000);
    expect(viaApply).toEqual(direct);
  });
});

describe("randomLegalMove", () => {
  it("returns a legal placement in VANISH", () => {
    const s = createInitialGameState({
      gameMode: GameModes.VS_FRIEND,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
    });
    for (let i = 0; i < 20; i += 1) {
      const move = randomLegalMove(s);
      expect(move).not.toBeNull();
      expect(move!.from).toBeNull();
      expect(s.board[move!.to]).toBeNull();
    }
  });

  it("returns a legal shift in the MOVE relocation phase", () => {
    const s = fillToRelocate([4, 8, 1], [2, 3, 5]);
    for (let i = 0; i < 20; i += 1) {
      const move = randomLegalMove(s);
      expect(move).not.toBeNull();
      expect(move!.from).not.toBeNull();
      expect([4, 8, 1]).toContain(move!.from);
      expect(s.board[move!.to]).toBeNull();
    }
  });

  it("returns null when the game is not active", () => {
    expect(randomLegalMove(freshGameState())).toBeNull();
  });
});
