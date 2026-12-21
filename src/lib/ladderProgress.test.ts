import { describe, expect, it } from "vitest";
import { AI_Difficulty, GameVariants } from "@/game/constants";
import {
  applyLadderResult,
  createLadder,
  nextOpponent,
} from "@/game/ladder";
import { IDENTITY_STORAGE_KEYS } from "./identity";
import {
  loadLadder,
  recordLadderResult,
  saveLadder,
} from "./ladderProgress";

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

const GUEST = "guest:ladder-test";
const KEY = `tic-tac-toe:ladder:${GUEST}`;

const guestStorage = (guestId = GUEST): Storage => {
  const storage = memoryStorage();
  storage.setItem(IDENTITY_STORAGE_KEYS.guestId, guestId);
  return storage;
};

describe("ladderProgress", () => {
  it("starts at the first rung when nothing is stored", () => {
    const ladder = loadLadder(guestStorage());
    expect(ladder).toEqual(createLadder());
    for (const variant of Object.values(GameVariants)) {
      expect(nextOpponent(ladder, variant)).toBe(AI_Difficulty.EASY);
    }
  });

  it("survives a reload round-trip", () => {
    const storage = guestStorage();
    const ladder = applyLadderResult(
      applyLadderResult(
        createLadder(),
        GameVariants.VANISH,
        AI_Difficulty.EASY,
        true,
      ),
      GameVariants.MOVE,
      AI_Difficulty.EASY,
      true,
    );
    saveLadder(ladder, storage);
    expect(loadLadder(storage)).toEqual(ladder);
    expect(nextOpponent(loadLadder(storage), GameVariants.VANISH)).toBe(
      AI_Difficulty.NORMAL,
    );
  });

  it("records a win for the current rung and a loss without advancing", () => {
    const storage = guestStorage();
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.EASY, true, storage);
    expect(nextOpponent(loadLadder(storage), GameVariants.VANISH)).toBe(
      AI_Difficulty.NORMAL,
    );
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.NORMAL, false, storage);
    expect(nextOpponent(loadLadder(storage), GameVariants.VANISH)).toBe(
      AI_Difficulty.NORMAL,
    );
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.HARD, true, storage);
    expect(nextOpponent(loadLadder(storage), GameVariants.VANISH)).toBe(
      AI_Difficulty.NORMAL,
    );
  });

  it("never advances another variant's rung", () => {
    const storage = guestStorage();
    recordLadderResult(GameVariants.VANISH, AI_Difficulty.EASY, true, storage);
    const ladder = loadLadder(storage);
    expect(nextOpponent(ladder, GameVariants.VANISH)).toBe(AI_Difficulty.NORMAL);
    expect(nextOpponent(ladder, GameVariants.MOVE)).toBe(AI_Difficulty.EASY);
    expect(nextOpponent(ladder, GameVariants.SLIDE)).toBe(AI_Difficulty.EASY);
  });

  it("keeps each identity's ladder separate", () => {
    const storage = guestStorage();
    recordLadderResult(GameVariants.SLIDE, AI_Difficulty.EASY, true, storage);
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, "guest:other");
    expect(loadLadder(storage)).toEqual(createLadder());
    storage.setItem(IDENTITY_STORAGE_KEYS.guestId, GUEST);
    expect(nextOpponent(loadLadder(storage), GameVariants.SLIDE)).toBe(
      AI_Difficulty.NORMAL,
    );
  });

  it("falls back to the starting rung on malformed stored data", () => {
    const storage = guestStorage();
    for (const raw of ["not json", "[]", "42", "null", JSON.stringify({ VANISH: 3 })]) {
      storage.setItem(KEY, raw);
      expect(loadLadder(storage)).toEqual(createLadder());
    }
  });

  it("keeps valid variants while ignoring malformed entries", () => {
    const storage = guestStorage();
    storage.setItem(
      KEY,
      JSON.stringify({
        VANISH: [AI_Difficulty.EASY, AI_Difficulty.NORMAL],
        MOVE: "garbage",
        SLIDE: [AI_Difficulty.MASTER, 7, null],
        UNKNOWN: [AI_Difficulty.EASY],
      }),
    );
    const ladder = loadLadder(storage);
    expect(ladder).toEqual({
      VANISH: [AI_Difficulty.EASY, AI_Difficulty.NORMAL],
      MOVE: [],
      SLIDE: [],
    });
    expect(Object.keys(ladder)).toEqual(["VANISH", "MOVE", "SLIDE"]);
  });

  it("works without storage", () => {
    expect(loadLadder(null)).toEqual(createLadder());
    expect(() =>
      recordLadderResult(GameVariants.MOVE, AI_Difficulty.EASY, true, null),
    ).not.toThrow();
    expect(() => saveLadder(createLadder(), null)).not.toThrow();
  });
});
