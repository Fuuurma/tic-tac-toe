"@vitest-environment jsdom";

import { beforeEach, describe, expect, it } from "vitest";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import { readPuzzleRushBest, writePuzzleRushBest } from "./puzzleRushBest";
import { puzzleRushKeyFor, readPuzzleRushRecord } from "./puzzleRushRecord";

const GUEST = "guest:rush-best";
const KEY = puzzleRushKeyFor(GUEST);

const fakeStorage = (initial: Record<string, string> = {}): Storage => {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
};

const throwingStorage = (): Storage => {
  const storage = fakeStorage();
  storage.getItem = () => {
    throw new Error("denied");
  };
  storage.setItem = () => {
    throw new Error("denied");
  };
  return storage;
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
});

describe("puzzleRushBest", () => {
  it("reads 0 when no run has been recorded", () => {
    expect(readPuzzleRushBest(fakeStorage())).toBe(0);
  });

  it("writes a streak and reads it back through the shared rush record", () => {
    const storage = fakeStorage();
    expect(writePuzzleRushBest(3, storage)).toBe(3);
    expect(readPuzzleRushBest(storage)).toBe(3);
    expect(readPuzzleRushRecord(storage)).toEqual({ best: 3, last: 3 });
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual({ best: 3, last: 3 });
  });

  it("never lowers the best, but still records the latest run", () => {
    const storage = fakeStorage({ [KEY]: JSON.stringify({ best: 6, last: 6 }) });
    expect(writePuzzleRushBest(2, storage)).toBe(6);
    expect(readPuzzleRushRecord(storage)).toEqual({ best: 6, last: 2 });
  });

  it("ignores invalid scores without moving the best", () => {
    const storage = fakeStorage({ [KEY]: JSON.stringify({ best: 4, last: 4 }) });
    expect(writePuzzleRushBest(-1, storage)).toBe(4);
    expect(writePuzzleRushBest(1.5, storage)).toBe(4);
    expect(readPuzzleRushRecord(storage)).toEqual({ best: 4, last: 4 });
  });

  it("returns 0 for corrupt stored data", () => {
    expect(readPuzzleRushBest(fakeStorage({ [KEY]: "{broken" }))).toBe(0);
    expect(readPuzzleRushBest(fakeStorage({ [KEY]: '"x"' }))).toBe(0);
  });

  it("does not throw when storage is unavailable or throwing", () => {
    expect(readPuzzleRushBest(null)).toBe(0);
    expect(writePuzzleRushBest(5, null)).toBe(5);
    const storage = throwingStorage();
    expect(readPuzzleRushBest(storage)).toBe(0);
    expect(writePuzzleRushBest(5, storage)).toBe(5);
  });
});
