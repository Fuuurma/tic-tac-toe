import { beforeAll, describe, expect, it, vi } from "vitest";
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
  legalMoves,
  type GameState,
  type Move,
} from "./logic";
import {
  RIVAL_MAX_LEVEL,
  RIVAL_MIN_LEVEL,
  RIVAL_START_LEVEL,
  isRivalLevel,
  nextRivalLevel,
  rivalMove,
} from "./rival";
import { lookupEntry, solve } from "./solver";

const VARIANTS: readonly GameVariant[] = [
  GameVariants.VANISH,
  GameVariants.MOVE,
  GameVariants.SLIDE,
];

const startState = (variant: GameVariant): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant,
      playerXName: "X",
      playerOName: "O",
      playerColor: Color.RED,
      opponentColor: Color.BLUE,
    },
    0,
  );

const seededRandom = (seed: number): (() => number) => {
  let value = seed >>> 0;
  return () => {
    value = (1664525 * value + 1013904223) >>> 0;
    return value / 0x1_0000_0000;
  };
};

const sameMove = (left: Move, right: Move): boolean =>
  left.from === right.from && left.to === right.to;

const isLegal = (state: GameState, move: Move): boolean =>
  legalMoves(state).some((candidate) => sameMove(candidate, move));

const winsNow = (state: GameState, move: Move): boolean =>
  applyMove(state, move, 0)?.winner === state.currentPlayer;

const playGame = (
  variant: GameVariant,
  xLevel: number,
  oLevel: number,
  random: () => number,
  maxPlies = 120,
): GameState => {
  let state = startState(variant);
  for (let ply = 0; ply < maxPlies && state.winner === null; ply += 1) {
    const level = state.currentPlayer === PlayerSymbol.X ? xLevel : oLevel;
    const move = rivalMove(state, level, random);
    if (move === null) break;
    const next = applyMove(state, move, 0);
    if (next === null) break;
    state = next;
  }
  return state;
};

const winRate = (
  variant: GameVariant,
  strongLevel: number,
  weakLevel: number,
  rounds: number,
  seed: number,
): number => {
  let wins = 0;
  let games = 0;
  for (let round = 0; round < rounds; round += 1) {
    for (const strongSymbol of [PlayerSymbol.X, PlayerSymbol.O]) {
      const strongIsX = strongSymbol === PlayerSymbol.X;
      const final = playGame(
        variant,
        strongIsX ? strongLevel : weakLevel,
        strongIsX ? weakLevel : strongLevel,
        seededRandom(seed + round),
      );
      games += 1;
      if (final.winner === strongSymbol) wins += 1;
    }
  }
  return wins / games;
};

const winningPosition = (variant: GameVariant): GameState => {
  let state = startState(variant);
  for (const to of [0, 4, 1, 5]) {
    const next = applyMove(state, { from: null, to }, 0);
    if (next === null) throw new Error(`setup move ${to} was rejected`);
    state = next;
  }
  return state;
};

describe("rival", () => {
  it("returns null until the solver tables are installed", async () => {
    vi.resetModules();
    const fresh = await import("./rival");
    for (const variant of VARIANTS) {
      expect(fresh.rivalMove(startState(variant), 5, () => 0.5)).toBeNull();
    }
  });

  it("accepts only integer levels inside the range", () => {
    for (let level = RIVAL_MIN_LEVEL; level <= RIVAL_MAX_LEVEL; level += 1) {
      expect(isRivalLevel(level), `level ${level}`).toBe(true);
    }
    for (const value of [0, 11, -1, 1.5, "5", null, undefined, NaN, Infinity, {}]) {
      expect(isRivalLevel(value), String(value)).toBe(false);
    }
  });

  it("clamps the level after a win or a loss", () => {
    expect(RIVAL_MIN_LEVEL).toBe(1);
    expect(RIVAL_MAX_LEVEL).toBe(10);
    expect(RIVAL_START_LEVEL).toBe(3);
    expect(nextRivalLevel(1, false)).toBe(1);
    expect(nextRivalLevel(1, true)).toBe(2);
    expect(nextRivalLevel(5, true)).toBe(6);
    expect(nextRivalLevel(5, false)).toBe(4);
    expect(nextRivalLevel(10, true)).toBe(10);
    expect(nextRivalLevel(10, false)).toBe(9);
  });

  describe("with solver tables", () => {
    beforeAll(() => {
      for (const variant of VARIANTS) solve(variant);
    }, 30_000);

    it("only ever returns legal moves", () => {
      for (const variant of VARIANTS) {
        for (let seed = 0; seed < 3; seed += 1) {
          const random = seededRandom(0x51de + seed);
          let state = startState(variant);
          for (let ply = 0; ply < 60 && state.winner === null; ply += 1) {
            const level = (ply % RIVAL_MAX_LEVEL) + 1;
            const move = rivalMove(state, level, random);
            expect(move, `${variant} seed ${seed} ply ${ply}`).not.toBeNull();
            expect(isLegal(state, move!), `${variant} seed ${seed} ply ${ply}`).toBe(
              true,
            );
            state = applyMove(state, move!, 0)!;
          }
        }
      }
    }, 30_000);

    it("always takes an immediate win at every level", () => {
      for (const variant of VARIANTS) {
        const state = winningPosition(variant);
        const winning = legalMoves(state).filter((move) => winsNow(state, move));
        expect(winning.length, variant).toBeGreaterThan(0);
        for (let level = RIVAL_MIN_LEVEL; level <= RIVAL_MAX_LEVEL; level += 1) {
          const move = rivalMove(state, level, seededRandom(level));
          expect(move, `${variant} level ${level}`).not.toBeNull();
          expect(
            winning.some((candidate) => sameMove(candidate, move!)),
            `${variant} level ${level}`,
          ).toBe(true);
        }
      }
    }, 30_000);

    it("level 10 never moves from a non-losing position to a losing one", () => {
      let checked = 0;
      for (const variant of VARIANTS) {
        for (let seed = 0; seed < 3; seed += 1) {
          const random = seededRandom(0x1e10 + seed);
          let state = startState(variant);
          for (let ply = 0; ply < 120 && state.winner === null; ply += 1) {
            const current = lookupEntry(variant, state);
            if (current && current.outcome !== "loss") {
              const move = rivalMove(state, RIVAL_MAX_LEVEL, seededRandom(seed * 1000 + ply));
              expect(move, `${variant} seed ${seed} ply ${ply}`).not.toBeNull();
              const next = applyMove(state, move!, 0)!;
              if (next.winner === null) {
                expect(
                  lookupEntry(variant, next)?.outcome,
                  `${variant} seed ${seed} ply ${ply}`,
                ).not.toBe("win");
              }
              checked += 1;
            }
            const follower = rivalMove(state, (ply % RIVAL_MAX_LEVEL) + 1, random);
            if (follower === null) break;
            const nextState = applyMove(state, follower, 0);
            if (nextState === null) break;
            state = nextState;
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
    }, 30_000);

    it("level 7 beats level 1 and level 10 beats level 4 in most seeded games", () => {
      for (const variant of VARIANTS) {
        expect(winRate(variant, 7, 1, 30, 0x7a11), `${variant} 7v1`).toBeGreaterThan(0.6);
        expect(winRate(variant, 10, 4, 30, 0x7a12), `${variant} 10v4`).toBeGreaterThan(0.6);
      }
    }, 30_000);
  });
});
