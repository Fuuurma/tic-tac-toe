"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import {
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

const GUEST = "guest:daily-test";
const KEY = `tic-tac-toe:daily-puzzle:${GUEST}`;

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

describe("dailyPuzzleRecord", () => {
  it("round-trips a solved date", () => {
    const storage = memoryStorage();
    expect(hasSolvedDaily("2026-12-19", storage)).toBe(false);
    recordDailySolve("2026-12-19", storage);
    expect(hasSolvedDaily("2026-12-19", storage)).toBe(true);
    expect(hasSolvedDaily("2026-12-20", storage)).toBe(false);
  });

  it("keeps one entry when the same date is recorded twice", () => {
    const storage = memoryStorage();
    recordDailySolve("2026-12-19", storage);
    recordDailySolve("2026-12-19", storage);
    const raw = storage.getItem(KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw as string)).toEqual(["2026-12-19"]);
  });

  it("counts a streak across month and year boundaries", () => {
    const storage = memoryStorage();
    for (const date of ["2026-12-30", "2026-12-31", "2027-01-01"]) {
      recordDailySolve(date, storage);
    }
    expect(dailyStreak("2027-01-01", storage)).toBe(3);
    expect(dailyStreak("2027-01-02", storage)).toBe(3);
    expect(dailyStreak("2027-01-03", storage)).toBe(0);
  });

  it("resets the streak at a gap", () => {
    const storage = memoryStorage();
    for (const date of ["2026-12-28", "2026-12-30", "2026-12-31"]) {
      recordDailySolve(date, storage);
    }
    expect(dailyStreak("2026-12-31", storage)).toBe(2);
    expect(dailyStreak("2027-01-01", storage)).toBe(2);
    expect(dailyStreak("2027-01-02", storage)).toBe(0);
  });

  it("counts back from today only when today is solved", () => {
    const storage = memoryStorage();
    recordDailySolve("2026-12-18", storage);
    recordDailySolve("2026-12-19", storage);
    expect(dailyStreak("2026-12-19", storage)).toBe(2);
    expect(dailyStreak("2026-12-20", storage)).toBe(2);
    expect(dailyStreak("2026-12-21", storage)).toBe(0);
  });

  it("tolerates malformed stored values", () => {
    const storage = memoryStorage();
    storage.setItem(KEY, "not json");
    expect(hasSolvedDaily("2026-12-19", storage)).toBe(false);
    expect(dailyStreak("2026-12-19", storage)).toBe(0);
    expect(() => recordDailySolve("2026-12-19", storage)).not.toThrow();
    expect(hasSolvedDaily("2026-12-19", storage)).toBe(true);
  });

  it("ignores non-array payloads and invalid date entries", () => {
    const storage = memoryStorage();
    storage.setItem(
      KEY,
      JSON.stringify(["2026-13-40", "2026-12-19", 7, null, "garbage"]),
    );
    expect(hasSolvedDaily("2026-12-19", storage)).toBe(true);
    expect(hasSolvedDaily("2026-13-40", storage)).toBe(false);
    expect(dailyStreak("2026-12-19", storage)).toBe(1);
    storage.setItem(KEY, JSON.stringify({ "2026-12-19": true }));
    expect(hasSolvedDaily("2026-12-19", storage)).toBe(false);
    expect(dailyStreak("2026-12-19", storage)).toBe(0);
  });

  it("scopes records per guest", () => {
    const storage = memoryStorage();
    recordDailySolve("2026-12-19", storage);
    window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:other");
    expect(hasSolvedDaily("2026-12-19", storage)).toBe(false);
    expect(dailyStreak("2026-12-19", storage)).toBe(0);
  });

  it("ignores malformed input dates", () => {
    const storage = memoryStorage();
    expect(() => recordDailySolve("not-a-date", storage)).not.toThrow();
    expect(() => recordDailySolve("2026-13-01", storage)).not.toThrow();
    expect(storage.length).toBe(0);
    expect(dailyStreak("bogus", storage)).toBe(0);
    expect(hasSolvedDaily("bogus", storage)).toBe(false);
  });

  it("works without storage", () => {
    expect(hasSolvedDaily("2026-12-19", null)).toBe(false);
    expect(dailyStreak("2026-12-19", null)).toBe(0);
    expect(() => recordDailySolve("2026-12-19", null)).not.toThrow();
  });
});
