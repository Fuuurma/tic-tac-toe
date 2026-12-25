import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AI_Difficulty,
  GameModes,
  Color,
  GameVariants,
  PlayerSymbol,
} from "@/game/constants";
import { getDifficultyLabel } from "@/i18n/language";
import { evaluateNonTerminal, getAIMove } from "@/game/ai";
import {
  applyMove,
  createInitialGameState,
  freshGameState,
  getValidMoves,
  makeMove,
} from "@/game/logic";
import { solve } from "./solver";
import { RIVAL_START_LEVEL, rivalMove } from "./rival";

solve(GameVariants.VANISH);
solve(GameVariants.MOVE);
solve(GameVariants.SLIDE);

/** Create an active online state so makeMove works with proper move tracking. */
const onlineState = () => {
  const s = createInitialGameState({
    gameMode: GameModes.ONLINE,
    playerXName: "X",
    playerOName: "O",
    playerColor: Color.BLUE,
    opponentColor: Color.RED,
  });
  return s;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getAIMove", () => {
  it("exposes every algorithm-backed difficulty level and Rival last", () => {
    expect(Object.values(AI_Difficulty)).toEqual([
      "EASY",
      "NORMAL",
      "HARD",
      "MASTER",
      "ADAPTIVE",
    ]);
  });

  it("exposes one canonical label per difficulty level", () => {
    expect(
      Object.values(AI_Difficulty).map((d) => getDifficultyLabel(d)),
    ).toEqual(["Easy", "Normal", "Hard", "Master", "Rival"]);
  });

  it("EASY chooses a legal reply after X takes center", () => {
    const state = makeMove(onlineState(), 4)!;
    const move = getAIMove(state, AI_Difficulty.EASY, PlayerSymbol.O);
    expect(move).not.toBeNull();
    expect(getValidMoves(state.board)).toContain(move!.to);
  });

  it("gives the center a wider Easy-selection interval than uniform play", () => {
    // A uniform nine-cell picker maps 0.41 to index 3. The weighted picker
    // maps it to center because center owns 5/25 of the weighted range.
    vi.spyOn(Math, "random").mockReturnValue(0.41);
    expect(
      getAIMove(onlineState(), AI_Difficulty.EASY, PlayerSymbol.X)?.to,
    ).toBe(4);
  });

  it("HARD picks a legal move on an open board", () => {
    // O at 5, 8. X at 0, 1.
    let state = onlineState();
    state = makeMove(state, 0)!; // X
    state = makeMove(state, 5)!; // O
    state = makeMove(state, 1)!; // X
    state = makeMove(state, 8)!; // O
    state = makeMove(state, 3)!; // X
    const move = getAIMove(state, AI_Difficulty.HARD, PlayerSymbol.O);
    expect(move).not.toBeNull();
    expect(getValidMoves(state.board)).toContain(move!.to);
  });

  it("NORMAL Minimax picks a legal move", () => {
    let state = onlineState();
    state = makeMove(state, 4)!; // X
    const move = getAIMove(state, AI_Difficulty.NORMAL, PlayerSymbol.O);
    expect(getValidMoves(state.board)).toContain(move!.to);
  });

  it("NORMAL varies equally scored symmetric replies", () => {
    const state = makeMove(onlineState(), 4)!;
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.999);

    const first = getAIMove(
      state,
      AI_Difficulty.NORMAL,
      PlayerSymbol.O,
    );
    const second = getAIMove(
      state,
      AI_Difficulty.NORMAL,
      PlayerSymbol.O,
    );

    expect(first?.to).not.toBe(second?.to);
    expect(getValidMoves(state.board)).toContain(first!.to);
    expect(getValidMoves(state.board)).toContain(second!.to);
  });

  it("HARD Minimax picks a legal move", () => {
    const state = makeMove(onlineState(), 4)!;
    const move = getAIMove(state, AI_Difficulty.HARD, PlayerSymbol.O);
    expect(move).not.toBeNull();
    expect(getValidMoves(state.board)).toContain(move!.to);
  });

  it("NORMAL picks a legal move mid-game", () => {
    let state = onlineState();
    state = makeMove(state, 0)!; // X
    state = makeMove(state, 5)!; // O
    state = makeMove(state, 1)!; // X
    state = makeMove(state, 8)!; // O
    state = makeMove(state, 3)!; // X
    const move = getAIMove(state, AI_Difficulty.NORMAL, PlayerSymbol.O);
    expect(move).not.toBeNull();
    expect(getValidMoves(state.board)).toContain(move!.to);
  });

  it("handles the 3-piece cap rule when evaluating moves", () => {
    // Place 3 X and 3 O pieces with no winning line.
    // X: [0, 5, 7], O: [1, 3, 4] — no three in a row.
    let state = onlineState();
    state = makeMove(state, 0)!; // X
    state = makeMove(state, 1)!; // O
    state = makeMove(state, 5)!; // X
    state = makeMove(state, 3)!; // O
    state = makeMove(state, 7)!; // X
    state = makeMove(state, 4)!; // O
    expect(state.winner).toBeNull();
    expect(state.moves[PlayerSymbol.X]).toEqual([0, 5, 7]);
    expect(state.moves[PlayerSymbol.O]).toEqual([1, 3, 4]);
    // Next X move will remove oldest (0) and place a new piece.
    const move = getAIMove(state, AI_Difficulty.HARD, PlayerSymbol.X);
    expect(move).not.toBeNull();
    expect(getValidMoves(state.board)).toContain(move!.to);
    const next = makeMove(state, move!.to);
    expect(next).not.toBeNull();
    expect(next!.board[0]).toBeNull();
    expect(next!.moves[PlayerSymbol.X]).toEqual([5, 7, move!.to]);
  });

  it("ADAPTIVE plays rivalMove at the state's level", () => {
    const state = makeMove(onlineState(), 4)!;
    vi.spyOn(Math, "random").mockReturnValue(0.37);
    expect(
      getAIMove({ ...state, rivalLevel: 7 }, AI_Difficulty.ADAPTIVE, PlayerSymbol.O),
    ).toEqual(rivalMove(state, 7, Math.random));
  });

  it("ADAPTIVE uses the start level when the state carries none", () => {
    const state = makeMove(onlineState(), 4)!;
    vi.spyOn(Math, "random").mockReturnValue(0.37);
    expect(
      getAIMove(state, AI_Difficulty.ADAPTIVE, PlayerSymbol.O),
    ).toEqual(rivalMove(state, RIVAL_START_LEVEL, Math.random));
  });

  it("ADAPTIVE falls back to Easy below level 5 when the solver tables are missing", () => {
    let state = onlineState();
    state = makeMove(state, 0)!;
    state = makeMove(state, 4)!;
    state = makeMove(state, 1)!;
    const unsupported = { ...state, maxMoves: 4, rivalLevel: 4 };
    vi.spyOn(Math, "random").mockReturnValue(0.41);
    expect(
      getAIMove(unsupported, AI_Difficulty.ADAPTIVE, PlayerSymbol.O)?.to,
    ).toBe(5);
  });

  it("ADAPTIVE falls back to Normal settings from level 5 when the solver tables are missing", () => {
    let state = onlineState();
    state = makeMove(state, 0)!;
    state = makeMove(state, 4)!;
    state = makeMove(state, 1)!;
    const unsupported = { ...state, maxMoves: 4, rivalLevel: 5 };
    vi.spyOn(Math, "random").mockReturnValue(0.41);
    expect(
      getAIMove(unsupported, AI_Difficulty.ADAPTIVE, PlayerSymbol.O)?.to,
    ).toBe(2);
  });

  it("does not calculate a move for the wrong turn or an inactive game", () => {
    const active = onlineState();
    expect(getAIMove(active, AI_Difficulty.EASY, PlayerSymbol.O)).toBeNull();
    expect(getAIMove(freshGameState(), AI_Difficulty.EASY, PlayerSymbol.X)).toBeNull();
  });
});

