"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import { createProgressBackup, parseProgressBackup } from "./progressBackup";
import {
  EMPTY_STREAK_FREEZE_STATE,
  STREAK_FREEZE_BANK_CAP,
  applyDailySolveFreeze,
  parseStreakFreezeState,
  serializeStreakFreezeState,
} from "./dailyStreakFreeze";
import {
  dailyFreezeSummary,
  dailyStreak,
  hasSolvedDaily,
  recordDailySolve,
} from "./dailyPuzzleRecord";

const memoryStorage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
};

const GUEST = "guest:freeze-test";
const DATES_KEY = `tic-tac-toe:daily-puzzle:${GUEST}`;
const FREEZE_KEY = `tic-tac-toe:daily-streak-freeze:${GUEST}`;

const solvedSet = (...dates: string[]): Set<string> => new Set(dates);

const runOf = (startDay: number, count: number): string[] => {
  const out: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const date = new Date(Date.UTC(2026, 11, startDay + index));
    out.push(date.toISOString().slice(0, 10));
  }
  return out;
};

const recordRun = (storage: Storage, startDay: number, count: number): void => {
  for (const date of runOf(startDay, count)) recordDailySolve(date, storage);
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

describe("applyDailySolveFreeze", () => {
  it("banks one freeze when a streak reaches seven days", () => {
    const dates = solvedSet(...runOf(1, 6));
    const result = applyDailySolveFreeze(dates, EMPTY_STREAK_FREEZE_STATE, "2026-12-07");
    expect(result.earnedFreeze).toBe(true);
    expect(result.spentFreeze).toBe(false);
    expect(result.state.banked).toBe(1);
    expect(result.state.covered).toEqual([]);
  });

  it("does not bank again on the eighth day of the same streak", () => {
    const dates = solvedSet(...runOf(1, 7));
    const result = applyDailySolveFreeze(dates, { banked: 1, covered: [] }, "2026-12-08");
    expect(result.earnedFreeze).toBe(false);
    expect(result.state.banked).toBe(1);
  });

  it("caps the bank at two even while the streak keeps earning", () => {
    let dates = solvedSet();
    let state = EMPTY_STREAK_FREEZE_STATE;
    let last = { state, spentFreeze: false, earnedFreeze: false };
    for (const date of runOf(1, 21)) {
      last = applyDailySolveFreeze(dates, state, date);
      dates = new Set(dates).add(date);
      state = last.state;
    }
    expect(last.earnedFreeze).toBe(true);
    expect(state.banked).toBe(STREAK_FREEZE_BANK_CAP);
    expect(state.banked).toBe(2);
  });

  it("spends one freeze to cover exactly one missed day", () => {
    const dates = solvedSet(...runOf(1, 7));
    const result = applyDailySolveFreeze(dates, { banked: 1, covered: [] }, "2026-12-09");
    expect(result.spentFreeze).toBe(true);
    expect(result.state.banked).toBe(0);
    expect(result.state.covered).toEqual(["2026-12-08"]);
  });

  it("does not spend on a consecutive solve", () => {
    const dates = solvedSet(...runOf(1, 7));
    const result = applyDailySolveFreeze(dates, { banked: 1, covered: [] }, "2026-12-08");
    expect(result.spentFreeze).toBe(false);
    expect(result.state.banked).toBe(1);
    expect(result.state.covered).toEqual([]);
  });

  it("cannot spend when the bank is empty", () => {
    const dates = solvedSet(...runOf(1, 7));
    const result = applyDailySolveFreeze(dates, EMPTY_STREAK_FREEZE_STATE, "2026-12-09");
    expect(result.spentFreeze).toBe(false);
    expect(result.state.covered).toEqual([]);
  });

  it("resets on two missed days even with freezes banked", () => {
    const dates = solvedSet(...runOf(1, 7));
    const result = applyDailySolveFreeze(dates, { banked: 2, covered: [] }, "2026-12-10");
    expect(result.spentFreeze).toBe(false);
    expect(result.state.banked).toBe(2);
    expect(result.state.covered).toEqual([]);
  });

  it("treats a covered day as a streak day for the next gap decision", () => {
    const dates = solvedSet(...runOf(1, 7), "2026-12-09");
    const result = applyDailySolveFreeze(
      dates,
      { banked: 1, covered: ["2026-12-08"] },
      "2026-12-11",
    );
    expect(result.spentFreeze).toBe(true);
    expect(result.state.covered).toEqual(["2026-12-08", "2026-12-10"]);
    expect(result.state.banked).toBe(0);
  });

  it("is a no-op for a duplicate or malformed solve date", () => {
    const dates = solvedSet("2026-12-01");
    const state = { banked: 1, covered: [] };
    const duplicate = applyDailySolveFreeze(dates, state, "2026-12-01");
    expect(duplicate.state).toBe(state);
    expect(duplicate.spentFreeze).toBe(false);
    expect(duplicate.earnedFreeze).toBe(false);
    const malformed = applyDailySolveFreeze(dates, state, "not-a-date");
    expect(malformed.state).toBe(state);
    expect(malformed.spentFreeze).toBe(false);
  });
});

describe("streak freeze record codec", () => {
  it("round-trips state through serialize and parse", () => {
    const state = { banked: 1, covered: ["2026-12-08", "2026-12-20"] };
    expect(parseStreakFreezeState(serializeStreakFreezeState(state))).toEqual(state);
  });

  it("returns the empty state for missing or malformed payloads", () => {
    expect(parseStreakFreezeState(null)).toEqual(EMPTY_STREAK_FREEZE_STATE);
    expect(parseStreakFreezeState("not json")).toEqual(EMPTY_STREAK_FREEZE_STATE);
    expect(parseStreakFreezeState(JSON.stringify([1, 2]))).toEqual(
      EMPTY_STREAK_FREEZE_STATE,
    );
    expect(parseStreakFreezeState(JSON.stringify({ banked: "x" }))).toEqual({
      banked: 0,
      covered: [],
    });
  });

  it("clamps the bank and drops invalid covered dates", () => {
    const parsed = parseStreakFreezeState(
      JSON.stringify({
        banked: 9,
        covered: ["2026-12-20", "bogus", "2026-12-08", "2026-12-08", 4],
      }),
    );
    expect(parsed.banked).toBe(STREAK_FREEZE_BANK_CAP);
    expect(parsed.covered).toEqual(["2026-12-08", "2026-12-20"]);
  });
});

describe("daily streak freezes through recordDailySolve", () => {
  it("banks a freeze at seven solved days and reports it", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 7);
    expect(dailyStreak("2026-12-07", storage)).toBe(7);
    expect(dailyFreezeSummary("2026-12-07", storage)).toEqual({
      banked: 1,
      keptToday: false,
    });
  });

  it("keeps the streak through one missed day and flags the spend", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 7);
    recordDailySolve("2026-12-09", storage);
    expect(dailyStreak("2026-12-09", storage)).toBe(9);
    expect(dailyFreezeSummary("2026-12-09", storage)).toEqual({
      banked: 0,
      keptToday: true,
    });
    recordDailySolve("2026-12-10", storage);
    expect(dailyStreak("2026-12-10", storage)).toBe(10);
    expect(dailyFreezeSummary("2026-12-10", storage)).toEqual({
      banked: 0,
      keptToday: false,
    });
    expect(dailyStreak("2026-12-11", storage)).toBe(10);
    expect(dailyStreak("2026-12-12", storage)).toBe(0);
  });

  it("resets the streak on two missed days without spending", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 7);
    recordDailySolve("2026-12-10", storage);
    expect(dailyStreak("2026-12-10", storage)).toBe(1);
    expect(dailyFreezeSummary("2026-12-10", storage)).toEqual({
      banked: 1,
      keptToday: false,
    });
  });

  it("does not let freeze coverage resurrect a reset streak", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 7);
    recordDailySolve("2026-12-09", storage);
    recordDailySolve("2026-12-12", storage);
    expect(dailyStreak("2026-12-12", storage)).toBe(1);
  });

  it("never earns or spends twice for duplicate solves", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 7);
    recordDailySolve("2026-12-07", storage);
    expect(dailyFreezeSummary("2026-12-07", storage).banked).toBe(1);
    recordDailySolve("2026-12-09", storage);
    recordDailySolve("2026-12-09", storage);
    expect(dailyFreezeSummary("2026-12-09", storage)).toEqual({
      banked: 0,
      keptToday: true,
    });
    const raw = storage.getItem(FREEZE_KEY);
    expect(raw).not.toBeNull();
    expect(parseStreakFreezeState(raw).covered).toEqual(["2026-12-08"]);
  });

  it("caps the bank at two across a three-week streak", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 21);
    expect(dailyStreak("2026-12-21", storage)).toBe(21);
    expect(dailyFreezeSummary("2026-12-21", storage).banked).toBe(2);
  });

  it("scopes freeze state per guest", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 7);
    expect(dailyFreezeSummary("2026-12-07", storage).banked).toBe(1);
    window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:other");
    expect(dailyFreezeSummary("2026-12-07", storage)).toEqual({
      banked: 0,
      keptToday: false,
    });
    expect(hasSolvedDaily("2026-12-07", storage)).toBe(false);
  });

  it("writes freeze state under the transferable progress prefix", () => {
    const storage = memoryStorage();
    recordRun(storage, 1, 7);
    const backup = parseProgressBackup(createProgressBackup(storage));
    expect(backup).not.toBeNull();
    expect(backup?.entries[FREEZE_KEY]).toBeDefined();
    expect(backup?.entries[DATES_KEY]).toBeDefined();
  });
});
