import { describe, expect, it } from "vitest";
import { GameVariants } from "@/game/constants";
import {
  loadOpeningMastery,
  recordOpeningResult,
  saveOpeningMastery,
  summarizeVariantMastery,
  type OpeningMasteryStore,
} from "./openingMastery";

const KEY = "tic-tac-toe:opening-mastery";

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

const emptyStore = (): OpeningMasteryStore => ({
  VANISH: {},
  MOVE: {},
  SLIDE: {},
});

describe("openingMastery load", () => {
  it("returns an empty store when nothing is stored", () => {
    expect(loadOpeningMastery(memoryStorage())).toEqual(emptyStore());
  });

  it("returns an empty store without storage", () => {
    expect(loadOpeningMastery(null)).toEqual(emptyStore());
  });

  it("recovers from corrupt JSON without throwing", () => {
    const storage = memoryStorage();
    for (const raw of ["not json", "[]", "42", "null", "\"x\""]) {
      storage.setItem(KEY, raw);
      expect(loadOpeningMastery(storage)).toEqual(emptyStore());
    }
  });

  it("ignores unknown variants and keeps valid ones", () => {
    const storage = memoryStorage();
    storage.setItem(
      KEY,
      JSON.stringify({
        VANISH: { 0: { played: 2, wins: 1, lastPlayedAt: 100 } },
        UNKNOWN: { 0: { played: 5, wins: 5, lastPlayedAt: 100 } },
        MOVE: "garbage",
      }),
    );
    const store = loadOpeningMastery(storage);
    expect(store).toEqual({
      VANISH: { 0: { played: 2, wins: 1, lastPlayedAt: 100 } },
      MOVE: {},
      SLIDE: {},
    });
  });

  it("drops out-of-range cells", () => {
    const storage = memoryStorage();
    storage.setItem(
      KEY,
      JSON.stringify({
        VANISH: {
          "-1": { played: 1, wins: 1, lastPlayedAt: 1 },
          9: { played: 1, wins: 1, lastPlayedAt: 1 },
          "1.5": { played: 1, wins: 1, lastPlayedAt: 1 },
          x: { played: 1, wins: 1, lastPlayedAt: 1 },
          4: { played: 1, wins: 0, lastPlayedAt: 2 },
        },
      }),
    );
    expect(loadOpeningMastery(storage)).toEqual({
      VANISH: { 4: { played: 1, wins: 0, lastPlayedAt: 2 } },
      MOVE: {},
      SLIDE: {},
    });
  });

  it("drops negative and non-finite counters", () => {
    const storage = memoryStorage();
    storage.setItem(
      KEY,
      '{"VANISH":{"0":{"played":-1,"wins":0,"lastPlayedAt":1},"1":{"played":1,"wins":0,"lastPlayedAt":1e999},"2":{"played":1,"wins":-2,"lastPlayedAt":1},"3":{"played":"3","wins":0,"lastPlayedAt":1},"4":{"played":1,"wins":1,"lastPlayedAt":5}}}',
    );
    expect(loadOpeningMastery(storage)).toEqual({
      VANISH: { 4: { played: 1, wins: 1, lastPlayedAt: 5 } },
      MOVE: {},
      SLIDE: {},
    });
  });

  it("survives a storage that throws", () => {
    const throwing: Storage = {
      get length() {
        return 0;
      },
      clear: () => undefined,
      getItem: () => {
        throw new Error("denied");
      },
      key: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadOpeningMastery(throwing)).toEqual(emptyStore());
    expect(() => saveOpeningMastery(emptyStore(), throwing)).not.toThrow();
  });
});

