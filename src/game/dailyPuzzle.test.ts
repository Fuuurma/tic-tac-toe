import { describe, expect, it } from "vitest";
import { dailyPuzzleMoves } from "./dailyPuzzle";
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
} from "./constants";

solve(GameVariants.VANISH);

const vanishState = (): GameState =>
  createInitialGameState(
    {
      gameMode: GameModes.VS_COMPUTER,
      variant: GameVariants.VANISH,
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

const replay = (moves: Move[]): GameState => {
  let state = vanishState();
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

const expectPuzzle = (isoDate: string): Move[] => {
  const moves = dailyPuzzleMoves(isoDate);
  expect(moves).not.toBeNull();
  const puzzle = moves as Move[];
  expect(puzzle.length).toBeGreaterThan(0);
  for (const move of puzzle) {
    expect(move.from).toBeNull();
    expect(Number.isInteger(move.to)).toBe(true);
    expect(move.to).toBeGreaterThanOrEqual(0);
    expect(move.to).toBeLessThanOrEqual(8);
  }
  const state = replay(puzzle);
  expect(isGameActive(state)).toBe(true);
  expect(state.currentPlayer).toBe(PlayerSymbol.X);
  const status = challengeStatus(state);
  expect(status).not.toBeNull();
  expect(status?.forced).toBe(true);
  expect(status?.movesLeft).toBeGreaterThanOrEqual(2);
  expect(status?.movesLeft).toBeLessThanOrEqual(4);
  return puzzle;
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

  it("returns null for malformed dates instead of throwing", () => {
    const malformed = [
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
    for (const isoDate of malformed) {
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
