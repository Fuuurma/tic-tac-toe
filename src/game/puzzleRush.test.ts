import { describe, expect, it } from "vitest";
import { bestMoves, challengeStatus } from "./challenge";
import { GameVariants, PlayerSymbol } from "./constants";
import { applyMove, legalMoves, type Move } from "./logic";
import {
  RUSH_MIN_BUDGET,
  RUSH_START_BUDGET,
  dealRushPosition,
  playRushMove,
  replayRushPosition,
  rushBudget,
  rushMovesLeft,
  rushScore,
  rushTimeLimitMs,
  startRush,
  timeoutRush,
  type RushState,
} from "./puzzleRush";
import { solve } from "./solver";

solve(GameVariants.VANISH);

const solveCurrent = (state: RushState): RushState => {
  let current = state;
  const streak = state.streak;
  for (let guard = 0; guard < 8 && current.streak === streak && !current.over; guard += 1) {
    const game = current.game;
    if (!game) throw new Error("no game to solve");
    const [move] = bestMoves(game);
    if (!move) throw new Error("solver found no winning move");
    current = playRushMove(current, move);
  }
  return current;
};

const losingMove = (state: RushState): Move | null => {
  const game = state.game;
  if (!game) return null;
  for (const move of legalMoves(game)) {
    const next = applyMove(game, move, 0);
    if (!next || next.winner !== null) continue;
    const status = challengeStatus(next);
    if (!status?.forced) return move;
  }
  return null;
};

describe("rush budget", () => {
  it("starts loose and tightens monotonically to a floor", () => {
    expect(rushBudget(0)).toBe(RUSH_START_BUDGET);
    let previous = Infinity;
    for (let streak = 0; streak <= 40; streak += 1) {
      const budget = rushBudget(streak);
      expect(budget).toBeLessThanOrEqual(previous);
      expect(budget).toBeGreaterThanOrEqual(RUSH_MIN_BUDGET);
      previous = budget;
    }
    expect(rushBudget(40)).toBe(RUSH_MIN_BUDGET);
    expect(rushBudget(40)).toBeLessThan(rushBudget(0));
  });

  it("shrinks the clock as the streak grows", () => {
    let previous = Infinity;
    for (let streak = 0; streak <= 40; streak += 1) {
      const limit = rushTimeLimitMs(streak);
      expect(limit).toBeLessThanOrEqual(previous);
      expect(limit).toBeGreaterThan(0);
      previous = limit;
    }
    expect(rushTimeLimitMs(40)).toBeLessThan(rushTimeLimitMs(0));
  });
});

describe("dealRushPosition", () => {
  it("deals solver-verified forced wins within the current budget", () => {
    for (const seed of [1, 7, 42, 2026, 0xdeadbeef]) {
      for (const streak of [0, 2, 3, 5, 6, 9, 12]) {
        const position = dealRushPosition(seed, streak);
        expect(position).not.toBeNull();
        if (!position) continue;
        expect(position.budget).toBe(rushBudget(streak));
        const game = replayRushPosition(position.moves);
        expect(game).not.toBeNull();
        if (!game) continue;
        expect(game.currentPlayer).toBe(PlayerSymbol.X);
        const status = challengeStatus(game);
        expect(status?.forced).toBe(true);
        expect(status?.movesLeft).toBe(position.movesLeft);
        expect(position.movesLeft).toBeGreaterThanOrEqual(2);
        expect(position.movesLeft).toBeLessThanOrEqual(position.budget);
      }
    }
  });

  it("is deterministic for a seed and streak", () => {
    expect(dealRushPosition(99, 4)).toEqual(dealRushPosition(99, 4));
    expect(startRush(99)).toEqual(startRush(99));
  });

  it("deals different positions across a run", () => {
    const deals = new Set(
      Array.from({ length: 6 }, (_, streak) => JSON.stringify(dealRushPosition(5, streak)?.moves)),
    );
    expect(deals.size).toBeGreaterThan(1);
  });
});

describe("rush state machine", () => {
  it("starts at streak zero on a live position", () => {
    const state = startRush(11);
    expect(state.over).toBe(false);
    expect(rushScore(state)).toBe(0);
    expect(state.game?.currentPlayer).toBe(PlayerSymbol.X);
    expect(rushMovesLeft(state)).toBe(rushBudget(0));
  });

  it("advances the streak and deals the next position when a position is solved", () => {
    let state = startRush(11);
    for (let solved = 1; solved <= 7; solved += 1) {
      const firstMoves = state.position?.moves;
      state = solveCurrent(state);
      expect(state.over).toBe(false);
      expect(rushScore(state)).toBe(solved);
      expect(state.xMovesUsed).toBe(0);
      expect(state.position?.budget).toBe(rushBudget(solved));
      expect(state.position?.moves).not.toEqual(firstMoves);
    }
  });

  it("counts X moves against the budget while the win is still on", () => {
    const state = startRush(3);
    const game = state.game;
    if (!game) throw new Error("no game");
    const [move] = bestMoves(game);
    const next = playRushMove(state, move);
    expect(next.streak).toBe(state.streak);
    expect(next.over).toBe(false);
    expect(next.xMovesUsed).toBe(1);
    expect(rushMovesLeft(next)).toBe(rushBudget(0) - 1);
    expect(next.game?.currentPlayer).toBe(PlayerSymbol.X);
  });

  it("ends the run on the first move that lets the forced win slip", () => {
    for (const seed of [11, 12, 13, 14, 15]) {
      const state = startRush(seed);
      const move = losingMove(state);
      if (!move) continue;
      const ended = playRushMove(state, move);
      expect(ended.over).toBe(true);
      expect(ended.endReason).toBe("slipped");
      expect(rushScore(ended)).toBe(0);
      expect(playRushMove(ended, move)).toBe(ended);
      return;
    }
    throw new Error("no seed produced a position with a losing move");
  });

  it("fails a winning but too slow line once the budget is tight", () => {
    for (let seed = 1; seed < 60; seed += 1) {
      const state = startRush(seed);
      const position = dealRushPosition(seed, 9);
      if (!position || position.movesLeft !== position.budget) continue;
      const game = replayRushPosition(position.moves);
      if (!game) continue;
      const tight: RushState = { ...state, streak: 9, position, game, xMovesUsed: 0 };
      for (const move of legalMoves(game)) {
        const next = applyMove(game, move, 0);
        if (!next || next.winner !== null) continue;
        const status = challengeStatus(next);
        if (!status?.forced || status.movesLeft <= position.budget - 1) continue;
        const ended = playRushMove(tight, move);
        expect(ended.over).toBe(true);
        expect(ended.endReason).toBe("slipped");
        expect(rushScore(ended)).toBe(9);
        return;
      }
    }
    throw new Error("no tight position had a slow winning line");
  });

  it("ends the run on timeout and keeps the score", () => {
    const solvedOnce = solveCurrent(startRush(21));
    const ended = timeoutRush(solvedOnce);
    expect(ended.over).toBe(true);
    expect(ended.endReason).toBe("timeout");
    expect(rushScore(ended)).toBe(1);
    expect(timeoutRush(ended)).toBe(ended);
  });

  it("ignores illegal moves", () => {
    const state = startRush(8);
    const occupied = state.game?.board.findIndex((cell) => cell !== null) ?? 0;
    expect(playRushMove(state, { from: null, to: occupied })).toBe(state);
  });
});
