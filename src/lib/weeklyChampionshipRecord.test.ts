"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import {
  EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
  readWeeklyChampionshipRecord,
  recordWeeklyPositionSolved,
  recordWeeklySetScore,
  weeklyChampionshipKeyFor,
} from "./weeklyChampionshipRecord";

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

const GUEST = "guest:weekly-test";
const OTHER_GUEST = "guest:weekly-other";
const KEY = weeklyChampionshipKeyFor(GUEST);
const WEEK = "2026-W10";

const guestStorage = (guestId = GUEST): Storage => {
  const storage = memoryStorage();
  storage.setItem(IDENTITY_STORAGE_KEYS.guestId, guestId);
  return storage;
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

describe("weeklyChampionshipRecord", () => {
  it("reads an empty record when nothing is stored or the week key is malformed", () => {
    expect(readWeeklyChampionshipRecord(WEEK, guestStorage())).toEqual(
      EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
    );
    expect(readWeeklyChampionshipRecord(WEEK, null)).toEqual(
      EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
    );
    for (const bad of ["", "week", "2026-W1", "2026-10", null, undefined, 42]) {
      expect(
        readWeeklyChampionshipRecord(bad as unknown as string, guestStorage()),
      ).toEqual(EMPTY_WEEKLY_CHAMPIONSHIP_RECORD);
    }
  });

  it("round-trips solved flags and best score per guest", () => {
    const storage = guestStorage();
    expect(recordWeeklyPositionSolved(WEEK, 0, storage)).toEqual({
      best: 0,
      solved: [true, false, false],
    });
    const saved = recordWeeklySetScore(WEEK, 180, storage);
    expect(saved).toEqual({ best: 180, solved: [true, false, false] });
    expect(readWeeklyChampionshipRecord(WEEK, storage)).toEqual(saved);
    expect(JSON.parse(storage.getItem(KEY) ?? "null")).toEqual({
      [WEEK]: { best: 180, solved: [true, false, false] },
    });

    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, OTHER_GUEST);
    expect(readWeeklyChampionshipRecord(WEEK, storage)).toEqual(
      EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
    );
    recordWeeklySetScore(WEEK, 70, storage);
    expect(readWeeklyChampionshipRecord(WEEK, storage).best).toBe(70);

    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
    expect(readWeeklyChampionshipRecord(WEEK, storage)).toEqual(saved);
  });

  it("keeps each week isolated", () => {
    const storage = guestStorage();
    recordWeeklyPositionSolved("2026-W10", 1, storage);
    recordWeeklySetScore("2026-W10", 150, storage);
    recordWeeklyPositionSolved("2026-W11", 2, storage);
    recordWeeklySetScore("2026-W11", 80, storage);
    expect(readWeeklyChampionshipRecord("2026-W10", storage)).toEqual({
      best: 150,
      solved: [false, true, false],
    });
    expect(readWeeklyChampionshipRecord("2026-W11", storage)).toEqual({
      best: 80,
      solved: [false, false, true],
    });
    expect(readWeeklyChampionshipRecord("2026-W12", storage)).toEqual(
      EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
    );
  });

  it("keeps solved flags sticky and ignores invalid position indices", () => {
    const storage = guestStorage();
    recordWeeklySetScore(WEEK, 120, storage);
    recordWeeklyPositionSolved(WEEK, 2, storage);
    recordWeeklyPositionSolved(WEEK, 0, storage);
    recordWeeklyPositionSolved(WEEK, 0, storage);
    for (const bad of [-1, 3, 1.5, Number.NaN, "1" as unknown as number]) {
      expect(recordWeeklyPositionSolved(WEEK, bad, storage)).toEqual({
        best: 120,
        solved: [true, false, true],
      });
    }
    recordWeeklySetScore(WEEK, 60, storage);
    expect(readWeeklyChampionshipRecord(WEEK, storage)).toEqual({
      best: 120,
      solved: [true, false, true],
    });
  });

  it("only raises the best score and ignores invalid scores", () => {
    const storage = guestStorage();
    expect(recordWeeklySetScore(WEEK, 150, storage).best).toBe(150);
    expect(recordWeeklySetScore(WEEK, 90, storage).best).toBe(150);
    expect(recordWeeklySetScore(WEEK, 220, storage).best).toBe(220);
    for (const bad of [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "200" as unknown as number,
    ]) {
      expect(recordWeeklySetScore(WEEK, bad, storage)).toEqual({
        best: 220,
        solved: [false, false, false],
      });
    }
    expect(readWeeklyChampionshipRecord(WEEK, storage).best).toBe(220);
  });

  it("treats corrupt storage as empty and recovers on the next write", () => {
    for (const raw of [
      "not json",
      "null",
      "42",
      '"x"',
      "[]",
      JSON.stringify({ [WEEK]: "garbage" }),
      JSON.stringify({ [WEEK]: { best: -1, solved: [true, true, true] } }),
      JSON.stringify({ [WEEK]: { best: 10, solved: [true, true] } }),
      JSON.stringify({ [WEEK]: { best: 10, solved: [true, "yes", false] } }),
    ]) {
      const storage = guestStorage();
      storage.setItem(KEY, raw);
      expect(readWeeklyChampionshipRecord(WEEK, storage)).toEqual(
        EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
      );
      expect(recordWeeklySetScore(WEEK, 40, storage)).toEqual({
        best: 40,
        solved: [false, false, false],
      });
      expect(readWeeklyChampionshipRecord(WEEK, storage).best).toBe(40);
    }
  });

  it("keeps valid weeks while ignoring malformed entries", () => {
    const storage = guestStorage();
    storage.setItem(
      KEY,
      JSON.stringify({
        "2026-W09": { best: 120, solved: [true, false, false] },
        [WEEK]: { best: "x", solved: [true, true, true] },
        bogus: { best: 5, solved: [true, true, true] },
      }),
    );
    expect(readWeeklyChampionshipRecord(WEEK, storage)).toEqual(
      EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
    );
    expect(recordWeeklySetScore(WEEK, 60, storage)).toEqual({
      best: 60,
      solved: [false, false, false],
    });
    expect(readWeeklyChampionshipRecord("2026-W09", storage)).toEqual({
      best: 120,
      solved: [true, false, false],
    });
  });

  it("returns fresh solved arrays and survives storage that throws", () => {
    const storage = guestStorage();
    recordWeeklyPositionSolved(WEEK, 0, storage);
    const first = readWeeklyChampionshipRecord(WEEK, storage);
    first.solved[0] = false;
    expect(readWeeklyChampionshipRecord(WEEK, storage).solved).toEqual([
      true,
      false,
      false,
    ]);

    const throwing: Storage = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readWeeklyChampionshipRecord(WEEK, throwing)).toEqual(
      EMPTY_WEEKLY_CHAMPIONSHIP_RECORD,
    );
    expect(() => recordWeeklyPositionSolved(WEEK, 1, throwing)).not.toThrow();
    expect(() => recordWeeklySetScore(WEEK, 30, throwing)).not.toThrow();
    expect(recordWeeklyPositionSolved(WEEK, 1, throwing)).toEqual({
      best: 0,
      solved: [false, true, false],
    });
    expect(recordWeeklySetScore(WEEK, 30, throwing)).toEqual({
      best: 30,
      solved: [false, false, false],
    });
  });

  it("defaults to browser localStorage for the current guest", () => {
    recordWeeklyPositionSolved(WEEK, 1);
    recordWeeklySetScore(WEEK, 140);
    expect(readWeeklyChampionshipRecord(WEEK)).toEqual({
      best: 140,
      solved: [false, true, false],
    });
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    expect(window.localStorage.getItem(`tic-tac-toe:daily-puzzle:${GUEST}`)).toBeNull();
    expect(window.localStorage.getItem(`tic-tac-toe:puzzle-rush:${GUEST}`)).toBeNull();
  });
});
