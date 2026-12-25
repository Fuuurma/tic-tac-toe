import { describe, expect, it, vi } from "vitest";
import {
  DAILY_VARIANT_START,
  dailyPuzzleForDate,
  dailyPuzzleMoves,
  dailyVariantForDate,
} from "./dailyPuzzle";
import { challengeStatus } from "./challenge";
import { solve } from "./solver";
import {
  applyMove,
  createInitialGameState,
  isGameActive,
  type GameState,
  type Move,
} from "./logic";
import {
  AI_Difficulty,
  Color,
  GameModes,
  GameVariants,
  PlayerSymbol,
  PlayerTypes,
  type GameVariant,
} from "./constants";

solve(GameVariants.VANISH);

const puzzleState = (variant: GameVariant): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant,
      playerXName: "Human",
      playerOName: "Master",
      playerColor: Color.BLUE,
      opponentColor: Color.RED,
      humanSymbol: PlayerSymbol.X,
      opponentType: PlayerTypes.COMPUTER,
      aiDifficulty: AI_Difficulty.MASTER,
      turnDurationMs: null,
    },
    0,
  );

const replay = (
  moves: Move[],
  variant: GameVariant = GameVariants.VANISH,
): GameState => {
  let state = puzzleState(variant);
  for (const move of moves) {
    const next = applyMove(state, move, 0);
    if (!next) throw new Error(`replay move to ${move.to} was rejected`);
    state = next;
  }
  return state;
};

const sampledDates: string[] = Array.from({ length: 14 }, (_, i) => {
  const day = i + 1;
  return `2026-03-${day < 10 ? `0${day}` : `${day}`}`;
});

const MALFORMED_DATES = [
  "",
  "2026-3-01",
  "2026-03-1",
  "20260301",
  "2026/03/01",
  "2026-03",
  "2026-03-01 ",
  " 2026-03-01",
  "2026-03-01T00:00:00Z",
  "abcd-ef-gh",
  "2026-00-10",
  "2026-13-10",
  "2026-01-00",
  "2026-01-32",
  "2026-04-31",
  "2026-02-30",
  "2023-02-29",
  "1900-02-29",
  "2026-06-31",
  "999-03-01",
  "10000-03-01",
];

const expectForcedWin = (moves: Move[], variant: GameVariant): void => {
  expect(moves.length).toBeGreaterThan(0);
  const state = replay(moves, variant);
  expect(isGameActive(state)).toBe(true);
  expect(state.currentPlayer).toBe(PlayerSymbol.X);
  const status = challengeStatus(state);
  expect(status).not.toBeNull();
  expect(status?.forced).toBe(true);
  expect(status?.movesLeft).toBeGreaterThanOrEqual(2);
  expect(status?.movesLeft).toBeLessThanOrEqual(4);
};

const expectPuzzle = (isoDate: string): Move[] => {
  const moves = dailyPuzzleMoves(isoDate);
  expect(moves).not.toBeNull();
  const puzzle = moves as Move[];
  for (const move of puzzle) {
    expect(move.from).toBeNull();
    expect(Number.isInteger(move.to)).toBe(true);
    expect(move.to).toBeGreaterThanOrEqual(0);
    expect(move.to).toBeLessThanOrEqual(8);
  }
  expectForcedWin(puzzle, GameVariants.VANISH);
  return puzzle;
};

const expectRotatingPuzzle = (isoDate: string, variant: GameVariant): Move[] => {
  const puzzle = dailyPuzzleForDate(isoDate);
  expect(puzzle).not.toBeNull();
  if (!puzzle) throw new Error(`no puzzle generated for ${isoDate}`);
  expect(puzzle.variant).toBe(variant);
  expectForcedWin(puzzle.moves, variant);
  return puzzle.moves;
};

describe("dailyPuzzleMoves", () => {
  it("returns the identical move list for the same date on repeated calls", () => {
    const first = dailyPuzzleMoves("2026-03-01");
    const second = dailyPuzzleMoves("2026-03-01");
    expect(first).not.toBeNull();
    expect(second).toEqual(first);
    const mutated = dailyPuzzleMoves("2026-03-01") as Move[];
    mutated.push({ from: null, to: 0 });
    mutated[0].to = (mutated[0].to + 1) % 9;
    expect(dailyPuzzleMoves("2026-03-01")).toEqual(first);
  });

  it("keeps pre-cutoff move bytes identical to the captured Vanish goldens", () => {
    expect(JSON.stringify(dailyPuzzleMoves("2026-03-01"))).toBe(
      '[{"from":null,"to":4},{"from":null,"to":6},{"from":null,"to":1},{"from":null,"to":5},{"from":null,"to":3},{"from":null,"to":0},{"from":null,"to":8},{"from":null,"to":4}]',
    );
    expect(JSON.stringify(dailyPuzzleMoves("2026-12-21"))).toBe(
      '[{"from":null,"to":5},{"from":null,"to":4},{"from":null,"to":0},{"from":null,"to":8}]',
    );
  }, 120_000);

  it("returns null for malformed dates instead of throwing", () => {
    for (const isoDate of MALFORMED_DATES) {
      expect(dailyPuzzleMoves(isoDate), isoDate).toBeNull();
    }
    expect(dailyPuzzleMoves(null as unknown as string)).toBeNull();
    expect(dailyPuzzleMoves(undefined as unknown as string)).toBeNull();
    expect(dailyPuzzleMoves(20260301 as unknown as string)).toBeNull();
  });

  it("accepts a leap day in a leap year", () => {
    expectPuzzle("2024-02-29");
    expectPuzzle("2000-02-29");
  }, 120_000);

  it("yields a forced win in 2 to 4 X moves for 14 consecutive sampled dates", () => {
    for (const isoDate of sampledDates) {
      expectPuzzle(isoDate);
    }
  }, 120_000);

  it("produces distinct move lists for distinct sampled dates", () => {
    const puzzles = sampledDates.map((isoDate) =>
      JSON.stringify(expectPuzzle(isoDate)),
    );
    expect(new Set(puzzles).size).toBe(sampledDates.length);
    expect(puzzles[0]).not.toBe(puzzles[1]);
  }, 120_000);
});

