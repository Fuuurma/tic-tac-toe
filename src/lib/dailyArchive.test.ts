import { describe, expect, it } from "vitest";
import {
  archivePracticeMove,
  archivePuzzleMoves,
  archivePuzzlePosition,
  dailyArchiveDates,
  dailyArchiveDays,
} from "./dailyArchive";
import { dailyPuzzleMoves } from "@/game/dailyPuzzle";
import { dailyPuzzlePosition } from "./dailyPuzzleLink";
import { challengeStatus } from "@/game/challenge";
import { PlayerSymbol, localIsoDate } from "@/game/constants";
import { applyMove, isGameActive, legalMoves, type GameState } from "@/game/logic";

const TODAY = "2026-12-21";
const PUZZLE_DATE = "2026-03-01";

describe("dailyArchiveDays", () => {
  it("returns the 28 days ending today with solved flags from the record", () => {
    const solved = new Set(["2026-12-20", "2026-12-01", "2025-01-01", "2027-01-01"]);
    const days = dailyArchiveDays(TODAY, solved);
    expect(days).toHaveLength(28);
    expect(days[0].isoDate).toBe("2026-11-24");
    expect(days[27].isoDate).toBe(TODAY);
    expect(days.map((day) => day.isoDate)).toEqual(dailyArchiveDates(TODAY));
    expect(days.filter((day) => day.solved).map((day) => day.isoDate)).toEqual([
      "2026-12-01",
      "2026-12-20",
    ]);
    expect(days.filter((day) => day.isToday).map((day) => day.isoDate)).toEqual([TODAY]);
    expect(days[27].weekday).toBe(new Date(`${TODAY}T00:00:00Z`).getUTCDay());
    for (const day of days) {
      expect(day.weekday).toBeGreaterThanOrEqual(0);
      expect(day.weekday).toBeLessThanOrEqual(6);
    }
  });

  it("crosses month and leap-day boundaries", () => {
    const dates = dailyArchiveDates("2024-03-01");
    expect(dates).toHaveLength(28);
    expect(dates[0]).toBe("2024-02-03");
    expect(dates).toContain("2024-02-29");
    expect(dates[27]).toBe("2024-03-01");
  });

  it("omits future and pre-window record dates without error", () => {
    const days = dailyArchiveDays(TODAY, new Set(["2026-12-22", "2020-01-01"]));
    expect(days.some((day) => day.isoDate === "2026-12-22")).toBe(false);
    expect(days.some((day) => day.isoDate === "2020-01-01")).toBe(false);
    expect(days.some((day) => day.solved)).toBe(false);
  });

  it("returns an empty window for malformed dates", () => {
    for (const bad of ["", "2026-13-01", "2026-02-30", "2026-1-01", "bogus"]) {
      expect(dailyArchiveDays(bad, new Set()), bad).toEqual([]);
      expect(dailyArchiveDates(bad), bad).toEqual([]);
    }
  });
});

describe("archive puzzle replay", () => {
  it(
    "is deterministic for a date and matches the daily generator",
    () => {
      const first = archivePuzzleMoves(PUZZLE_DATE);
      expect(first).not.toBeNull();
      expect(archivePuzzleMoves(PUZZLE_DATE)).toEqual(first);
      expect(first).toEqual(dailyPuzzleMoves(PUZZLE_DATE));

      const position = archivePuzzlePosition(PUZZLE_DATE);
      expect(position).not.toBeNull();
      expect(position).toEqual(dailyPuzzlePosition(PUZZLE_DATE));
      expect(archivePuzzlePosition(PUZZLE_DATE)).toEqual(position);
    },
    120_000,
  );

  it(
    "keeps the forced win alive after a best move and the AI reply",
    () => {
      const start = archivePuzzlePosition(PUZZLE_DATE);
      expect(start).not.toBeNull();
      const state = start as GameState;
      const move = legalMoves(state).find((candidate) => {
        const next = applyMove(state, candidate, 0);
        return next !== null && (next.winner !== null || challengeStatus(next)?.forced === true);
      });
      expect(move).toBeDefined();
      const after = archivePracticeMove(state, move!.to);
      expect(after).not.toEqual(state);
      expect(after.currentPlayer).toBe(PlayerSymbol.X);
      expect(isGameActive(after) ? challengeStatus(after)?.forced : true).toBe(true);
    },
    120_000,
  );

  it("ignores a click on an occupied cell", () => {
    const position = archivePuzzlePosition(PUZZLE_DATE);
    expect(position).not.toBeNull();
    const state = position as GameState;
    const occupied = state.board.findIndex((cell) => cell !== null);
    expect(occupied).toBeGreaterThanOrEqual(0);
    expect(archivePracticeMove(state, occupied)).toEqual(state);
  });

  it("uses today as the default date", () => {
    const dates = dailyArchiveDates(localIsoDate());
    expect(dates).toHaveLength(28);
    expect(dates[27]).toBe(localIsoDate());
  });
});
