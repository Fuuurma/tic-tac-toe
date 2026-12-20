"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import { dailyStreak, hasSolvedDaily, recordDailySolve } from "./dailyPuzzleRecord";
import {
  EMPTY_RUSH_RECORD,
  puzzleRushKeyFor,
  readPuzzleRushRecord,
  recordPuzzleRushRun,
} from "./puzzleRushRecord";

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

const GUEST = "guest:rush-test";
const KEY = puzzleRushKeyFor(GUEST);
const DAILY_KEY = `tic-tac-toe:daily-puzzle:${GUEST}`;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

describe("puzzleRushRecord", () => {
  it("returns defaults when nothing is stored", () => {
    expect(readPuzzleRushRecord(memoryStorage())).toEqual(EMPTY_RUSH_RECORD);
    expect(readPuzzleRushRecord(null)).toEqual({ best: 0, last: null });
  });

  it("keeps the best streak and the last run score", () => {
    const storage = memoryStorage();
    expect(recordPuzzleRushRun(5, storage)).toEqual({ best: 5, last: 5 });
    expect(recordPuzzleRushRun(2, storage)).toEqual({ best: 5, last: 2 });
    expect(readPuzzleRushRecord(storage)).toEqual({ best: 5, last: 2 });
    expect(recordPuzzleRushRun(9, storage)).toEqual({ best: 9, last: 9 });
    expect(JSON.parse(storage.getItem(KEY) ?? "null")).toEqual({ best: 9, last: 9 });
  });

  it("records a zero-score run as the last score without lowering the best", () => {
    const storage = memoryStorage();
    recordPuzzleRushRun(3, storage);
    expect(recordPuzzleRushRun(0, storage)).toEqual({ best: 3, last: 0 });
  });

  it("ignores invalid scores", () => {
    const storage = memoryStorage();
    recordPuzzleRushRun(4, storage);
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(recordPuzzleRushRun(bad, storage)).toEqual({ best: 4, last: 4 });
    }
  });

  it("tolerates corrupt storage by returning defaults", () => {
    for (const raw of ["not json", "null", "42", '"x"', '{"best":"7","last":-2}', "[]"]) {
      const storage = memoryStorage();
      storage.setItem(KEY, raw);
      expect(readPuzzleRushRecord(storage)).toEqual(EMPTY_RUSH_RECORD);
      expect(recordPuzzleRushRun(1, storage)).toEqual({ best: 1, last: 1 });
    }
  });

  it("never lets a corrupt best fall below the stored last score", () => {
    const storage = memoryStorage();
    storage.setItem(KEY, JSON.stringify({ best: 1, last: 6 }));
    expect(readPuzzleRushRecord(storage)).toEqual({ best: 6, last: 6 });
  });

  it("survives storage that throws on read and write", () => {
    const throwing: Storage = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readPuzzleRushRecord(throwing)).toEqual(EMPTY_RUSH_RECORD);
    expect(recordPuzzleRushRun(3, throwing)).toEqual({ best: 3, last: 3 });
  });

  it("defaults to browser localStorage", () => {
    recordPuzzleRushRun(7);
    expect(readPuzzleRushRecord()).toEqual({ best: 7, last: 7 });
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
  });

  it("never writes into the daily puzzle record or streak", () => {
    const storage = memoryStorage();
    recordPuzzleRushRun(12, storage);
    expect(KEY).not.toBe(DAILY_KEY);
    expect(storage.getItem(DAILY_KEY)).toBeNull();
    expect(hasSolvedDaily("2026-12-20", storage)).toBe(false);
    expect(dailyStreak("2026-12-20", storage)).toBe(0);
  });

  it("is not touched by daily solves", () => {
    const storage = memoryStorage();
    recordDailySolve("2026-12-19", storage);
    recordDailySolve("2026-12-20", storage);
    expect(readPuzzleRushRecord(storage)).toEqual(EMPTY_RUSH_RECORD);
    recordPuzzleRushRun(2, storage);
    expect(dailyStreak("2026-12-20", storage)).toBe(2);
  });
});