describe("evaluateNonTerminal", () => {
  it("prices an immediate threat higher when its owner moves next (F148 pin)", () => {
    // X: [0,1] — cell 2 completes the top row. Same board, flip the mover:
    // the mover-advantage term must separate the two evaluations.
    let state = onlineState();
    state = makeMove(state, 0)!; // X
    state = makeMove(state, 4)!; // O
    state = makeMove(state, 1)!; // X
    state = makeMove(state, 5)!; // O — X to move
    expect(state.currentPlayer).toBe(PlayerSymbol.X);
    const moving = evaluateNonTerminal(state, PlayerSymbol.X);
    const waiting = evaluateNonTerminal(
      { ...state, currentPlayer: PlayerSymbol.O },
      PlayerSymbol.X,
    );
    expect(moving).toBeGreaterThan(waiting);
  });
});

describe("MASTER solver-backed play", () => {
  it("takes an immediate winning placement in VANISH", () => {
    let s = onlineState();
    s = makeMove(s, 0)!;
    s = makeMove(s, 4)!;
    s = makeMove(s, 1)!;
    s = makeMove(s, 8)!;
    const move = getAIMove(s, AI_Difficulty.MASTER, PlayerSymbol.X);
    expect(move).toEqual({ from: null, to: 2 });
  });

  it("opens on an edge in VANISH", () => {
    const move = getAIMove(onlineState(), AI_Difficulty.MASTER, PlayerSymbol.X);
    expect(move).not.toBeNull();
    expect([1, 3, 5, 7]).toContain(move!.to);
  });

  it("blocks nothing in a lost position but still returns the slowest legal loss", () => {
    let s = onlineState();
    s = makeMove(s, 1)!;
    s = makeMove(s, 4)!;
    s = makeMove(s, 3)!;
    s = makeMove(s, 0)!;
    s = makeMove(s, 5)!;
    const move = getAIMove(s, AI_Difficulty.MASTER, PlayerSymbol.O);
    expect(move).not.toBeNull();
    expect(getValidMoves(s.board)).toContain(move!.to);
  });

  it("falls back to a legal move for unsupported states", () => {
    const s = { ...onlineState(), maxMoves: 4 };
    const move = getAIMove(s, AI_Difficulty.MASTER, PlayerSymbol.X);
    expect(move).not.toBeNull();
    expect(getValidMoves(s.board)).toContain(move!.to);
  });

  it("never returns an illegal move across a MOVE-variant game", () => {
    let s = createInitialGameState({
      gameMode: GameModes.ONLINE,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      variant: GameVariants.MOVE,
    });
    for (let ply = 0; ply < 40 && s.winner === null; ply += 1) {
      const move = getAIMove(s, AI_Difficulty.MASTER, s.currentPlayer);
      expect(move).not.toBeNull();
      const next = applyMove(s, move!);
      expect(next).not.toBeNull();
      s = next!;
    }
  });
});
