import { describe, expect, it } from "vitest";
import {
  buildAnalysisPosition,
  evaluateAnalysisPosition,
  type AnalysisPositionSetup,
} from "./analysisPosition";
import {
  Color,
  GAME_RULES,
  GameModes,
  GameStatus,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "./constants";
import {
  applyMove,
  createInitialGameState,
  legalMoves,
  type GameState,
} from "./logic";
import { lookupEntry, solve } from "./solver";

solve(GameVariants.VANISH);
solve(GameVariants.MOVE);
solve(GameVariants.SLIDE);

const setup = (
  variant: GameVariant,
  xQueue: readonly number[],
  oQueue: readonly number[],
  sideToMove: PlayerSymbol,
): AnalysisPositionSetup => ({ variant, xQueue, oQueue, sideToMove });

const build = (input: AnalysisPositionSetup): GameState => {
  const result = buildAnalysisPosition(input);
  if (!result.ok) throw new Error(`setup rejected: ${result.reason}`);
  return result.state;
};

const MATRIX: AnalysisPositionSetup[] = [];
for (const variant of [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
]) {
  MATRIX.push(
    setup(variant, [], [], PlayerSymbol.X),
    setup(variant, [0], [], PlayerSymbol.O),
    setup(variant, [4], [], PlayerSymbol.O),
    setup(variant, [1], [], PlayerSymbol.O),
    setup(variant, [0], [1], PlayerSymbol.X),
    setup(variant, [0, 2], [1], PlayerSymbol.O),
    setup(variant, [0, 2], [1, 3], PlayerSymbol.X),
    setup(variant, [0, 2, 6], [1, 3], PlayerSymbol.O),
    setup(variant, [0, 2, 6], [1, 3, 5], PlayerSymbol.X),
    setup(variant, [0, 2, 6], [1, 3, 5], PlayerSymbol.O),
  );
}

describe("buildAnalysisPosition rejections", () => {
  const base = setup(
    GameVariants.VANISH,
    [0],
    [1],
    PlayerSymbol.X,
  );

  it("rejects an unknown variant", () => {
    expect(
      buildAnalysisPosition({
        ...base,
        variant: "NOPE" as unknown as GameVariant,
      }),
    ).toEqual({ ok: false, reason: "bad-variant" });
    const result = buildAnalysisPosition(
      null as unknown as AnalysisPositionSetup,
    );
    expect(result.ok).toBe(false);
  });

  it("rejects cells outside 0-8 or non-integers", () => {
    const badQueues: unknown[] = [
      [9],
      [-1],
      [1.5],
      [Number.NaN],
      ["3"],
      [null],
      "012",
      {},
      null,
    ];
    for (const xQueue of badQueues) {
      expect(
        buildAnalysisPosition({
          ...base,
          xQueue: xQueue as readonly number[],
        }),
        JSON.stringify(xQueue),
      ).toEqual({ ok: false, reason: "bad-cell" });
    }
    expect(
      buildAnalysisPosition({
        ...base,
        oQueue: {} as readonly number[],
      }),
    ).toEqual({ ok: false, reason: "bad-cell" });
  });

  it("rejects queues longer than MAX_MOVES_PER_PLAYER", () => {
    expect(
      buildAnalysisPosition({ ...base, xQueue: [0, 2, 4, 6] }),
    ).toEqual({ ok: false, reason: "too-many-marks" });
    expect(
      buildAnalysisPosition({ ...base, oQueue: [1, 3, 5, 7] }),
    ).toEqual({ ok: false, reason: "too-many-marks" });
  });

  it("rejects repeated cells within or across queues", () => {
    expect(
      buildAnalysisPosition({ ...base, xQueue: [0, 2], oQueue: [2, 4] }),
    ).toEqual({ ok: false, reason: "overlapping-cells" });
    expect(
      buildAnalysisPosition({ ...base, xQueue: [0, 0, 2] }),
    ).toEqual({ ok: false, reason: "overlapping-cells" });
    expect(
      buildAnalysisPosition({ ...base, oQueue: [1, 1] }),
    ).toEqual({ ok: false, reason: "overlapping-cells" });
  });

  it("rejects mark counts that break alternation", () => {
    expect(
      buildAnalysisPosition(setup(GameVariants.VANISH, [0, 2], [], PlayerSymbol.X)),
    ).toEqual({ ok: false, reason: "count-parity" });
    expect(
      buildAnalysisPosition(setup(GameVariants.VANISH, [], [1], PlayerSymbol.X)),
    ).toEqual({ ok: false, reason: "count-parity" });
    expect(
      buildAnalysisPosition(
        setup(GameVariants.VANISH, [0, 2, 6], [1], PlayerSymbol.O),
      ),
    ).toEqual({ ok: false, reason: "count-parity" });
    expect(
      buildAnalysisPosition(
        setup(GameVariants.VANISH, [0], [1, 3, 5], PlayerSymbol.X),
      ),
    ).toEqual({ ok: false, reason: "count-parity" });
  });

  it("rejects the wrong side to move below the (3,3) cap", () => {
    expect(
      buildAnalysisPosition(setup(GameVariants.VANISH, [], [], PlayerSymbol.O)),
    ).toEqual({ ok: false, reason: "side-to-move" });
    expect(
      buildAnalysisPosition(setup(GameVariants.VANISH, [0], [1], PlayerSymbol.O)),
    ).toEqual({ ok: false, reason: "side-to-move" });
    expect(
      buildAnalysisPosition(setup(GameVariants.VANISH, [0, 2], [1], PlayerSymbol.X)),
    ).toEqual({ ok: false, reason: "side-to-move" });
    expect(
      buildAnalysisPosition(
        setup(GameVariants.VANISH, [0, 2, 6], [1, 3], PlayerSymbol.X),
      ),
    ).toEqual({ ok: false, reason: "side-to-move" });
    expect(
      buildAnalysisPosition(
        setup(
          GameVariants.VANISH,
          [0],
          [1],
          "Q" as unknown as PlayerSymbol,
        ),
      ),
    ).toEqual({ ok: false, reason: "side-to-move" });
  });

  it("accepts either side to move at (3,3)", () => {
    for (const sideToMove of [PlayerSymbol.X, PlayerSymbol.O]) {
      const result = buildAnalysisPosition(
        setup(GameVariants.VANISH, [0, 2, 6], [1, 3, 5], sideToMove),
      );
      expect(result.ok).toBe(true);
    }
  });

  it("rejects positions where either side already holds a line", () => {
    expect(
      buildAnalysisPosition(
        setup(GameVariants.VANISH, [0, 1, 2], [3, 4], PlayerSymbol.O),
      ),
    ).toEqual({ ok: false, reason: "already-won" });
    expect(
      buildAnalysisPosition(
        setup(GameVariants.VANISH, [0, 4, 8], [1, 3, 5], PlayerSymbol.X),
      ),
    ).toEqual({ ok: false, reason: "already-won" });
    expect(
      buildAnalysisPosition(
        setup(GameVariants.VANISH, [0, 2, 6], [1, 4, 7], PlayerSymbol.O),
      ),
    ).toEqual({ ok: false, reason: "already-won" });
    expect(
      buildAnalysisPosition(
        setup(GameVariants.MOVE, [3, 4, 5], [6, 7, 8], PlayerSymbol.O),
      ),
    ).toEqual({ ok: false, reason: "already-won" });
  });
});

describe("buildAnalysisPosition state", () => {
  it("derives board, ledgers and metadata from the setup", () => {
    const result = buildAnalysisPosition(
      setup(GameVariants.VANISH, [0, 4], [2], PlayerSymbol.O),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { state } = result;
    expect(state.board[0]).toBe(PlayerSymbol.X);
    expect(state.board[4]).toBe(PlayerSymbol.X);
    expect(state.board[2]).toBe(PlayerSymbol.O);
    expect(state.board[1]).toBeNull();
    expect(state.board[8]).toBeNull();
    expect(state.moves[PlayerSymbol.X]).toEqual([0, 4]);
    expect(state.moves[PlayerSymbol.O]).toEqual([2]);
    expect(state.currentPlayer).toBe(PlayerSymbol.O);
    expect(state.variant).toBe(GameVariants.VANISH);
    expect(state.winner).toBeNull();
    expect(state.winningCombination).toBeNull();
    expect(state.gameStatus).toBe(GameStatus.ACTIVE);
    expect(state.maxMoves).toBe(GAME_RULES.MAX_MOVES_PER_PLAYER);
    expect(state.moveCount).toBe(3);
  });

  it("copies the queues so caller mutation cannot reach the state", () => {
    const xQueue = [0, 4];
    const oQueue = [2];
    const state = build(
      setup(GameVariants.VANISH, xQueue, oQueue, PlayerSymbol.O),
    );
    xQueue.push(8);
    oQueue.length = 0;
    expect(state.moves[PlayerSymbol.X]).toEqual([0, 4]);
    expect(state.moves[PlayerSymbol.O]).toEqual([2]);
    expect(state.board[8]).toBeNull();
  });

  it("flags the oldest mark for eviction only for evicting variants at the cap", () => {
    for (const variant of [GameVariants.VANISH, GameVariants.SLIDE]) {
      const state = build(
        setup(variant, [0, 2, 6], [1, 3, 5], PlayerSymbol.X),
      );
      expect(state.nextToRemove).toEqual({
        [PlayerSymbol.X]: 0,
        [PlayerSymbol.O]: 1,
      });
    }
    const moved = build(
      setup(GameVariants.MOVE, [0, 2, 6], [1, 3, 5], PlayerSymbol.X),
    );
    expect(moved.nextToRemove).toEqual({
      [PlayerSymbol.X]: null,
      [PlayerSymbol.O]: null,
    });
  });

  it("flags nextToRemove per player only for the capped queue", () => {
    const state = build(
      setup(GameVariants.VANISH, [0, 2, 6], [1, 3], PlayerSymbol.O),
    );
    expect(state.nextToRemove).toEqual({
      [PlayerSymbol.X]: 0,
      [PlayerSymbol.O]: null,
    });
  });
});

describe("buildAnalysisPosition engine compatibility", () => {
  it("evicts the mover's queue[0] on the next Vanish placement", () => {
    const state = build(
      setup(GameVariants.VANISH, [0, 2, 6], [1, 3, 5], PlayerSymbol.X),
    );
    const next = applyMove(state, { from: null, to: 8 });
    expect(next).not.toBeNull();
    if (next === null) return;
    expect(next.moves[PlayerSymbol.X]).toEqual([2, 6, 8]);
    expect(next.board[0]).toBeNull();
    expect(next.board[8]).toBe(PlayerSymbol.X);
    expect(next.currentPlayer).toBe(PlayerSymbol.O);
    expect(next.gameStatus).toBe(GameStatus.ACTIVE);
  });

  it("evicts O's queue[0] when O moves at the Vanish cap", () => {
    const state = build(
      setup(GameVariants.VANISH, [0, 2, 6], [1, 3, 5], PlayerSymbol.O),
    );
    const next = applyMove(state, { from: null, to: 8 });
    expect(next).not.toBeNull();
    if (next === null) return;
    expect(next.moves[PlayerSymbol.O]).toEqual([3, 5, 8]);
    expect(next.board[1]).toBeNull();
    expect(next.board[8]).toBe(PlayerSymbol.O);
    expect(next.currentPlayer).toBe(PlayerSymbol.X);
  });

  it("has legal moves for every accepted non-terminal setup", () => {
    for (const input of MATRIX) {
      const state = build(input);
      expect(
        legalMoves(state).length,
        JSON.stringify(input),
      ).toBeGreaterThan(0);
    }
  });

  it("matches the engine state produced by replaying the same moves", () => {
    const replay = (
      cells: readonly number[],
    ): GameState => {
      const initial = createInitialGameState(
        {
          gameMode: GameModes.VS_FRIEND,
          variant: GameVariants.VANISH,
          playerXName: "X",
          playerOName: "O",
          playerColor: Color.RED,
          opponentColor: Color.BLUE,
        },
        0,
      );
      let current = initial;
      for (const cell of cells) {
        const next = applyMove(current, { from: null, to: cell });
        if (next === null) throw new Error(`replay move ${cell} rejected`);
        current = next;
      }
      return current;
    };
    const expectSamePosition = (built: GameState, engine: GameState) => {
      expect(built.board).toEqual(engine.board);
      expect(built.moves).toEqual(engine.moves);
      expect(built.currentPlayer).toBe(engine.currentPlayer);
      expect(built.nextToRemove).toEqual(engine.nextToRemove);
      expect(built.gameStatus).toBe(engine.gameStatus);
      expect(built.variant).toBe(engine.variant);
    };
    const xToMove = build(
      setup(GameVariants.VANISH, [0, 2, 6], [1, 3, 5], PlayerSymbol.X),
    );
    expectSamePosition(xToMove, replay([0, 1, 2, 3, 6, 5]));
    const oToMove = build(
      setup(GameVariants.VANISH, [2, 6, 8], [1, 3, 5], PlayerSymbol.O),
    );
    expectSamePosition(oToMove, replay([0, 1, 2, 3, 6, 5, 8]));
  });
});

describe("evaluateAnalysisPosition", () => {
  it("evaluates the empty VANISH position as a win in 13 plies", () => {
    const state = build(setup(GameVariants.VANISH, [], [], PlayerSymbol.X));
    expect(evaluateAnalysisPosition(state)).toEqual({
      kind: "evaluated",
      outcome: "win",
      plies: 13,
    });
  });

  it("reads the verdict for the side to move", () => {
    const edge = build(setup(GameVariants.VANISH, [1], [], PlayerSymbol.O));
    expect(evaluateAnalysisPosition(edge)).toEqual({
      kind: "evaluated",
      outcome: "loss",
      plies: 12,
    });
    const center = build(setup(GameVariants.VANISH, [4], [], PlayerSymbol.O));
    const evaluation = evaluateAnalysisPosition(center);
    expect(evaluation.kind).toBe("evaluated");
    if (evaluation.kind === "evaluated") {
      expect(evaluation.outcome).toBe("undecided");
    }
  });

  it("agrees with a direct lookupEntry call on every accepted setup", () => {
    for (const input of MATRIX) {
      const state = build(input);
      const evaluation = evaluateAnalysisPosition(state);
      const entry = lookupEntry(input.variant, state);
      expect(entry, JSON.stringify(input)).not.toBeNull();
      if (entry === null) continue;
      expect(evaluation, JSON.stringify(input)).toEqual({
        kind: "evaluated",
        outcome: entry.outcome,
        plies: entry.plies,
      });
    }
  });

  it("returns unsupported for positions outside the solver bounds", () => {
    const state = build(setup(GameVariants.VANISH, [0], [1], PlayerSymbol.X));
    expect(
      evaluateAnalysisPosition({
        ...state,
        maxMoves: GAME_RULES.MAX_MOVES_PER_PLAYER + 1,
      }),
    ).toEqual({ kind: "unsupported" });
    expect(
      evaluateAnalysisPosition({ ...state, board: [...state.board, null] }),
    ).toEqual({ kind: "unsupported" });
  });

  it("returns unsupported when the ledger key is absent from the tables", () => {
    const state = build(
      setup(GameVariants.VANISH, [0, 2], [1, 3], PlayerSymbol.X),
    );
    const doctored: GameState = {
      ...state,
      moves: {
        [PlayerSymbol.X]: [0, 0, 2],
        [PlayerSymbol.O]: [1, 3, 5],
      },
    };
    expect(evaluateAnalysisPosition(doctored)).toEqual({
      kind: "unsupported",
    });
  });

  it("never throws on malformed state", () => {
    expect(
      evaluateAnalysisPosition(null as unknown as GameState),
    ).toEqual({ kind: "unsupported" });
    expect(evaluateAnalysisPosition({} as GameState)).toEqual({
      kind: "unsupported",
    });
  });
});
