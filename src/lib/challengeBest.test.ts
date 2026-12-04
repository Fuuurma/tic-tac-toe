// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { readChallengeBest, writeChallengeBest } from "./challengeBest";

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

describe("challengeBest", () => {
  it("round-trips a best move count", () => {
    const storage = memoryStorage();
    expect(readChallengeBest(storage)).toBeNull();
    writeChallengeBest(7, storage);
    expect(readChallengeBest(storage)).toBe(7);
  });

  it("reads a corrupt or non-positive value as no best", () => {
    const storage = memoryStorage();
    writeChallengeBest(7, storage);
    const key = storage.key(0)!;
    storage.setItem(key, "abc");
    expect(readChallengeBest(storage)).toBeNull();
    storage.setItem(key, "0");
    expect(readChallengeBest(storage)).toBeNull();
  });

  it("works without storage", () => {
    expect(readChallengeBest(null)).toBeNull();
    expect(() => writeChallengeBest(7, null)).not.toThrow();
  });
});