describe("dailyVariantForDate", () => {
  it("keeps every date before the cutoff on Vanish", () => {
    expect(DAILY_VARIANT_START).toBe("2026-12-22");
    for (const isoDate of ["0001-01-01", "2024-02-29", "2026-12-21"]) {
      expect(dailyVariantForDate(isoDate), isoDate).toBe(GameVariants.VANISH);
    }
  });

  it("uses the UTC weekday rotation from the cutoff date", () => {
    expect(dailyVariantForDate("2026-12-22")).toBe(GameVariants.SLIDE);
    expect(dailyVariantForDate("2026-12-23")).toBe(GameVariants.VANISH);
    expect(dailyVariantForDate("2026-12-24")).toBe(GameVariants.MOVE);
    expect(dailyVariantForDate("2026-12-25")).toBe(GameVariants.SLIDE);
  });

  it("gives every variant at least two days in each post-cutoff week", () => {
    for (const monday of ["2026-12-28", "2027-01-04"]) {
      const counts = new Map<GameVariant, number>();
      for (let day = 0; day < 7; day += 1) {
        const date = new Date(`${monday}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + day);
        const isoDate = date.toISOString().slice(0, 10);
        const variant = dailyVariantForDate(isoDate);
        counts.set(variant, (counts.get(variant) ?? 0) + 1);
      }
      expect(counts.get(GameVariants.VANISH)).toBeGreaterThanOrEqual(2);
      expect(counts.get(GameVariants.MOVE)).toBeGreaterThanOrEqual(2);
      expect(counts.get(GameVariants.SLIDE)).toBeGreaterThanOrEqual(2);
    }
  });

  it("returns Vanish for malformed dates", () => {
    for (const isoDate of MALFORMED_DATES) {
      expect(dailyVariantForDate(isoDate), isoDate).toBe(GameVariants.VANISH);
    }
    expect(dailyVariantForDate(null as unknown as string)).toBe(GameVariants.VANISH);
    expect(dailyVariantForDate(undefined as unknown as string)).toBe(GameVariants.VANISH);
  });
});

describe("dailyPuzzleForDate", () => {
  it("keeps pre-cutoff and post-cutoff Vanish days on the legacy date seed", () => {
    for (const isoDate of ["2026-12-21", "2026-12-23"]) {
      const moves = dailyPuzzleMoves(isoDate);
      expect(moves).not.toBeNull();
      expect(dailyPuzzleForDate(isoDate)).toEqual({
        variant: GameVariants.VANISH,
        moves,
      });
    }
  }, 120_000);

  it("returns solver-verified forced wins for sampled post-cutoff dates in each variant", () => {
    const samples: [string, GameVariant][] = [
      ["2026-12-22", GameVariants.SLIDE],
      ["2026-12-23", GameVariants.VANISH],
      ["2026-12-24", GameVariants.MOVE],
      ["2026-12-25", GameVariants.SLIDE],
      ["2026-12-28", GameVariants.MOVE],
      ["2026-12-30", GameVariants.VANISH],
    ];
    for (const [isoDate, variant] of samples) {
      expectRotatingPuzzle(isoDate, variant);
    }
  }, 120_000);

  it("returns identical puzzles for the same date and isolates callers from mutation", () => {
    const first = dailyPuzzleForDate("2026-12-24");
    const second = dailyPuzzleForDate("2026-12-24");
    expect(first).not.toBeNull();
    expect(second).toEqual(first);
    if (!first) throw new Error("no puzzle generated for mutation check");
    first.moves.push({ from: null, to: 0 });
    first.moves[0].to = (first.moves[0].to + 1) % 9;
    expect(dailyPuzzleForDate("2026-12-24")).toEqual(second);
  }, 120_000);

  it("returns null for malformed dates", () => {
    for (const isoDate of MALFORMED_DATES) {
      expect(dailyPuzzleForDate(isoDate), isoDate).toBeNull();
    }
    expect(dailyPuzzleForDate(null as unknown as string)).toBeNull();
    expect(dailyPuzzleForDate(undefined as unknown as string)).toBeNull();
  });

  it("runs one bounded search per date before falling back deterministically to Vanish", () => {
    const search = vi.fn((_seed: number, _variant: GameVariant) => null);
    const puzzle = dailyPuzzleForDate("2026-12-24", search);
    const repeated = dailyPuzzleForDate("2026-12-24", search);
    const expected = dailyPuzzleMoves("2026-12-24");
    expect(search).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenNthCalledWith(1, expect.any(Number), GameVariants.MOVE);
    expect(search).toHaveBeenNthCalledWith(2, expect.any(Number), GameVariants.MOVE);
    expect(search.mock.calls[0][0]).toBe(search.mock.calls[1][0]);
    expect(expected).not.toBeNull();
    expect(puzzle).toEqual({ variant: GameVariants.VANISH, moves: expected });
    expect(repeated).toEqual(puzzle);
  }, 120_000);

  it("rejects an unverified search result and uses the Vanish fallback", () => {
    const puzzle = dailyPuzzleForDate("2026-12-24", () => [{ from: null, to: 4 }]);
    const expected = dailyPuzzleMoves("2026-12-24");
    expect(expected).not.toBeNull();
    expect(puzzle).toEqual({ variant: GameVariants.VANISH, moves: expected });
  }, 120_000);
});