describe("openingMastery record", () => {
  it("records a win immutably", () => {
    const store = emptyStore();
    const next = recordOpeningResult(store, GameVariants.VANISH, 0, true, 1000);
    expect(next).not.toBe(store);
    expect(store).toEqual(emptyStore());
    expect(next.VANISH[0]).toEqual({ played: 1, wins: 1, lastPlayedAt: 1000 });
    expect(next.MOVE).toEqual({});
    expect(next.SLIDE).toEqual({});
  });

  it("records a non-win without incrementing wins", () => {
    const store = recordOpeningResult(emptyStore(), GameVariants.MOVE, 4, false, 10);
    const next = recordOpeningResult(store, GameVariants.MOVE, 4, false, 20);
    expect(next.MOVE[4]).toEqual({ played: 2, wins: 0, lastPlayedAt: 20 });
    expect(store.MOVE[4]).toEqual({ played: 1, wins: 0, lastPlayedAt: 10 });
  });

  it("increments an existing win record", () => {
    const store = recordOpeningResult(emptyStore(), GameVariants.SLIDE, 8, true, 1);
    const next = recordOpeningResult(store, GameVariants.SLIDE, 8, true, 2);
    expect(next.SLIDE[8]).toEqual({ played: 2, wins: 2, lastPlayedAt: 2 });
  });

  it("rejects out-of-range cells without throwing", () => {
    const store = emptyStore();
    for (const cell of [-1, 9, 1.5, Number.NaN, 100]) {
      expect(recordOpeningResult(store, GameVariants.VANISH, cell, true, 5)).toEqual(store);
    }
    expect(store).toEqual(emptyStore());
  });
});

describe("openingMastery persistence", () => {
  it("round-trips through storage under the fixed key", () => {
    const storage = memoryStorage();
    let store = loadOpeningMastery(storage);
    store = recordOpeningResult(store, GameVariants.VANISH, 2, true, 42);
    store = recordOpeningResult(store, GameVariants.SLIDE, 4, false, 43);
    saveOpeningMastery(store, storage);
    expect(storage.getItem(KEY)).not.toBeNull();
    expect(loadOpeningMastery(storage)).toEqual(store);
  });

  it("saves without storage without throwing", () => {
    expect(() => saveOpeningMastery(emptyStore(), null)).not.toThrow();
  });
});

describe("openingMastery summary", () => {
  it("summarizes an empty variant", () => {
    expect(summarizeVariantMastery(emptyStore(), GameVariants.VANISH)).toEqual({
      exploredCount: 0,
      wonCount: 0,
      totalCells: 9,
      symmetryCovered: { edge: false, corner: false, center: false },
    });
  });

  it("counts explored and won cells per variant", () => {
    let store = emptyStore();
    store = recordOpeningResult(store, GameVariants.VANISH, 0, true, 1);
    store = recordOpeningResult(store, GameVariants.VANISH, 0, false, 2);
    store = recordOpeningResult(store, GameVariants.VANISH, 1, false, 3);
    store = recordOpeningResult(store, GameVariants.MOVE, 4, true, 4);
    expect(summarizeVariantMastery(store, GameVariants.VANISH)).toEqual({
      exploredCount: 2,
      wonCount: 1,
      totalCells: 9,
      symmetryCovered: { edge: true, corner: true, center: false },
    });
    expect(summarizeVariantMastery(store, GameVariants.MOVE).wonCount).toBe(1);
    expect(summarizeVariantMastery(store, GameVariants.SLIDE).exploredCount).toBe(0);
  });

  it("covers each symmetry class from any member cell", () => {
    let store = emptyStore();
    store = recordOpeningResult(store, GameVariants.MOVE, 2, false, 1);
    expect(summarizeVariantMastery(store, GameVariants.MOVE).symmetryCovered).toEqual({
      edge: false,
      corner: true,
      center: false,
    });
    store = recordOpeningResult(store, GameVariants.MOVE, 5, false, 2);
    store = recordOpeningResult(store, GameVariants.MOVE, 4, false, 3);
    expect(summarizeVariantMastery(store, GameVariants.MOVE).symmetryCovered).toEqual({
      edge: true,
      corner: true,
      center: true,
    });
  });
});
