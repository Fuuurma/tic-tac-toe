import { describe, expect, it } from "vitest";
import {
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  type GameVariant,
} from "./constants";
import {
  applyMove,
  createInitialGameState,
  freshGameState,
  isAdjacent,
  type GameState,
  type Move,
} from "./logic";
import { analyzeTactics } from "./tactics";

const stateFor = (variant: GameVariant = GameVariants.VANISH): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_FRIEND,
      variant,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      turnDurationMs: null,
    },
    0,
  );

const play = (state: GameState, cells: readonly number[]): GameState => {
  let current = state;
  for (const cell of cells) {
    const next = applyMove(current, { from: null, to: cell }, 0);
    if (!next) throw new Error(`move to ${cell} rejected`);
    current = next;
  }
  return current;
};

const placement = (to: number): Move => ({ from: null, to });
const shift = (from: number, to: number): Move => ({ from, to });

const deepFreeze = <T>(value: T): T => {
  if (value !== null && typeof value === "object") {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
};

describe("analyzeTactics", () => {
  it("reports the variant and enumerates placements on a fresh board", () => {
    for (const variant of [
      GameVariants.VANISH,
      GameVariants.MOVE,
      GameVariants.SLIDE,
    ]) {
      const summary = analyzeTactics(stateFor(variant));
      expect(summary.variant).toBe(variant);
      expect(summary.legalMoves).toHaveLength(9);
      expect(summary.legalMoves.every((move) => move.from === null)).toBe(true);
    }
  });

  it("scopes shifts by variant once every ledger is full", () => {
    const vanish = analyzeTactics(play(stateFor(GameVariants.VANISH), [0, 3, 1, 4, 5, 8]));
    expect(vanish.legalMoves).toHaveLength(3);
    expect(vanish.legalMoves.every((move) => move.from === null)).toBe(true);

    const move = analyzeTactics(play(stateFor(GameVariants.MOVE), [0, 3, 1, 4, 5, 8]));
    const moveShifts = move.legalMoves.filter((candidate) => candidate.from !== null);
    expect(moveShifts).toHaveLength(9);
    expect(moveShifts.some((candidate) => candidate.from === 0 && candidate.to === 6)).toBe(true);

    const slide = analyzeTactics(play(stateFor(GameVariants.SLIDE), [0, 3, 1, 5, 4, 8]));
    const slideShifts = slide.legalMoves.filter((candidate) => candidate.from !== null);
    expect(slideShifts.length).toBeGreaterThan(0);
    expect(
      slideShifts.every(
        (candidate) => candidate.from !== null && isAdjacent(candidate.from, candidate.to),
      ),
    ).toBe(true);
    expect(slideShifts.some((candidate) => candidate.from === 0 && candidate.to === 6)).toBe(false);
  });

  it("finds the winning placement in VANISH", () => {
    const summary = analyzeTactics(play(stateFor(GameVariants.VANISH), [0, 3, 1, 4]));
    expect(summary.winningMoves).toEqual([placement(2)]);
  });

  it("finds the winning placement in MOVE", () => {
    const summary = analyzeTactics(play(stateFor(GameVariants.MOVE), [0, 3, 1, 4]));
    expect(summary.winningMoves).toEqual([placement(2)]);
  });

  it("finds a winning shift in MOVE", () => {
    const summary = analyzeTactics(play(stateFor(GameVariants.MOVE), [0, 3, 1, 4, 5, 8]));
    expect(summary.winningMoves).toEqual([shift(5, 2)]);
  });

  it("finds a winning adjacent shift in SLIDE", () => {
    const summary = analyzeTactics(play(stateFor(GameVariants.SLIDE), [0, 3, 1, 5, 4, 8]));
    expect(summary.winningMoves).toEqual([placement(7), shift(4, 2)]);
  });

  it("lists the opponent's immediate wins and the forced block as the only safe move", () => {
    const summary = analyzeTactics(play(stateFor(GameVariants.VANISH), [0, 3, 8, 4]));
    expect(summary.opponentImmediateWins).toEqual([placement(5)]);
    expect(summary.safeMoves).toEqual([placement(5)]);
  });

  it("keeps a winning move safe and drops a move that allows a reply win", () => {
    const summary = analyzeTactics(play(stateFor(GameVariants.VANISH), [0, 3, 1, 4]));
    expect(summary.opponentImmediateWins).toEqual([placement(5)]);
    expect(summary.safeMoves).toEqual([placement(2), placement(5)]);
    expect(summary.safeMoves).not.toContainEqual(placement(6));
  });

  it("reports eviction risk from nextToRemove, keyed to the player to move", () => {
    const vanish = analyzeTactics(play(stateFor(GameVariants.VANISH), [0, 3, 1, 4, 5, 8]));
    expect(vanish.evictionRisk).toEqual({ current: 0, opponent: 3 });

    const vanishOpponentTurn = analyzeTactics(
      play(stateFor(GameVariants.VANISH), [0, 3, 1, 4, 5, 8, 2]),
    );
    expect(vanishOpponentTurn.evictionRisk).toEqual({ current: 3, opponent: 1 });

    const slide = analyzeTactics(play(stateFor(GameVariants.SLIDE), [0, 3, 1, 5, 4, 8]));
    expect(slide.evictionRisk).toEqual({ current: 0, opponent: 3 });

    const move = analyzeTactics(play(stateFor(GameVariants.MOVE), [0, 3, 1, 4, 5, 8]));
    expect(move.evictionRisk).toEqual({ current: null, opponent: null });
  });

  it("returns empty move lists for completed games in every variant", () => {
    const cases: Array<[GameVariant, number[]]> = [
      [GameVariants.VANISH, [0, 3, 1, 4, 2]],
      [GameVariants.MOVE, [0, 3, 1, 4, 2]],
      [GameVariants.SLIDE, [0, 3, 1, 5, 2]],
    ];
    for (const [variant, cells] of cases) {
      const state = play(stateFor(variant), cells);
      expect(state.winner).toBe(PlayerSymbol.X);
      const summary = analyzeTactics(state);
      expect(summary.variant).toBe(variant);
      expect(summary.legalMoves).toEqual([]);
      expect(summary.winningMoves).toEqual([]);
      expect(summary.opponentImmediateWins).toEqual([]);
      expect(summary.safeMoves).toEqual([]);
    }
  });

  it("returns empty move lists for a waiting game", () => {
    expect(analyzeTactics(freshGameState())).toEqual({
      variant: GameVariants.VANISH,
      legalMoves: [],
      winningMoves: [],
      opponentImmediateWins: [],
      safeMoves: [],
      evictionRisk: { current: null, opponent: null },
    });
  });

  it("does not mutate the input state", () => {
    const state = deepFreeze(play(stateFor(GameVariants.VANISH), [0, 3, 1, 4]));
    const snapshot = JSON.stringify(state);
    const summary = analyzeTactics(state);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(summary.legalMoves.length).toBeGreaterThan(0);
    expect(summary.winningMoves.length).toBeGreaterThan(0);
  });
});
