import { describe, expect, it } from "vitest";
import {
  WEEKLY_PER_MOVE_PENALTY,
  WEEKLY_POSITION_BASE_POINTS,
  WEEKLY_POSITION_FLOOR_POINTS,
  isoWeekKeyOf,
  weeklyChampionship,
  weeklyPositionScore,
  weeklySetScore,
  type WeeklyChampionship,
  type WeeklyPosition,
} from "./weeklyChampionship";
import { lookupEntry, solve } from "./solver";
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

const replay = (moves: readonly Move[]): GameState => {
  let state = vanishState();
  for (const move of moves) {
    const next = applyMove(state, move, 0);
    if (!next) throw new Error(`replay rejected ${JSON.stringify(move)}`);
    state = next;
  }
  return state;
};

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
];

const expectVerifiedPosition = (position: WeeklyPosition): void => {
  const state = replay(position.moves);
  expect(state.currentPlayer).toBe(PlayerSymbol.X);
  expect(state.turnDurationMs).toBeNull();
  expect(isGameActive(state)).toBe(true);
  const entry = lookupEntry(GameVariants.VANISH, state);
  expect(entry).not.toBeNull();
  expect(entry?.outcome).toBe("win");
  const movesLeft = Math.ceil((entry?.plies ?? 0) / 2);
  expect(movesLeft).toBeGreaterThanOrEqual(2);
  expect(movesLeft).toBeLessThanOrEqual(4);
  expect(position.movesLeft).toBe(movesLeft);
  for (const move of position.moves) {
    expect(move.from).toBeNull();
    expect(Number.isInteger(move.to)).toBe(true);
    expect(move.to).toBeGreaterThanOrEqual(0);
    expect(move.to).toBeLessThanOrEqual(8);
  }
};

const expectChampionship = (isoDate: string): WeeklyChampionship => {
  const championship = weeklyChampionship(isoDate);
  expect(championship).not.toBeNull();
  const set = championship as WeeklyChampionship;
  expect(set.positions).toHaveLength(3);
  for (const position of set.positions) expectVerifiedPosition(position);
  const seen = set.positions.map((position) => JSON.stringify(position.moves));
  expect(new Set(seen).size).toBe(3);
  return set;
};

describe("isoWeekKeyOf", () => {
  it("groups Monday to Sunday into one ISO week and handles year boundaries", () => {
    expect(isoWeekKeyOf("2026-03-02")).toBe("2026-W10");
    expect(isoWeekKeyOf("2026-03-08")).toBe("2026-W10");
    expect(isoWeekKeyOf("2026-03-09")).toBe("2026-W11");
    expect(isoWeekKeyOf("2026-01-01")).toBe("2026-W01");
    expect(isoWeekKeyOf("2025-12-29")).toBe("2026-W01");
    expect(isoWeekKeyOf("2026-12-31")).toBe("2026-W53");
    expect(isoWeekKeyOf("2027-01-01")).toBe("2026-W53");
    expect(isoWeekKeyOf("2024-02-29")).toBe("2024-W09");
  });

  it("returns null for malformed dates", () => {
    for (const isoDate of MALFORMED_DATES) expect(isoWeekKeyOf(isoDate)).toBeNull();
    expect(isoWeekKeyOf(null as unknown as string)).toBeNull();
    expect(isoWeekKeyOf(undefined as unknown as string)).toBeNull();
    expect(isoWeekKeyOf(20260301 as unknown as string)).toBeNull();
  });
});

describe("weeklyChampionship", () => {
  it("returns exactly three distinct solver-verified Vanish positions", () => {
    expectChampionship("2026-03-04");
  }, 120_000);

  it("returns byte-identical sets for the same date and isolates callers from mutation", () => {
    const first = expectChampionship("2026-03-04");
    const second = weeklyChampionship("2026-03-04");
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    first.positions[0].moves.push({ from: null, to: 0 });
    first.positions[0].moves[0].to = (first.positions[0].moves[0].to + 1) % 9;
    expect(JSON.stringify(weeklyChampionship("2026-03-04"))).toBe(JSON.stringify(second));
  }, 120_000);

  it("returns the same set for the whole ISO week and a different set the next Monday", () => {
    const monday = expectChampionship("2026-03-02");
    expect(monday.weekKey).toBe("2026-W10");
    for (const isoDate of ["2026-03-04", "2026-03-08"]) {
      expect(JSON.stringify(weeklyChampionship(isoDate))).toBe(JSON.stringify(monday));
    }
    const nextMonday = weeklyChampionship("2026-03-09");
    expect(nextMonday).not.toBeNull();
    expect(JSON.stringify(nextMonday)).not.toBe(JSON.stringify(monday));
  }, 120_000);

  it("returns null for malformed dates instead of throwing", () => {
    for (const isoDate of MALFORMED_DATES) expect(weeklyChampionship(isoDate)).toBeNull();
    expect(weeklyChampionship(null as unknown as string)).toBeNull();
    expect(weeklyChampionship(undefined as unknown as string)).toBeNull();
    expect(weeklyChampionship(20260301 as unknown as string)).toBeNull();
  });
});

describe("weekly scoring", () => {
  it("scores a position as base minus a per-move penalty, clamped at the floor", () => {
    expect(weeklyPositionScore(0)).toBe(WEEKLY_POSITION_BASE_POINTS);
    expect(weeklyPositionScore(1)).toBe(WEEKLY_POSITION_BASE_POINTS - WEEKLY_PER_MOVE_PENALTY);
    expect(weeklyPositionScore(2)).toBe(
      WEEKLY_POSITION_BASE_POINTS - 2 * WEEKLY_PER_MOVE_PENALTY,
    );
    expect(weeklyPositionScore(100)).toBe(WEEKLY_POSITION_FLOOR_POINTS);
    expect(weeklyPositionScore(-3)).toBe(WEEKLY_POSITION_BASE_POINTS);
    expect(weeklyPositionScore(2.9)).toBe(weeklyPositionScore(2));
  });

  it("is monotonic in moves-to-solve", () => {
    const scores = Array.from({ length: 12 }, (_, moves) => weeklyPositionScore(moves));
    for (let i = 1; i < scores.length; i += 1) {
      expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
    }
    expect(scores[2]).toBeGreaterThan(scores[3]);
    expect(scores[3]).toBeGreaterThan(scores[4]);
  });

  it("sums the three positions into a set score", () => {
    expect(weeklySetScore([2, 3, 4])).toBe(
      weeklyPositionScore(2) + weeklyPositionScore(3) + weeklyPositionScore(4),
    );
    expect(weeklySetScore([])).toBe(0);
  });
});
