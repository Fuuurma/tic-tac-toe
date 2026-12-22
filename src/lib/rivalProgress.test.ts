import { describe, expect, it } from "vitest";
import { GameVariants } from "@/game/constants";
import { RIVAL_MAX_LEVEL, RIVAL_MIN_LEVEL, RIVAL_START_LEVEL } from "@/game/rival";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import { loadRivalLevels, recordRivalResult } from "./rivalProgress";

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

const GUEST = "guest:rival-test";
const KEY = `tic-tac-toe:rival:${GUEST}`;

const guestStorage = (guestId = GUEST): Storage => {
  const storage = memoryStorage();
  storage.setItem(IDENTITY_STORAGE_KEYS.guestId, guestId);
  return storage;
};

const startLevels = () => ({
  [GameVariants.VANISH]: RIVAL_START_LEVEL,
  [GameVariants.MOVE]: RIVAL_START_LEVEL,
  [GameVariants.SLIDE]: RIVAL_START_LEVEL,
});

const throwingStorage = (): Storage => ({
  get length(): number {
    throw new Error("storage denied");
  },
  clear: () => {
    throw new Error("storage denied");
  },
  getItem: () => {
    throw new Error("storage denied");
  },
  key: () => {
    throw new Error("storage denied");
  },
  removeItem: () => {
    throw new Error("storage denied");
  },
  setItem: () => {
    throw new Error("storage denied");
  },
});

describe("rivalProgress", () => {
  it("starts every variant at the start level", () => {
    expect(loadRivalLevels(guestStorage())).toEqual(startLevels());
  });

  it("round-trips a win and a loss through storage", () => {
    const storage = guestStorage();
    const won = recordRivalResult(GameVariants.VANISH, true, storage);
    expect(won[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL + 1);
    expect(loadRivalLevels(storage)[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL + 1);
    const lost = recordRivalResult(GameVariants.VANISH, false, storage);
    expect(lost[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL);
    expect(loadRivalLevels(storage)[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL);
  });

  it("keeps each variant's level independent", () => {
    const storage = guestStorage();
    recordRivalResult(GameVariants.MOVE, true, storage);
    recordRivalResult(GameVariants.MOVE, true, storage);
    const levels = loadRivalLevels(storage);
    expect(levels[GameVariants.MOVE]).toBe(RIVAL_START_LEVEL + 2);
    expect(levels[GameVariants.VANISH]).toBe(RIVAL_START_LEVEL);
    expect(levels[GameVariants.SLIDE]).toBe(RIVAL_START_LEVEL);
  });

  it("clamps at both ends of the range", () => {
    const storage = guestStorage();
    for (let index = 0; index < 20; index += 1) {
      recordRivalResult(GameVariants.SLIDE, true, storage);
    }
    expect(loadRivalLevels(storage)[GameVariants.SLIDE]).toBe(RIVAL_MAX_LEVEL);
    for (let index = 0; index < 20; index += 1) {
      recordRivalResult(GameVariants.SLIDE, false, storage);
    }
    expect(loadRivalLevels(storage)[GameVariants.SLIDE]).toBe(RIVAL_MIN_LEVEL);
  });

  it("falls back to the start level on malformed stored data", () => {
    const storage = guestStorage();
    const malformed = [
      "not json",
      "[]",
      "42",
      "null",
      JSON.stringify({ VANISH: 99, MOVE: "hard", SLIDE: 2.5 }),
    ];
    for (const raw of malformed) {
      storage.setItem(KEY, raw);
      expect(loadRivalLevels(storage), raw).toEqual(startLevels());
    }
  });

  it("keeps valid variants while ignoring malformed entries", () => {
    const storage = guestStorage();
    storage.setItem(
      KEY,
      JSON.stringify({ VANISH: 7, MOVE: 0, SLIDE: 11, EXTRA: 4 }),
    );
    const levels = loadRivalLevels(storage);
    expect(levels).toEqual({
      [GameVariants.VANISH]: 7,
      [GameVariants.MOVE]: RIVAL_START_LEVEL,
      [GameVariants.SLIDE]: RIVAL_START_LEVEL,
    });
    expect(Object.keys(levels)).toEqual(["VANISH", "MOVE", "SLIDE"]);
  });

  it("keeps each identity's levels separate", () => {
    const storage = guestStorage();
    recordRivalResult(GameVariants.SLIDE, true, storage);
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:other");
    expect(loadRivalLevels(storage)[GameVariants.SLIDE]).toBe(RIVAL_START_LEVEL);
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
    expect(loadRivalLevels(storage)[GameVariants.SLIDE]).toBe(RIVAL_START_LEVEL + 1);
  });

  it("never throws when storage fails", () => {
    const storage = throwingStorage();
    expect(loadRivalLevels(storage)).toEqual(startLevels());
    expect(() => recordRivalResult(GameVariants.VANISH, true, storage)).not.toThrow();
    expect(recordRivalResult(GameVariants.VANISH, true, storage)[GameVariants.VANISH]).toBe(
      RIVAL_START_LEVEL + 1,
    );
  });

  it("works without storage", () => {
    expect(loadRivalLevels(null)).toEqual(startLevels());
    expect(recordRivalResult(GameVariants.MOVE, true, null)[GameVariants.MOVE]).toBe(
      RIVAL_START_LEVEL + 1,
    );
  });
});
