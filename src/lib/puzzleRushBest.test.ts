"@vitest-environment jsdom";

import { describe, expect, it } from "vitest";
import { puzzleRushBestKeyFor, readPuzzleRushBest, writePuzzleRushBest } from "./puzzleRushBest";
import { IDENTITY_STORAGE_KEYS } from "./identity";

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

describe("puzzleRushBest", () => {
  it("round-trips a best streak", () => {
    const storage = memoryStorage();
    expect(readPuzzleRushBest(storage)).toBeNull();
    writePuzzleRushBest(5, storage);
    expect(readPuzzleRushBest(storage)).toBe(5);
  });

  it("keeps the higher streak when a run ends below the best", () => {
    const storage = memoryStorage();
    writePuzzleRushBest(5, storage);
    writePuzzleRushBest(2, storage);
    expect(readPuzzleRushBest(storage)).toBe(5);
    writePuzzleRushBest(8, storage);
    expect(readPuzzleRushBest(storage)).toBe(8);
  });

  it("reads a corrupt or non-positive value as no best", () => {
    const storage = memoryStorage();
    writePuzzleRushBest(4, storage);
    const key = storage.key(0)!;
    storage.setItem(key, "abc");
    expect(readPuzzleRushBest(storage)).toBeNull();
    storage.setItem(key, "0");
    expect(readPuzzleRushBest(storage)).toBeNull();
    storage.setItem(key, "-3");
    expect(readPuzzleRushBest(storage)).toBeNull();
  });

  it("never throws when storage is unavailable or throws", () => {
    expect(readPuzzleRushBest(null)).toBeNull();
    expect(() => writePuzzleRushBest(3, null)).not.toThrow();
    const throwing: Storage = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readPuzzleRushBest(throwing)).toBeNull();
    expect(() => writePuzzleRushBest(3, throwing)).not.toThrow();
  });

  it("keys the best by guest identity on the browser storage", () => {
    window.localStorage.clear();
    window.localStorage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:rush-best");
    writePuzzleRushBest(6);
    expect(window.localStorage.getItem(puzzleRushBestKeyFor("guest:rush-best"))).toBe("6");
    expect(readPuzzleRushBest()).toBe(6);
  });
});
